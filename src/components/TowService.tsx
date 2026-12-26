import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { UttaraNetwork } from '../maps/types';
import { playerRef } from '../systems/playerRef';
import { groundHeightAt } from '../utils/groundHeight';
import { SPAWN } from '../utils/geo';
import { getFuelStations, type FuelStation } from './fuelStationData';
import { SimpleWheel } from '../vehicles/carModel';
import { useGameStore } from '../stores/useGameStore';

type Phase = 'idle' | 'respond' | 'approach' | 'hitch' | 'tow' | 'dropoff' | 'leave';

/** Ground-road-only graph: the tow truck never climbs the overbridge deck/ramps. */
function buildGroundGraph(net: UttaraNetwork) {
  const adj = new Map<string, string[]>();
  const nodes = new Set<string>();
  for (const e of net.edges) {
    if (e.cls === 'deck' || e.cls === 'ramp') continue;
    nodes.add(e.a); nodes.add(e.b);
    if (!adj.has(e.a)) adj.set(e.a, []);
    if (!adj.has(e.b)) adj.set(e.b, []);
    adj.get(e.a)!.push(e.b); adj.get(e.b)!.push(e.a);
  }
  return { adj, nodes };
}

function nearestGroundNode(net: UttaraNetwork, nodes: Set<string>, x: number, z: number): string {
  let best = '', bd = Infinity;
  nodes.forEach((id) => {
    const n = net.nodes.get(id); if (!n) return;
    const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
    if (d < bd) { bd = d; best = id; }
  });
  return best;
}

function nearestAnyNode(net: UttaraNetwork, x: number, z: number): string {
  let best = '', bd = Infinity;
  net.nodes.forEach((n) => {
    const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
    if (d < bd) { bd = d; best = n.id; }
  });
  return best;
}

/** Tow-truck cruise speed (m/s) by road class, mirroring the gearbox: branch
 * roads in 2nd gear, red mains in 3rd, ramps in between, yellow deck in 4th. */
const GEAR_SPEED: Record<string, number> = { branch: 15, main: 23, ramp: 18, deck: 30 };

function heapPush(heap: [number, string][], d: number, id: string) {
  heap.push([d, id]);
  let i = heap.length - 1;
  while (i > 0) {
    const par = (i - 1) >> 1;
    if (heap[par][0] <= heap[i][0]) break;
    [heap[par], heap[i]] = [heap[i], heap[par]];
    i = par;
  }
}

function heapPop(heap: [number, string][]): [number, string] | undefined {
  const top = heap[0];
  const last = heap.pop();
  if (last && heap.length) {
    heap[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1, r = l + 1;
      let m = i;
      if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
      if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
      if (m === i) break;
      [heap[m], heap[i]] = [heap[i], heap[m]];
      i = m;
    }
  }
  return top;
}

/** Dijkstra road distances over the ground graph; stops once all targets (if given) are settled. */
function roadDistances(net: UttaraNetwork, adj: Map<string, string[]>, start: string, targets?: Set<string>, maxDist = Infinity): Map<string, number> {
  const dist = new Map<string, number>([[start, 0]]);
  const remaining = targets ? new Set(targets) : null;
  const heap: [number, string][] = [[0, start]];
  while (heap.length) {
    const [d, u] = heapPop(heap)!;
    if (d > (dist.get(u) ?? Infinity) || d > maxDist) continue;
    if (remaining) { remaining.delete(u); if (!remaining.size) break; }
    const un = net.nodes.get(u); if (!un) continue;
    for (const v of adj.get(u) ?? []) {
      const vn = net.nodes.get(v); if (!vn) continue;
      const nd = d + Math.hypot(vn.x - un.x, vn.z - un.z);
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); heapPush(heap, nd, v); }
    }
  }
  return dist;
}

/** Shortest ground-road path (Dijkstra) between two ground nodes. */
function findGroundPath(net: UttaraNetwork, adj: Map<string, string[]>, from: string, to: string): string[] {
  if (from === to) return [from];
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string | null>([[from, null]]);
  const heap: [number, string][] = [[0, from]];
  while (heap.length) {
    const [d, u] = heapPop(heap)!;
    if (d > (dist.get(u) ?? Infinity)) continue;
    if (u === to) break;
    const un = net.nodes.get(u); if (!un) continue;
    for (const v of adj.get(u) ?? []) {
      const vn = net.nodes.get(v); if (!vn) continue;
      const nd = d + Math.hypot(vn.x - un.x, vn.z - un.z);
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); heapPush(heap, nd, v); }
    }
  }
  if (!prev.has(to)) return [to];
  const path: string[] = [];
  let cur: string | null = to;
  while (cur) { path.push(cur); cur = prev.get(cur) ?? null; }
  path.reverse();
  return path;
}

function pathLength(net: UttaraNetwork, path: string[], wi: number, x: number, z: number): number {
  let len = 0, px = x, pz = z;
  for (let i = wi; i < path.length; i++) {
    const n = net.nodes.get(path[i]);
    if (!n) continue;
    len += Math.hypot(n.x - px, n.z - pz);
    px = n.x; pz = n.z;
  }
  return len;
}


const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
const angleLerp = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;

function towSignTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 512, 128);
  g.textAlign = 'center';
  g.fillStyle = '#ffffff';
  g.font = 'bold 52px Arial, sans-serif';
  g.fillText('TOW SERVICE', 256, 58);
  g.fillStyle = '#ffe082';
  g.font = 'bold 30px Arial, sans-serif';
  g.fillText('24/7  •  DHAKA', 256, 102);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export default function TowService({ network }: { network: UttaraNetwork }) {
  const group = useRef<THREE.Group>(null!);
  const beaconMat = useRef<THREE.MeshStandardMaterial>(null!);
  const stations = useMemo(() => getFuelStations(network), [network]);
  const ground = useMemo(() => buildGroundGraph(network), [network]);
  // access node per station: nearest ground node to its forecourt point (road edge)
  const stationAccess = useMemo(() => stations.map((st) => {
    const rx = -Math.cos(st.ry), rz = Math.sin(st.ry);
    const fx = st.x - rx * st.side * 4, fz = st.z - rz * st.side * 4;
    const node = nearestGroundNode(network, ground.nodes, fx, fz);
    const n = network.nodes.get(node);
    return { node, dist: n ? Math.hypot(n.x - fx, n.z - fz) : 0 };
  }), [network, stations, ground]);
  const edgeCls = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of network.edges) { m.set(`${e.a}|${e.b}`, e.cls); m.set(`${e.b}|${e.a}`, e.cls); }
    return m;
  }, [network]);
  const signTex = useMemo(() => towSignTexture(), []);
  const S = useRef({
    phase: 'idle' as Phase,
    heading: 0,
    speed: 0,
    path: [] as string[],
    wi: 0,
    approachIdx: 0,
    station: null as FuelStation | null,
    stationIdx: 0,
    timer: 0,
    stranded: 0,
    inited: false,
    from: { x: 0, z: 0, y: 0, h: 0 },
    to: { x: 0, z: 0, y: 0, h: 0 },
  });

  useFrame((state, rawDt) => {
    const g = group.current;
    if (!g) return;
    const s = S.current;
    const p = playerRef;
    const store = useGameStore.getState();

    const parkAtStation = (st: FuelStation) => {
      // park on the road beside the station forecourt
      const rx = -Math.cos(st.ry), rz = Math.sin(st.ry); // road right vector
      g.position.set(st.x - rx * st.side * 15, 0, st.z - rz * st.side * 15);
      s.heading = st.ry;
      s.speed = 0;
      s.path = [];
      g.visible = true;
    };

    // nearest pump by ROAD distance from the player's nearest ground node —
    // a straight-line-nearest pump can sit across a barrier with a far longer drive
    const pickStation = (): { st: FuelStation; idx: number } => {
      const pn = nearestAnyNode(network, p.pos.x, p.pos.z);
      const dists = roadDistances(network, network.adjacency, pn, new Set(stationAccess.map((a) => a.node)));
      let bestIdx = -1, bd = Infinity;
      stationAccess.forEach((a, i) => {
        const d = dists.get(a.node);
        if (d !== undefined && d + a.dist < bd) { bd = d + a.dist; bestIdx = i; }
      });
      if (bestIdx < 0) { // player off the ground network: straight-line fallback
        let ed = Infinity;
        stations.forEach((st, i) => { const d = Math.hypot(st.x - p.pos.x, st.z - p.pos.z); if (d < ed) { ed = d; bestIdx = i; } });
      }
      const idx = Math.max(0, bestIdx);
      return { st: stations[idx], idx };
    };

    if (!s.inited) {
      s.inited = true;
      let best: FuelStation | null = null, bd = Infinity;
      for (const st of stations) {
        const d = Math.hypot(st.x - SPAWN.x, st.z - SPAWN.z);
        if (d < bd) { bd = d; best = st; }
      }
      if (best) parkAtStation(best);
      else g.visible = false;
    }
    g.rotation.y = s.heading;

    if (store.screen !== 'playing') return;
    const dt = Math.min(rawDt, 0.05);
    const time = state.clock.elapsedTime;

    // beacon flashing while working
    if (beaconMat.current) {
      const working = s.phase === 'respond' || s.phase === 'approach' || s.phase === 'hitch' || s.phase === 'tow';
      beaconMat.current.emissiveIntensity = working ? (Math.sin(time * 11) > 0 ? 3.2 : 0.15) : 0.35;
    }

    // player pressed R (fuel restored) mid-job -> abort
    if (s.phase !== 'idle' && s.phase !== 'leave' && s.phase !== 'dropoff' && p.fuel > 0.5 && !(store.damageEnabled && p.damage >= 100)) {
      s.phase = 'idle';
      store.set({ towEta: 0 });
      p.towed = false;
      let best: FuelStation | null = null, bd = Infinity;
      for (const st of stations) {
        const d = Math.hypot(st.x - SPAWN.x, st.z - SPAWN.z);
        if (d < bd) { bd = d; best = st; }
      }
      if (best) parkAtStation(best);
      return;
    }

    const setEta = (v: number) => { if (store.towEta !== v) store.set({ towEta: v }); };

    const driveTo = (tx: number, tz: number, cruise: number): number => {
      const dx = tx - g.position.x, dz = tz - g.position.z;
      const dist = Math.hypot(dx, dz);
      const desired = Math.atan2(dx, dz);
      const diff = wrapAngle(desired - s.heading);
      const turn = 2.0 * dt;
      s.heading += THREE.MathUtils.clamp(diff, -turn, turn);
      let ts = cruise * (Math.abs(diff) > 1 ? 0.3 : Math.abs(diff) > 0.45 ? 0.6 : 1);
      if (dist < 16) ts = Math.min(ts, Math.max(0, dist * 0.5));
      s.speed += THREE.MathUtils.clamp(ts - s.speed, -10 * dt, 5.5 * dt);
      g.position.x += Math.sin(s.heading) * s.speed * dt;
      g.position.z += Math.cos(s.heading) * s.speed * dt;
      return dist;
    };

    const gearSpeedAt = (wi: number): number => {
      const path = s.path;
      if (path.length < 2) return GEAR_SPEED.branch;
      const i = Math.min(wi, path.length - 2);
      return GEAR_SPEED[edgeCls.get(`${path[i]}|${path[i + 1]}`) ?? 'branch'] ?? GEAR_SPEED.branch;
    };

    const followPath = (minCruise: number): boolean => {
      const path = s.path;
      if (!path.length) return true;
      const nodeAt = (i: number) => network.nodes.get(path[i]);
      while (s.wi < path.length - 1) {
        const n = nodeAt(s.wi)!, nn = nodeAt(s.wi + 1)!;
        const dCur = Math.hypot(n.x - g.position.x, n.z - g.position.z);
        const dNext = Math.hypot(nn.x - g.position.x, nn.z - g.position.z);
        if (dCur < 8 || dNext < dCur) s.wi++;
        else break;
      }
      // pure-pursuit: aim at a point lookDist ahead along the path so the
      // truck holds gear speed on straights instead of braking for each node
      const lookDist = THREE.MathUtils.clamp(7 + Math.abs(s.speed) * 0.75, 9, 30);
      let tx = nodeAt(s.wi)!.x, tz = nodeAt(s.wi)!.z;
      let acc = 0;
      for (let i = s.wi; i < path.length - 1; i++) {
        const a = nodeAt(i)!, b = nodeAt(i + 1)!;
        const seg = Math.hypot(b.x - a.x, b.z - a.z);
        if (acc + seg >= lookDist && seg > 0.001) {
          const t = (lookDist - acc) / seg;
          tx = a.x + (b.x - a.x) * t; tz = a.z + (b.z - a.z) * t;
          break;
        }
        acc += seg; tx = b.x; tz = b.z;
      }
      const cruise = Math.min(31, Math.max(minCruise, gearSpeedAt(s.wi)));
      driveTo(tx, tz, cruise);
      const last = nodeAt(path.length - 1)!;
      return s.wi >= path.length - 1 && Math.hypot(last.x - g.position.x, last.z - g.position.z) < 3.5;
    };

    switch (s.phase) {
      case 'idle': {
        if ((p.fuel <= 0 || (store.damageEnabled && p.damage >= 100)) && Math.abs(p.speed) < 0.3 && !p.towed && stations.length) {
          s.stranded += dt;
          if (s.stranded > 0.6) {
            const pick = pickStation();
            s.station = pick.st; s.stationIdx = pick.idx;
            const fromN = nearestAnyNode(network, g.position.x, g.position.z);
            const toN = nearestAnyNode(network, p.pos.x, p.pos.z);
            s.path = findGroundPath(network, network.adjacency, fromN, toN);
            s.wi = Math.min(1, s.path.length - 1);
            // GUARANTEE: the truck arrives within ~20 s of the car stopping.
            // If the depot is far (>310 m of road), dispatch the truck from a
            // road point ~255 m from the player — preferring a spot behind the
            // car, out of the chase camera's view — and let the respond cruise
            // speed (below) be matched to the remaining distance.
            const total = pathLength(network, s.path, s.wi, g.position.x, g.position.z);
            if (total > 310) {
              const dists = roadDistances(network, network.adjacency, toN, undefined, 300);
              const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
              let bestN = '', bs = Infinity;
              dists.forEach((d, id) => {
                if (d < 210 || d > 300) return;
                const n = network.nodes.get(id)!;
                const vx = n.x - p.pos.x, vz = n.z - p.pos.z;
                const vl = Math.hypot(vx, vz) || 1;
                const behind = (vx * fx + vz * fz) / vl < -0.15;
                const score = Math.abs(d - 255) + (behind ? 0 : 170);
                if (score < bs) { bs = score; bestN = id; }
              });
              if (bestN) {
                const n = network.nodes.get(bestN)!;
                g.position.set(n.x, 0, n.z);
                s.path = findGroundPath(network, network.adjacency, bestN, toN);
                s.wi = Math.min(1, s.path.length - 1);
                const nxt = network.nodes.get(s.path[Math.min(1, s.path.length - 1)]);
                if (nxt) s.heading = Math.atan2(nxt.x - n.x, nxt.z - n.z);
                s.speed = 0;
              }
            }
            s.phase = 'respond';
            s.stranded = 0;
          }
        } else s.stranded = 0;
        break;
      }
      case 'respond': {
        const rem = pathLength(network, s.path, s.wi, g.position.x, g.position.z);
        const cruise = THREE.MathUtils.clamp(rem / 12.5, 11, 21); // rush when far, so ETA stays ≲ 20 s total
        setEta(Math.max(2, Math.ceil(rem / 15) + 3));
        if (followPath(cruise)) { s.phase = 'approach'; s.approachIdx = 0; }
        break;
      }
      case 'approach': {
        const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
        const lx = Math.cos(p.heading), lz = -Math.sin(p.heading); // left vector
        const wps: [number, number][] = [
          [p.pos.x + lx * 7 + fx * 14, p.pos.z + lz * 7 + fz * 14],
          [p.pos.x + lx * 6.5 - fx * 4, p.pos.z + lz * 6.5 - fz * 4],
          [p.pos.x + lx * 6.5 + fx * 10, p.pos.z + lz * 6.5 + fz * 10],
          [p.pos.x + fx * 7.4, p.pos.z + fz * 7.4],
        ];
        const [tx, tz] = wps[Math.min(s.approachIdx, wps.length - 1)];
        const d = driveTo(tx, tz, 6);
        let remA = d;
        for (let i = s.approachIdx + 1; i < wps.length; i++) remA += Math.hypot(wps[i][0] - wps[i - 1][0], wps[i][1] - wps[i - 1][1]);
        setEta(Math.max(1, Math.ceil(remA / 6)));
        if (d < 3.2 && s.approachIdx < wps.length - 1) s.approachIdx++;
        else if (s.approachIdx >= wps.length - 1 && d < 1.8) { s.phase = 'hitch'; s.timer = 0; s.speed = 0; }
        break;
      }
      case 'hitch': {
        setEta(0);
        s.timer += dt;
        s.heading = angleLerp(s.heading, p.heading, Math.min(1, dt * 2.2));
        s.speed = 0;
        if (s.timer > 1.6 && !s.station) { s.phase = 'idle'; break; }
        if (s.timer > 1.6) {
          const st = s.station!;
          const fromN = nearestAnyNode(network, g.position.x, g.position.z);
          const toN = stationAccess[s.stationIdx]?.node ?? nearestGroundNode(network, ground.nodes, st.x, st.z);
          s.path = findGroundPath(network, network.adjacency, fromN, toN);
          s.wi = Math.min(1, s.path.length - 1);
          p.towed = true;
          s.phase = 'tow';
        }
        break;
      }
      case 'tow': {
        setEta(0);
        followPath(0); // gear speed by road class: branch 2nd, main 3rd, deck 4th
        // rigid tow-bar follow: car centre sits 7.25 m behind the truck centre
        const fx = Math.sin(s.heading), fz = Math.cos(s.heading);
        p.pos.set(g.position.x - fx * 7.25, 0, g.position.z - fz * 7.25);
        p.pos.y = groundHeightAt(network, p.pos.x, p.pos.z, s.heading, p.pos.y);
        p.heading = angleLerp(p.heading, s.heading, Math.min(1, dt * 3.5));
        p.speed = s.speed;
        const last = network.nodes.get(s.path[s.path.length - 1]);
        if (last && Math.hypot(last.x - g.position.x, last.z - g.position.z) < 4) {
          const st = s.station!;
          const rx = -Math.cos(st.ry), rz = Math.sin(st.ry);
          s.from = { x: p.pos.x, z: p.pos.z, y: p.pos.y, h: p.heading };
          s.to = { x: st.x - rx * st.side * 4, z: st.z - rz * st.side * 4, y: 0, h: st.ry };
          s.timer = 0;
          s.phase = 'dropoff';
          s.speed = 0;
        }
        break;
      }
      case 'dropoff': {
        s.timer += dt;
        const raw = Math.min(1, s.timer / 2.6);
        const k = raw * raw * (3 - 2 * raw); // smoothstep
        p.pos.set(s.from.x + (s.to.x - s.from.x) * k, s.from.y + (s.to.y - s.from.y) * k, s.from.z + (s.to.z - s.from.z) * k);
        p.heading = angleLerp(s.from.h, s.to.h, k);
        p.speed = 0;
        if (raw >= 1) {
          p.towed = false;
          // head away, then return to depot parking near spawn's station
          const farX = g.position.x + Math.sin(s.heading) * 650;
          const farZ = g.position.z + Math.cos(s.heading) * 650;
          const fromN = nearestAnyNode(network, g.position.x, g.position.z);
          const toN = nearestAnyNode(network, farX, farZ);
          s.path = findGroundPath(network, network.adjacency, fromN, toN);
          s.wi = Math.min(1, s.path.length - 1);
          s.phase = 'leave';
        }
        break;
      }
      case 'leave': {
        const done = followPath(12);
        const dPlayer = Math.hypot(g.position.x - p.pos.x, g.position.z - p.pos.z);
        if (done || dPlayer > 550) {
          s.phase = 'idle';
          let best: FuelStation | null = null, bd = Infinity;
          for (const st of stations) {
            const d = Math.hypot(st.x - SPAWN.x, st.z - SPAWN.z);
            if (d < bd) { bd = d; best = st; }
          }
          if (best) parkAtStation(best);
        }
        break;
      }
    }
    // truck rides the same elevation as the roads (ramps/deck)
    if (s.phase !== 'idle') {
      const gy = groundHeightAt(network, g.position.x, g.position.z, s.heading, g.position.y);
      g.position.y += (gy - g.position.y) * Math.min(1, dt * 8);
    } else {
      g.position.y = 0;
    }
    // publish truck position for the minimap's blinking red dot
    p.towTruck.x = g.position.x; p.towTruck.z = g.position.z;
    p.towTruck.active = s.phase === 'respond' || s.phase === 'approach' || s.phase === 'hitch' || s.phase === 'tow' || s.phase === 'dropoff';
    g.rotation.y = s.heading;
  });

  return (
    <group ref={group} visible={false}>
      {/* chassis */}
      <mesh position={[0, 0.72, -0.1]} castShadow>
        <boxGeometry args={[2.28, 0.42, 7.6]} />
        <meshStandardMaterial color="#24262a" roughness={0.7} />
      </mesh>
      {/* cab */}
      <mesh position={[0, 1.85, 2.5]} castShadow>
        <boxGeometry args={[2.34, 1.9, 2.1]} />
        <meshStandardMaterial color="#e8a317" roughness={0.45} metalness={0.25} />
      </mesh>
      <mesh position={[0, 2.18, 3.58]} rotation={[-0.18, 0, 0]}>
        <boxGeometry args={[2.1, 0.85, 0.08]} />
        <meshStandardMaterial color="#10161f" metalness={0.5} roughness={0.15} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * 1.18, 2.2, 2.6]}>
          <boxGeometry args={[0.04, 0.6, 1.3]} />
          <meshStandardMaterial color="#10161f" metalness={0.4} roughness={0.2} />
        </mesh>
      ))}
      {/* front: grille, headlights, bumper, plate */}
      <mesh position={[0, 1.02, 3.57]}><boxGeometry args={[1.5, 0.5, 0.06]} /><meshStandardMaterial color="#1a1c1f" roughness={0.5} /></mesh>
      {[-0.85, 0.85].map((x) => (
        <mesh key={x} position={[x, 1.22, 3.58]}><boxGeometry args={[0.44, 0.19, 0.06]} /><meshStandardMaterial color="#fff6cf" emissive="#ffe9a3" emissiveIntensity={1.4} /></mesh>
      ))}
      <mesh position={[0, 0.52, 3.62]}><boxGeometry args={[2.36, 0.3, 0.12]} /><meshStandardMaterial color="#23262b" roughness={0.6} /></mesh>
      <mesh position={[0, 0.78, 3.6]}><boxGeometry args={[0.5, 0.14, 0.02]} /><meshStandardMaterial color="#eef1f3" /></mesh>
      {/* roof beacon bar (flashes while working) */}
      <mesh position={[0, 2.88, 2.7]}>
        <boxGeometry args={[1.7, 0.14, 0.34]} />
        <meshStandardMaterial color="#23262b" roughness={0.6} />
      </mesh>
      <mesh position={[0, 3.0, 2.7]}>
        <boxGeometry args={[1.55, 0.16, 0.3]} />
        <meshStandardMaterial ref={beaconMat} color="#8a4b00" emissive="#ff9a1f" emissiveIntensity={0.35} />
      </mesh>
      {/* door signs */}
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * 1.19, 1.5, 2.55]} rotation={[0, sd > 0 ? Math.PI / 2 : -Math.PI / 2, 0]}>
          <planeGeometry args={[1.5, 0.38]} />
          <meshBasicMaterial map={signTex} transparent />
        </mesh>
      ))}
      {/* mirrors + exhaust stack */}
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh position={[sd * 1.34, 2.3, 3.45]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.025, 0.025, 0.3, 8]} />
            <meshStandardMaterial color="#22252a" />
          </mesh>
          <mesh position={[sd * 1.5, 2.22, 3.45]}>
            <boxGeometry args={[0.08, 0.4, 0.22]} />
            <meshStandardMaterial color="#14161a" roughness={0.4} />
          </mesh>
        </group>
      ))}
      <mesh position={[1.08, 2.0, 1.32]}>
        <cylinderGeometry args={[0.06, 0.06, 2.2, 10]} />
        <meshStandardMaterial color="#c7ccd2" metalness={0.85} roughness={0.3} />
      </mesh>
      {/* fuel tank */}
      <mesh position={[1.08, 0.62, 0.85]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.27, 0.27, 1.15, 14]} />
        <meshStandardMaterial color="#aeb5bc" metalness={0.8} roughness={0.3} />
      </mesh>
      {/* flatbed with yellow side rails */}
      <mesh position={[0, 1.02, -1.35]} castShadow>
        <boxGeometry args={[2.34, 0.14, 4.7]} />
        <meshStandardMaterial color="#6d7278" metalness={0.6} roughness={0.45} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * 1.14, 1.2, -1.35]}>
          <boxGeometry args={[0.07, 0.34, 4.7]} />
          <meshStandardMaterial color="#e8a317" roughness={0.5} />
        </mesh>
      ))}
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * 1.0, 0.82, -3.72]}>
          <boxGeometry args={[0.24, 0.16, 0.06]} />
          <meshStandardMaterial color="#7a0d0d" emissive="#ff2222" emissiveIntensity={0.8} />
        </mesh>
      ))}
      {/* tow boom + crossbar reaching to the hooked car */}
      <mesh position={[0, 0.72, -4.3]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.07, 0.09, 1.5, 10]} />
        <meshStandardMaterial color="#e8a317" roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh position={[0, 0.5, -5.0]}>
        <boxGeometry args={[0.74, 0.09, 0.09]} />
        <meshStandardMaterial color="#23262b" roughness={0.55} />
      </mesh>
      <SimpleWheel x={-1.12} z={2.45} r={0.5} w={0.34} />
      <SimpleWheel x={1.12} z={2.45} r={0.5} w={0.34} />
      <SimpleWheel x={-1.12} z={-2.3} r={0.5} w={0.34} />
      <SimpleWheel x={1.12} z={-2.3} r={0.5} w={0.34} />
    </group>
  );
}
