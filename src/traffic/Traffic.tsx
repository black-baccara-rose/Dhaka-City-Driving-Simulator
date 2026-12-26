import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { UttaraNetwork } from '../maps/types';
import { playerRef, trafficDots } from '../systems/playerRef';
import { signalGreenFor, axisOf } from '../maps/signals';
import { useGameStore } from '../stores/useGameStore';
import { SPAWN } from '../utils/geo';
import { createSedanGeometries, Sedan, SimpleWheel, type SedanGeometries } from '../vehicles/carModel';

type VType = 'car' | 'bus' | 'cng' | 'rickshaw' | 'motorcycle';
const TYPES: VType[] = ['car', 'car', 'car', 'bus', 'cng', 'cng', 'rickshaw', 'motorcycle'];
const CRUISE: Record<VType, number> = { car: 12, bus: 8, cng: 6.5, rickshaw: 3.6, motorcycle: 10.5 };
const CAR_COLORS = ['#e8e8e8', '#b0b7bd', '#34558b', '#7a1f1f', '#1f4d2e', '#d8b93a', '#20303c', '#8a8f96'];

interface Agent {
  type: VType; cur: string; next: string; prev: string;
  dist: number; len: number; speed: number; heading: number;
  color: string; pos: THREE.Vector3; phase: number;
}

function chooseNext(net: UttaraNetwork, from: string, exclude: string): string {
  const ns = net.adjacency.get(from) ?? [];
  const opts = ns.filter((n) => n !== exclude);
  const pool = opts.length ? opts : ns;
  return pool[Math.floor(Math.random() * pool.length)] ?? from;
}

function VehicleModel({ type, color, sedanGeo }: { type: VType; color: string; sedanGeo: SedanGeometries }) {
  if (type === 'bus') return (
    <group>
      <mesh position={[0, 1.35, 0]} castShadow><boxGeometry args={[2.45, 2.3, 9.6]} /><meshStandardMaterial color={color} roughness={0.5} metalness={0.2} /></mesh>
      <mesh position={[0, 1.95, 0]}><boxGeometry args={[2.5, 0.75, 9.65]} /><meshStandardMaterial color="#16222e" metalness={0.4} roughness={0.15} /></mesh>
      <mesh position={[0, 0.65, 0]}><boxGeometry args={[2.5, 0.5, 9.65]} /><meshStandardMaterial color="#e8e8e2" roughness={0.6} /></mesh>
      <mesh position={[-0.85, 0.85, 4.83]}><boxGeometry args={[0.45, 0.22, 0.05]} /><meshStandardMaterial color="#fff6cf" emissive="#ffe9a3" emissiveIntensity={1.2} /></mesh>
      <mesh position={[0.85, 0.85, 4.83]}><boxGeometry args={[0.45, 0.22, 0.05]} /><meshStandardMaterial color="#fff6cf" emissive="#ffe9a3" emissiveIntensity={1.2} /></mesh>
      <mesh position={[0, 0.95, -4.83]}><boxGeometry args={[2.1, 0.18, 0.05]} /><meshStandardMaterial color="#7a0d0d" emissive="#ff2222" emissiveIntensity={0.8} /></mesh>
      {[-3.2, 3.2].map((z) => [-1.15, 1.15].map((x) => (
        <mesh key={`${x}${z}`} position={[x, 0.42, z]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.42, 0.42, 0.28, 14]} /><meshStandardMaterial color="#141414" /></mesh>
      )))}
    </group>
  );
  if (type === 'cng') return (
    <group>
      <mesh position={[0, 0.62, 0]} castShadow><boxGeometry args={[1.35, 0.95, 2.1]} /><meshStandardMaterial color="#1e7a34" roughness={0.45} /></mesh>
      <mesh position={[0, 1.18, -0.15]}><boxGeometry args={[1.3, 0.28, 1.6]} /><meshStandardMaterial color="#f5c518" roughness={0.5} /></mesh>
      <mesh position={[0, 0.92, 0.55]}><boxGeometry args={[1.1, 0.55, 0.6]} /><meshStandardMaterial color="#10151c" roughness={0.15} /></mesh>
      {[-0.62, 0.62].map((x) => (
        <mesh key={x} position={[x, 0.28, 0.75]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.28, 0.28, 0.16, 12]} /><meshStandardMaterial color="#141414" /></mesh>
      ))}
      <mesh position={[0, 0.28, -0.85]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.28, 0.28, 0.16, 12]} /><meshStandardMaterial color="#141414" /></mesh>
      <mesh position={[-0.45, 0.62, -1.07]}><boxGeometry args={[0.22, 0.12, 0.05]} /><meshStandardMaterial color="#7a0d0d" emissive="#ff2222" emissiveIntensity={0.9} /></mesh>
      <mesh position={[0.45, 0.62, -1.07]}><boxGeometry args={[0.22, 0.12, 0.05]} /><meshStandardMaterial color="#7a0d0d" emissive="#ff2222" emissiveIntensity={0.9} /></mesh>
    </group>
  );
  if (type === 'rickshaw') return (
    <group>
      <mesh position={[0, 0.55, -0.45]} castShadow><boxGeometry args={[1.15, 0.5, 1.1]} /><meshStandardMaterial color="#b5341f" roughness={0.6} /></mesh>
      <mesh position={[0, 1.25, -0.55]}><boxGeometry args={[1.25, 0.08, 1.15]} /><meshStandardMaterial color="#1e7a34" roughness={0.6} /></mesh>
      <mesh position={[0, 1.02, -1.05]}><boxGeometry args={[1.25, 0.5, 0.07]} /><meshStandardMaterial color="#1e7a34" roughness={0.6} /></mesh>
      <mesh position={[0, 0.95, 0.75]}><boxGeometry args={[0.5, 0.85, 0.45]} /><meshStandardMaterial color="#30508a" /></mesh>
      <mesh position={[0, 1.55, 0.75]}><sphereGeometry args={[0.17, 10, 8]} /><meshStandardMaterial color="#c99b72" /></mesh>
      {[-0.55, 0.55].map((x) => (
        <mesh key={'r' + x} position={[x, 0.36, -0.7]} rotation={[0, 0, Math.PI / 2]}><torusGeometry args={[0.34, 0.05, 8, 18]} /><meshStandardMaterial color="#222" /></mesh>
      ))}
      <mesh position={[0, 0.3, 0.95]} rotation={[0, Math.PI / 2, 0]}><torusGeometry args={[0.28, 0.045, 8, 16]} /><meshStandardMaterial color="#222" /></mesh>
    </group>
  );
  if (type === 'motorcycle') return (
    <group>
      <mesh position={[0, 0.5, 0]} castShadow><boxGeometry args={[0.24, 0.4, 1.7]} /><meshStandardMaterial color={color} roughness={0.4} /></mesh>
      <mesh position={[0, 1.05, 0.1]}><boxGeometry args={[0.42, 0.7, 0.3]} /><meshStandardMaterial color="#26355f" /></mesh>
      <mesh position={[0, 1.58, 0.1]}><sphereGeometry args={[0.19, 10, 8]} /><meshStandardMaterial color="#d8b93a" /></mesh>
      {[0.75, -0.75].map((z) => (
        <mesh key={z} position={[0, 0.32, z]} rotation={[0, 0, Math.PI / 2]}><torusGeometry args={[0.3, 0.06, 8, 18]} /><meshStandardMaterial color="#181818" /></mesh>
      ))}
    </group>
  );
  return (
    <group>
      <Sedan color={color} geometries={sedanGeo} simple />
      <SimpleWheel x={-0.82} z={1.35} />
      <SimpleWheel x={0.82} z={1.35} />
      <SimpleWheel x={-0.82} z={-1.35} />
      <SimpleWheel x={0.82} z={-1.35} />
    </group>
  );

}

export default function Traffic({ network, count }: { network: UttaraNetwork; count: number }) {
  const groups = useRef<(THREE.Group | null)[]>([]);
  const sedanGeo = useMemo(() => createSedanGeometries(), []);
  const agents = useRef<Agent[]>([]);

  const initial = useMemo(() => {
    const list: Agent[] = [];
    const longEdges = network.edges.filter((e) => Math.hypot(e.bx - e.ax, e.bz - e.az) > 28);
    const nearEdges = longEdges.filter((e) => Math.hypot((e.ax + e.bx) / 2 - SPAWN.x, (e.az + e.bz) / 2 - SPAWN.z) < 750);
    const pickEdge = (nearOnly: boolean) => {
      const pool = nearOnly && nearEdges.length ? nearEdges : longEdges.length ? longEdges : network.edges;
      let e = pool[Math.floor(Math.random() * pool.length)];
      for (let tries = 0; tries < 16 && Math.hypot((e.ax + e.bx) / 2 - SPAWN.x, (e.az + e.bz) / 2 - SPAWN.z) < 60; tries++) {
        e = pool[Math.floor(Math.random() * pool.length)];
      }
      return e;
    };
    for (let i = 0; i < count; i++) {
      // half of the traffic starts near the player so the streets feel alive immediately
      const e = pickEdge(i % 2 === 0);
      const flip = Math.random() < 0.5;
      const cur = flip ? e.b : e.a, next = flip ? e.a : e.b;
      const cn = network.nodes.get(cur)!, nn = network.nodes.get(next)!;
      const len = Math.hypot(nn.x - cn.x, nn.z - cn.z);
      const type = TYPES[i % TYPES.length];
      const d0 = Math.random() * len * 0.8;
      const ux0 = len > 0 ? (nn.x - cn.x) / len : 0, uz0 = len > 0 ? (nn.z - cn.z) / len : 1;
      const lane0 = type === 'rickshaw' || type === 'motorcycle' ? 1.1 : 2.1;
      list.push({
        type, cur, next, prev: flip ? e.a : e.b,
        dist: d0, len, speed: CRUISE[type] * 0.6,
        heading: Math.atan2(nn.x - cn.x, nn.z - cn.z),
        color: CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)],
        pos: new THREE.Vector3(cn.x + ux0 * d0 + uz0 * lane0, 0, cn.z + uz0 * d0 - ux0 * lane0),
        phase: Math.random() * 10,
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, count]);
  agents.current = initial;

  useFrame((state, rawDt) => {
    const dt = useGameStore.getState().screen === 'paused' ? 0 : Math.min(rawDt, 0.05);
    const time = state.clock.elapsedTime;
    const list = agents.current;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      // recycle vehicles that wander too far from the player back onto nearby roads,
      // so traffic density around the player stays high everywhere on the big map
      const dPlayer = Math.hypot(a.pos.x - playerRef.pos.x, a.pos.z - playerRef.pos.z);
      if (dPlayer > 1050) {
        for (let tries = 0; tries < 24; tries++) {
          const e = network.edges[Math.floor(Math.random() * network.edges.length)];
          const mx = (e.ax + e.bx) / 2, mz = (e.az + e.bz) / 2;
          const dm = Math.hypot(mx - playerRef.pos.x, mz - playerRef.pos.z);
          if (dm < 260 || dm > 780 || Math.hypot(e.bx - e.ax, e.bz - e.az) < 28) continue;
          const flip = Math.random() < 0.5;
          a.cur = flip ? e.b : e.a; a.next = flip ? e.a : e.b; a.prev = flip ? e.a : e.b;
          const cn0 = network.nodes.get(a.cur), nn0 = network.nodes.get(a.next);
          if (!cn0 || !nn0) break;
          a.len = Math.hypot(nn0.x - cn0.x, nn0.z - cn0.z);
          a.dist = Math.random() * a.len * 0.7;
          a.speed = CRUISE[a.type] * 0.6;
          a.heading = Math.atan2(nn0.x - cn0.x, nn0.z - cn0.z);
          const ux0 = a.len > 0 ? (nn0.x - cn0.x) / a.len : 0, uz0 = a.len > 0 ? (nn0.z - cn0.z) / a.len : 1;
          const lane0 = a.type === 'rickshaw' || a.type === 'motorcycle' ? 1.1 : 2.1;
          a.pos.set(cn0.x + ux0 * a.dist + uz0 * lane0, 0, cn0.z + uz0 * a.dist - ux0 * lane0);
          break;
        }
      }
      const cn = network.nodes.get(a.cur), nn = network.nodes.get(a.next);
      if (!cn || !nn) continue;
      const dx = nn.x - cn.x, dz = nn.z - cn.z;
      const len = Math.max(0.001, Math.hypot(dx, dz));
      const ux = dx / len, uz = dz / len;
      const rx = -uz, rz = ux; // lateral axis; lane offset below puts vehicles on the LEFT (Bangladesh)
      const lane = a.type === 'rickshaw' || a.type === 'motorcycle' ? 1.1 : 2.1;
      const toEnd = len - a.dist;

      let target = CRUISE[a.type];
      if (toEnd < 30) target *= 0.6;
      if (nn.signal && !signalGreenFor(axisOf(dx, dz), time)) {
        if (toEnd < 16) target = Math.min(target, Math.max(0, (toEnd - 8) * 0.5));
      }
      // follow traffic ahead + yield to player
      for (let j = 0; j < list.length; j++) {
        if (j === i) continue;
        const o = list[j].pos;
        const vx = o.x - a.pos.x, vz = o.z - a.pos.z;
        const ahead = vx * ux + vz * uz;
        const lateral = Math.abs(vx * rx + vz * rz);
        if (ahead > 0 && ahead < 11 && lateral < 3) target = Math.min(target, ahead < 5.5 ? 0 : list[j].speed * 0.85);
      }
      const pvx = playerRef.pos.x - a.pos.x, pvz = playerRef.pos.z - a.pos.z;
      const pAhead = pvx * ux + pvz * uz;
      if (pAhead > 0 && pAhead < 8 && Math.abs(pvx * rx + pvz * rz) < 3) target = 0;

      const rate = target > a.speed ? 5.5 : 11;
      a.speed += THREE.MathUtils.clamp(target - a.speed, -rate * dt, rate * dt);
      a.dist += a.speed * dt;

      if (a.dist >= len) {
        a.prev = a.cur; a.cur = a.next;
        a.next = chooseNext(network, a.cur, a.prev);
        a.dist = 0;
        const nn2 = network.nodes.get(a.next);
        if (nn2) { const c2 = network.nodes.get(a.cur)!; a.heading = Math.atan2(nn2.x - c2.x, nn2.z - c2.z); }
      }
      const c2 = network.nodes.get(a.cur), n2 = network.nodes.get(a.next);
      let ux2 = ux, uz2 = uz;
      if (c2 && n2) { const l2 = Math.max(0.001, Math.hypot(n2.x - c2.x, n2.z - c2.z)); ux2 = (n2.x - c2.x) / l2; uz2 = (n2.z - c2.z) / l2; }
      const px = c2 ? c2.x + ux2 * a.dist + uz2 * lane : a.pos.x;
      const pz = c2 ? c2.z + uz2 * a.dist - ux2 * lane : a.pos.z;
      a.pos.set(px, 0, pz);
      const targetHeading = Math.atan2(ux2, uz2);
      let dh = targetHeading - a.heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      a.heading += dh * Math.min(1, dt * 5);

      const g = groups.current[i];
      if (g) {
        g.position.copy(a.pos);
        g.position.y = a.type === 'rickshaw' ? Math.abs(Math.sin(time * 7 + a.phase)) * 0.03 : 0;
        g.rotation.y = a.heading;
      }
      if (trafficDots[i]) { trafficDots[i].x = a.pos.x; trafficDots[i].z = a.pos.z; trafficDots[i].heading = a.heading; }
      else trafficDots[i] = { x: a.pos.x, z: a.pos.z, heading: a.heading };
    }
    trafficDots.length = list.length;
  });

  return (
    <group>
      {initial.map((a, i) => (
        <group key={i} ref={(el) => { groups.current[i] = el; }}>
          <VehicleModel type={a.type} color={a.color} sedanGeo={sedanGeo} />
        </group>
      ))}
    </group>
  );
}
