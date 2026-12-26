import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { UttaraNetwork, MapEdge, EdgeCls } from '../maps/types';
import { playerRef, policeDots } from '../systems/playerRef';
import { groundHeightAt } from '../utils/groundHeight';
import { SPAWN } from '../utils/geo';
import { createSedanGeometries, Sedan, SimpleWheel, type SedanGeometries } from '../vehicles/carModel';
import { useGameStore } from '../stores/useGameStore';

/**
 * Police patrol cars: a handful of marked sedans with a flashing red/blue
 * light bar that cruise the road network (left lane, like all Dhaka
 * traffic). When the player has an incident — a hard crash (damage spike)
 * or getting stranded (tank dry / wrecked) — the nearest patrol car
 * responds, parks beside the player with beacons strobing ("notes the
 * problem"), dwells a few seconds, then resumes patrol. In the fiction of
 * the game these are the patrol cars that spot road problems; out of it,
 * they are the visible reminder to report anything broken in-game.
 */

const edgeMapCache = new WeakMap<UttaraNetwork, Map<string, MapEdge>>();
function edgeBetween(net: UttaraNetwork, a: string, b: string): MapEdge | undefined {
  let m = edgeMapCache.get(net);
  if (!m) {
    m = new Map();
    for (const e of net.edges) { m.set(`${e.a}|${e.b}`, e); m.set(`${e.b}|${e.a}`, e); }
    edgeMapCache.set(net, m);
  }
  return m.get(`${a}|${b}`);
}

function chooseNext(net: UttaraNetwork, from: string, exclude: string): string {
  const ns = net.adjacency.get(from) ?? [];
  const opts = ns.filter((n) => n !== exclude);
  const inCls = edgeBetween(net, exclude, from)?.cls;
  const allowed = (c: EdgeCls) => !inCls || inCls === 'ramp' || c === 'ramp' || (inCls === 'deck' ? c === 'deck' : c === 'main' || c === 'branch');
  const layered = opts.filter((n) => allowed(edgeBetween(net, from, n)?.cls ?? 'branch'));
  const pool = layered.length ? layered : opts.length ? opts : ns;
  return pool[Math.floor(Math.random() * pool.length)] ?? from;
}

function nearestNode(net: UttaraNetwork, x: number, z: number): string {
  let best = '', bd = Infinity;
  net.nodes.forEach((n) => {
    const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
    if (d < bd) { bd = d; best = n.id; }
  });
  return best;
}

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

/** Shortest path (by metres) over the full road graph. */
function findPath(net: UttaraNetwork, from: string, to: string): string[] {
  if (from === to) return [from];
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string | null>([[from, null]]);
  const heap: [number, string][] = [[0, from]];
  while (heap.length) {
    const [d, u] = heapPop(heap)!;
    if (d > (dist.get(u) ?? Infinity)) continue;
    if (u === to) break;
    const un = net.nodes.get(u); if (!un) continue;
    for (const v of net.adjacency.get(u) ?? []) {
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

const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

function policeTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 512, 128);
  g.textAlign = 'center';
  g.fillStyle = '#1c3f7c';
  g.font = 'bold 62px Arial, sans-serif';
  g.fillText('POLICE', 256, 60);
  g.font = 'bold 30px Arial, sans-serif';
  g.fillText('DHAKA TRAFFIC', 256, 104);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

type Phase = 'patrol' | 'respond' | 'dwell';
interface PoliceAgent {
  cur: string; next: string; prev: string;
  dist: number; len: number; speed: number; heading: number;
  pos: THREE.Vector3; pitch: number;
  offX: number; offZ: number;
  phase: Phase;
  path: string[]; wi: number; repathT: number; dwellT: number;
}

const LANE = 2.0;
const CRUISE = 12.5;

function PoliceCarModel({ geo, signTex, redMat, blueMat }: { geo: SedanGeometries; signTex: THREE.Texture; redMat: THREE.Material; blueMat: THREE.Material }) {
  return (
    <group>
      <Sedan color="#eef1f3" geometries={geo} simple />
      <SimpleWheel x={-0.82} z={1.35} />
      <SimpleWheel x={0.82} z={1.35} />
      <SimpleWheel x={-0.82} z={-1.35} />
      <SimpleWheel x={0.82} z={-1.35} />
      {/* blue side stripes + POLICE door signs */}
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh position={[sd * 0.92, 0.68, 0.05]}>
            <boxGeometry args={[0.05, 0.3, 3.7]} />
            <meshStandardMaterial color="#1c3f7c" roughness={0.45} />
          </mesh>
          <mesh position={[sd * 0.95, 0.98, 0.05]} rotation={[0, sd > 0 ? Math.PI / 2 : -Math.PI / 2, 0]}>
            <planeGeometry args={[1.7, 0.42]} />
            <meshBasicMaterial map={signTex} transparent />
          </mesh>
        </group>
      ))}
      {/* light bar: red left / blue right, strobing via shared materials */}
      <mesh position={[0, 1.5, 0.12]}>
        <boxGeometry args={[1.34, 0.09, 0.34]} />
        <meshStandardMaterial color="#14161a" roughness={0.6} />
      </mesh>
      <mesh position={[-0.35, 1.6, 0.12]} material={redMat}>
        <boxGeometry args={[0.54, 0.15, 0.3]} />
      </mesh>
      <mesh position={[0.35, 1.6, 0.12]} material={blueMat}>
        <boxGeometry args={[0.54, 0.15, 0.3]} />
      </mesh>
      {/* push bumper */}
      <mesh position={[0, 0.52, 2.3]}>
        <boxGeometry args={[1.72, 0.44, 0.12]} />
        <meshStandardMaterial color="#14161a" roughness={0.7} />
      </mesh>
    </group>
  );
}

export default function PoliceCars({ network, count }: { network: UttaraNetwork; count: number }) {
  const groups = useRef<(THREE.Group | null)[]>([]);
  const sedanGeo = useMemo(() => createSedanGeometries(), []);
  const signTex = useMemo(() => policeTexture(), []);
  const redMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3a0d0d', emissive: '#ff2020', emissiveIntensity: 0.4, roughness: 0.35 }), []);
  const blueMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0d1a3a', emissive: '#2266ff', emissiveIntensity: 0.4, roughness: 0.35 }), []);
  const agents = useRef<PoliceAgent[]>([]);
  const watch = useRef({ prevDamage: 0, strandedT: 0, lastIncident: -999, simT: 0 });

  const initial = useMemo(() => {
    const list: PoliceAgent[] = [];
    const longEdges = network.edges.filter((e) => Math.hypot(e.bx - e.ax, e.bz - e.az) > 28);
    const chosen: { x: number; z: number }[] = [];
    for (let i = 0; i < count; i++) {
      let e = longEdges[Math.floor(Math.random() * longEdges.length)];
      for (let tries = 0; tries < 160; tries++) {
        const cand = longEdges[Math.floor(Math.random() * longEdges.length)];
        const mx = (cand.ax + cand.bx) / 2, mz = (cand.az + cand.bz) / 2;
        const dSpawn = Math.hypot(mx - SPAWN.x, mz - SPAWN.z);
        if (dSpawn < 320 || dSpawn > 1750) continue;
        if (chosen.some((c) => Math.hypot(c.x - mx, c.z - mz) < 650)) continue;
        e = cand; break;
      }
      const mx = (e.ax + e.bx) / 2, mz = (e.az + e.bz) / 2;
      chosen.push({ x: mx, z: mz });
      const flip = Math.random() < 0.5;
      const cur = flip ? e.b : e.a, next = flip ? e.a : e.b;
      const cn = network.nodes.get(cur)!, nn = network.nodes.get(next)!;
      const len = Math.hypot(nn.x - cn.x, nn.z - cn.z);
      const ux = len > 0 ? (nn.x - cn.x) / len : 0, uz = len > 0 ? (nn.z - cn.z) / len : 1;
      const dist = Math.random() * len * 0.7;
      const yS = flip ? e.yB : e.yA, yE = flip ? e.yA : e.yB;
      list.push({
        cur, next, prev: cur, dist, len,
        speed: CRUISE * 0.6,
        heading: Math.atan2(nn.x - cn.x, nn.z - cn.z),
        pos: new THREE.Vector3(cn.x + ux * dist + uz * LANE, yS + (yE - yS) * (len > 0 ? dist / len : 0), cn.z + uz * dist - ux * LANE),
        pitch: 0, offX: uz * LANE, offZ: -ux * LANE,
        phase: 'patrol', path: [], wi: 0, repathT: 0, dwellT: 0,
      });
    }
    return list;
  }, [network, count]);
  agents.current = initial;

  useFrame((state, rawDt) => {
    const store = useGameStore.getState();
    const playing = store.screen === 'playing';
    const dt = store.screen === 'paused' ? 0 : Math.min(rawDt, 0.05);
    const time = state.clock.elapsedTime;
    const p = playerRef;
    const w = watch.current;
    if (dt > 0) w.simT += dt;
    const list = agents.current;
    const anyBusy = list.some((a) => a.phase !== 'patrol');

    // --- incident watch: hard crash (damage spike) or stranded player ---
    const dmgJump = p.damage - w.prevDamage;
    w.prevDamage = p.damage;
    if ((p.fuel <= 0 || (store.damageEnabled && p.damage >= 100)) && Math.abs(p.speed) < 0.3 && !p.towed) w.strandedT += dt;
    else w.strandedT = 0;
    if (playing && dt > 0 && !p.towed && !anyBusy && w.simT - w.lastIncident > 25 && (dmgJump > 6 || w.strandedT > 1.2)) {
      let bestA: PoliceAgent | null = null, bd = Infinity;
      for (const a of list) {
        const d = Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
        if (d < bd) { bd = d; bestA = a; }
      }
      if (bestA) {
        bestA.phase = 'respond';
        bestA.path = findPath(network, nearestNode(network, bestA.pos.x, bestA.pos.z), nearestNode(network, p.pos.x, p.pos.z));
        bestA.wi = Math.min(1, bestA.path.length - 1);
        bestA.repathT = 3;
        w.lastIncident = w.simT;
      }
    }

    const snapPatrol = (a: PoliceAgent) => {
      // rejoin the road graph on the nearest edge, travelling along heading
      let bestE: MapEdge | null = null, bestD = Infinity, bestT = 0;
      for (const e of network.edges) {
        const dx = e.bx - e.ax, dz = e.bz - e.az, l2 = dx * dx + dz * dz || 1e-6;
        let t = ((a.pos.x - e.ax) * dx + (a.pos.z - e.az) * dz) / l2;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(a.pos.x - (e.ax + dx * t), a.pos.z - (e.az + dz * t));
        if (d < bestD) { bestD = d; bestE = e; bestT = t; }
      }
      a.phase = 'patrol';
      a.path = [];
      if (!bestE) return;
      const hx = Math.sin(a.heading), hz = Math.cos(a.heading);
      const fwd = (bestE.bx - bestE.ax) * hx + (bestE.bz - bestE.az) * hz >= 0;
      a.cur = fwd ? bestE.a : bestE.b;
      a.next = fwd ? bestE.b : bestE.a;
      a.prev = a.cur;
      a.len = Math.hypot(bestE.bx - bestE.ax, bestE.bz - bestE.az);
      a.dist = (fwd ? bestT : 1 - bestT) * a.len;
      a.speed = CRUISE * 0.6;
    };

    const steerTo = (a: PoliceAgent, tx: number, tz: number, cruise: number): number => {
      const dx = tx - a.pos.x, dz = tz - a.pos.z;
      const dist = Math.hypot(dx, dz);
      const desired = Math.atan2(dx, dz);
      const diff = wrapAngle(desired - a.heading);
      const turn = 2.1 * dt;
      a.heading += THREE.MathUtils.clamp(diff, -turn, turn);
      let ts = cruise * (Math.abs(diff) > 1 ? 0.35 : Math.abs(diff) > 0.45 ? 0.65 : 1);
      if (dist < 14) ts = Math.min(ts, Math.max(0, dist * 0.45));
      a.speed += THREE.MathUtils.clamp(ts - a.speed, -11 * dt, 5.5 * dt);
      a.pos.x += Math.sin(a.heading) * a.speed * dt;
      a.pos.z += Math.cos(a.heading) * a.speed * dt;
      return dist;
    };

    const rideGround = (a: PoliceAgent) => {
      const gy = groundHeightAt(network, a.pos.x, a.pos.z, a.heading, a.pos.y);
      a.pos.y += (gy - a.pos.y) * Math.min(1, dt * 8);
      const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
      const gyA = groundHeightAt(network, a.pos.x + fx * 3, a.pos.z + fz * 3, a.heading, a.pos.y);
      const gyB = groundHeightAt(network, a.pos.x - fx * 3, a.pos.z - fz * 3, a.heading, a.pos.y);
      a.pitch += (-Math.atan2(gyA - gyB, 6) * 0.9 - a.pitch) * Math.min(1, dt * 5);
    };

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (dt > 0) {
        if (a.phase === 'patrol') {
          const cn = network.nodes.get(a.cur), nn = network.nodes.get(a.next);
          if (!cn || !nn) { snapPatrol(a); }
          else {
            const dx = nn.x - cn.x, dz = nn.z - cn.z;
            const len = Math.max(0.001, Math.hypot(dx, dz));
            const ux = dx / len, uz = dz / len;
            const rx = -uz, rz = ux;
            let target = CRUISE;
            if (len - a.dist < 25) target *= 0.65;
            // yield to the player directly ahead (same rule as traffic)
            const pvx = p.pos.x - a.pos.x, pvz = p.pos.z - a.pos.z;
            const pAhead = pvx * ux + pvz * uz;
            if (pAhead > 0 && pAhead < 8 && Math.abs(pvx * rx + pvz * rz) < 3) target = 0;
            a.speed += THREE.MathUtils.clamp(target - a.speed, -11 * dt, 5.5 * dt);
            a.dist += a.speed * dt;
            if (a.dist >= len) {
              a.prev = a.cur; a.cur = a.next;
              a.next = chooseNext(network, a.cur, a.prev);
              a.dist = 0;
            }
            const c2 = network.nodes.get(a.cur), n2 = network.nodes.get(a.next);
            if (c2 && n2) {
              const l2 = Math.max(0.001, Math.hypot(n2.x - c2.x, n2.z - c2.z));
              const ux2 = (n2.x - c2.x) / l2, uz2 = (n2.z - c2.z) / l2;
              const kOff = Math.min(1, dt * 3.2);
              a.offX += (uz2 * LANE - a.offX) * kOff;
              a.offZ += (-ux2 * LANE - a.offZ) * kOff;
              const ec = edgeBetween(network, a.cur, a.next);
              let yCur = 0, yNext = 0;
              if (ec) { yCur = ec.a === a.cur ? ec.yA : ec.yB; yNext = ec.a === a.cur ? ec.yB : ec.yA; }
              a.pos.set(c2.x + ux2 * a.dist + a.offX, yCur + (yNext - yCur) * Math.min(1, a.dist / l2), c2.z + uz2 * a.dist + a.offZ);
              const wantPitch = -Math.atan2(yNext - yCur, l2) * 0.9;
              a.pitch += (wantPitch - a.pitch) * Math.min(1, dt * 5);
              const th = Math.atan2(ux2, uz2);
              a.heading += wrapAngle(th - a.heading) * Math.min(1, dt * 4);
            }
          }
        } else if (a.phase === 'respond') {
          if (p.towed) snapPatrol(a);
          else {
            a.repathT -= dt;
            if (a.repathT <= 0 && Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) > 25) {
              a.path = findPath(network, nearestNode(network, a.pos.x, a.pos.z), nearestNode(network, p.pos.x, p.pos.z));
              a.wi = Math.min(1, a.path.length - 1);
              a.repathT = 3;
            }
            while (a.wi < a.path.length - 1) {
              const wn = network.nodes.get(a.path[a.wi]);
              if (wn && Math.hypot(wn.x - a.pos.x, wn.z - a.pos.z) < 7) a.wi++;
              else break;
            }
            const wn = network.nodes.get(a.path[Math.min(a.wi, a.path.length - 1)]);
            if (wn) {
              const pv = network.nodes.get(a.path[Math.max(0, a.wi - 1)]) ?? wn;
              const sdx = wn.x - pv.x, sdz = wn.z - pv.z, sl = Math.hypot(sdx, sdz) || 1;
              const kOff = Math.min(1, dt * 3.2);
              a.offX += ((sdz / sl) * LANE - a.offX) * kOff;
              a.offZ += ((-sdx / sl) * LANE - a.offZ) * kOff;
              const dP = Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
              steerTo(a, wn.x + a.offX, wn.z + a.offZ, dP < 30 ? 8 : 17.5);
              rideGround(a);
              if (dP < 8) { a.phase = 'dwell'; a.dwellT = 0; }
            }
          }
        } else { // dwell: park beside the player, beacons strobing, "note the problem"
          a.dwellT += dt;
          if (p.towed || a.dwellT > 6) snapPatrol(a);
          else {
            const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
            const rxv = -fz, rzv = fx; // player's right
            const tx = p.pos.x + rxv * 5.4 - fx * 2.0;
            const tz = p.pos.z + rzv * 5.4 - fz * 2.0;
            const d = steerTo(a, tx, tz, 5);
            if (d < 1.3) {
              a.speed = 0;
              a.heading += wrapAngle(p.heading - a.heading) * Math.min(1, dt * 2);
            }
            rideGround(a);
          }
        }
      }
      const g = groups.current[i];
      if (g) {
        g.position.copy(a.pos);
        g.rotation.y = a.heading;
        g.rotation.x = a.pitch;
      }
      if (policeDots[i]) { policeDots[i].x = a.pos.x; policeDots[i].z = a.pos.z; policeDots[i].heading = a.heading; }
      else policeDots[i] = { x: a.pos.x, z: a.pos.z, heading: a.heading };
    }
    policeDots.length = list.length;

    // light bar strobe: alternating red/blue, faster while responding
    const fast = anyBusy;
    const s = Math.sin(time * (fast ? 11 : 5));
    redMat.emissiveIntensity = s > 0 ? 3.4 : 0.25;
    blueMat.emissiveIntensity = s > 0 ? 0.25 : 3.4;
  });

  return (
    <group>
      {initial.map((_, i) => (
        <group key={i} ref={(el) => { groups.current[i] = el; }}>
          <PoliceCarModel geo={sedanGeo} signTex={signTex} redMat={redMat} blueMat={blueMat} />
        </group>
      ))}
    </group>
  );
}
