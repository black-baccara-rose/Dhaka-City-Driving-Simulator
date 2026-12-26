import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { UttaraNetwork, MapEdge, EdgeCls } from '../maps/types';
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
  offX: number; offZ: number; // smoothed lane-offset vector (blended across junctions)
}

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

function chooseNext(net: UttaraNetwork, from: string, exclude: string, type?: VType): string {
  const ns = net.adjacency.get(from) ?? [];
  const opts = ns.filter((n) => n !== exclude);
  // layer-aware turns: traffic on the overbridge deck stays on deck/ramps and
  // never drops straight off the side at a crossing node (and vice versa).
  // Cars only on the bridge: buses/CNG/rickshaws/motorcycles never climb.
  const inCls = edgeBetween(net, exclude, from)?.cls;
  const allowed = (c: EdgeCls) => {
    if ((c === 'deck' || c === 'ramp') && type && type !== 'car') return false;
    return !inCls || inCls === 'ramp' || c === 'ramp' || (inCls === 'deck' ? c === 'deck' : c === 'main' || c === 'branch');
  };
  const layered = opts.filter((n) => allowed(edgeBetween(net, from, n)?.cls ?? 'branch'));
  const pool = layered.length ? layered : opts.length ? opts : ns;
  return pool[Math.floor(Math.random() * pool.length)] ?? from;
}


let destTexCache: THREE.Texture | null = null;
function destinationTexture() {
  if (destTexCache) return destTexCache;
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0a0a0a'; g.fillRect(0, 0, 512, 96);
  g.font = 'bold 44px "Courier New", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = '#ff9a1f'; g.shadowBlur = 14;
  g.fillStyle = '#ffa62b';
  g.fillText('UTTARA - AIRPORT', 256, 50);
  g.fillText('UTTARA - AIRPORT', 256, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  destTexCache = tex;
  return tex;
}

function VehicleModel({ type, color, sedanGeo }: { type: VType; color: string; sedanGeo: SedanGeometries }) {
  if (type === 'bus') return (
    <group>
      {/* BRTC-style red city bus: sloped windshield, LED destination board, black window band */}
      <mesh position={[0, 0.45, 0]}><boxGeometry args={[2.47, 0.5, 9.62]} /><meshStandardMaterial color="#2a2d31" roughness={0.8} /></mesh>
      <mesh position={[0, 1.25, 0]} castShadow><boxGeometry args={[2.45, 1.15, 9.6]} /><meshStandardMaterial color="#c1271b" roughness={0.42} metalness={0.25} /></mesh>
      <mesh position={[0, 2.12, 0]}><boxGeometry args={[2.5, 0.72, 9.65]} /><meshStandardMaterial color="#10161f" metalness={0.45} roughness={0.16} /></mesh>
      <mesh position={[0, 2.56, 0]} castShadow><boxGeometry args={[2.42, 0.22, 9.4]} /><meshStandardMaterial color="#a51f16" roughness={0.5} /></mesh>
      <mesh position={[0, 2.72, -0.4]}><boxGeometry args={[1.5, 0.16, 4.6]} /><meshStandardMaterial color="#cfd4d8" roughness={0.6} /></mesh>
      <mesh position={[0, 1.72, 0]}><boxGeometry args={[2.5, 0.16, 9.68]} /><meshStandardMaterial color="#eef1f3" roughness={0.55} /></mesh>
      {/* sloped front windshield */}
      <mesh position={[0, 1.98, 4.84]} rotation={[-0.16, 0, 0]}>
        <boxGeometry args={[2.16, 0.98, 0.07]} />
        <meshStandardMaterial color="#0d141d" metalness={0.5} roughness={0.12} />
      </mesh>
      {/* destination display */}
      <mesh position={[0, 2.5, 4.84]}>
        <boxGeometry args={[1.74, 0.36, 0.07]} />
        <meshStandardMaterial color="#0a0a0a" roughness={0.4} />
      </mesh>
      <mesh position={[0, 2.5, 4.885]}>
        <planeGeometry args={[1.66, 0.3]} />
        <meshBasicMaterial map={destinationTexture()} />
      </mesh>
      {/* front lamps, grille, bumper, plate */}
      {[-0.88, 0.88].map((x) => (
        <mesh key={x} position={[x, 0.94, 4.83]}><boxGeometry args={[0.5, 0.2, 0.06]} /><meshStandardMaterial color="#fff6cf" emissive="#ffe9a3" emissiveIntensity={1.3} /></mesh>
      ))}
      {[-1.14, 1.14].map((x) => (
        <mesh key={x} position={[x, 0.94, 4.83]}><boxGeometry args={[0.16, 0.14, 0.06]} /><meshStandardMaterial color="#d98a1f" emissive="#b96a00" emissiveIntensity={0.5} /></mesh>
      ))}
      <mesh position={[0, 0.8, 4.83]}><boxGeometry args={[0.92, 0.3, 0.06]} /><meshStandardMaterial color="#1a1c1f" roughness={0.5} /></mesh>
      <mesh position={[0, 0.42, 4.85]}><boxGeometry args={[2.4, 0.28, 0.1]} /><meshStandardMaterial color="#23262b" roughness={0.6} /></mesh>
      <mesh position={[0, 0.64, 4.87]}><boxGeometry args={[0.5, 0.14, 0.02]} /><meshStandardMaterial color="#eef1f3" /></mesh>
      {/* mirrors on arms */}
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh position={[sd * 1.34, 2.38, 4.72]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.03, 0.03, 0.34, 8]} />
            <meshStandardMaterial color="#22252a" />
          </mesh>
          <mesh position={[sd * 1.52, 2.3, 4.72]} castShadow>
            <boxGeometry args={[0.09, 0.44, 0.24]} />
            <meshStandardMaterial color="#14161a" roughness={0.4} />
          </mesh>
        </group>
      ))}
      {/* passenger doors on the left side with yellow edge trim */}
      {[3.1, -0.6].map((z) => (
        <group key={z}>
          <mesh position={[-1.26, 1.48, z]}><boxGeometry args={[0.05, 1.9, 1.15]} /><meshStandardMaterial color="#141a21" metalness={0.3} roughness={0.3} /></mesh>
          <mesh position={[-1.27, 1.48, z + 0.6]}><boxGeometry args={[0.05, 1.9, 0.07]} /><meshStandardMaterial color="#f5c518" roughness={0.5} /></mesh>
        </group>
      ))}
      {/* rear window + tail lights + bumper */}
      <mesh position={[0, 2.12, -4.84]}><boxGeometry args={[1.9, 0.62, 0.06]} /><meshStandardMaterial color="#10161f" metalness={0.4} roughness={0.18} /></mesh>
      {[-1.05, 1.05].map((x) => (
        <mesh key={x} position={[x, 1.12, -4.83]}><boxGeometry args={[0.22, 0.56, 0.06]} /><meshStandardMaterial color="#7a0d0d" emissive="#ff2222" emissiveIntensity={0.85} /></mesh>
      ))}
      <mesh position={[0, 0.42, -4.85]}><boxGeometry args={[2.4, 0.28, 0.1]} /><meshStandardMaterial color="#23262b" roughness={0.6} /></mesh>
      <mesh position={[0, 0.66, -4.87]}><boxGeometry args={[0.5, 0.14, 0.02]} /><meshStandardMaterial color="#eef1f3" /></mesh>
      <SimpleWheel x={-1.12} z={3.1} r={0.48} w={0.34} />
      <SimpleWheel x={1.12} z={3.1} r={0.48} w={0.34} />
      <SimpleWheel x={-1.12} z={-3.1} r={0.48} w={0.34} />
      <SimpleWheel x={1.12} z={-3.1} r={0.48} w={0.34} />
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
      {/* wheels: torus tires in the YZ plane with hubs + spokes */}
      {[0.78, -0.78].map((z) => (
        <group key={z} position={[0, 0.33, z]}>
          <mesh rotation={[0, Math.PI / 2, 0]} castShadow>
            <torusGeometry args={[0.27, 0.075, 10, 22]} />
            <meshStandardMaterial color="#151515" roughness={0.9} />
          </mesh>
          {[0, 1, 2].map((i) => (
            <mesh key={i} rotation={[i * Math.PI / 3, 0, 0]}>
              <boxGeometry args={[0.045, 0.5, 0.045]} />
              <meshStandardMaterial color="#3a3f45" metalness={0.6} roughness={0.4} />
            </mesh>
          ))}
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.07, 0.07, 0.1, 10]} />
            <meshStandardMaterial color="#8f979e" metalness={0.7} roughness={0.35} />
          </mesh>
        </group>
      ))}
      {/* front fork (chrome, raked) */}
      {[-0.08, 0.08].map((x) => (
        <mesh key={x} position={[x, 0.72, 0.62]} rotation={[-0.42, 0, 0]}>
          <cylinderGeometry args={[0.028, 0.028, 0.95, 8]} />
          <meshStandardMaterial color="#c7ccd2" metalness={0.85} roughness={0.3} />
        </mesh>
      ))}
      {/* front mudguard: three angled segments following the wheel */}
      {([[0.60, 1.03, 0.78], [0.72, 0.80, 0], [0.60, 0.53, -0.78]] as const).map(([y, z, rx], i) => (
        <mesh key={i} position={[0, y, z]} rotation={[rx, 0, 0]}>
          <boxGeometry args={[0.19, 0.04, 0.3]} />
          <meshStandardMaterial color={color} roughness={0.4} metalness={0.25} />
        </mesh>
      ))}
      {/* headlamp cowl + lamp + flyscreen */}
      <mesh position={[0, 1.04, 0.66]} rotation={[-0.35, 0, 0]} castShadow>
        <boxGeometry args={[0.34, 0.44, 0.3]} />
        <meshStandardMaterial color={color} roughness={0.35} metalness={0.3} />
      </mesh>
      <mesh position={[0, 1.08, 0.83]} rotation={[-0.35, 0, 0]}>
        <boxGeometry args={[0.24, 0.2, 0.06]} />
        <meshStandardMaterial color="#fff6cf" emissive="#ffe9a3" emissiveIntensity={1.6} />
      </mesh>
      <mesh position={[0, 1.34, 0.6]} rotation={[-0.55, 0, 0]}>
        <boxGeometry args={[0.3, 0.26, 0.03]} />
        <meshStandardMaterial color="#10151c" metalness={0.4} roughness={0.15} />
      </mesh>
      {/* handlebar, grips, mirrors */}
      <mesh position={[0, 1.2, 0.44]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.022, 0.022, 0.58, 8]} />
        <meshStandardMaterial color="#22252a" metalness={0.6} roughness={0.4} />
      </mesh>
      {[-0.27, 0.27].map((x) => (
        <mesh key={x} position={[x, 1.2, 0.44]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.032, 0.032, 0.11, 8]} />
          <meshStandardMaterial color="#151515" roughness={0.7} />
        </mesh>
      ))}
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh position={[sd * 0.3, 1.34, 0.42]} rotation={[0, 0, sd * 0.5]}>
            <cylinderGeometry args={[0.014, 0.014, 0.26, 6]} />
            <meshStandardMaterial color="#22252a" />
          </mesh>
          <mesh position={[sd * 0.37, 1.45, 0.42]} scale={[1, 1.25, 0.45]}>
            <sphereGeometry args={[0.075, 10, 8]} />
            <meshStandardMaterial color={color} roughness={0.35} />
          </mesh>
        </group>
      ))}
      {/* fuel tank (scaled sphere) + side panels */}
      <mesh position={[0, 0.94, 0.16]} scale={[0.62, 0.52, 1.3]} castShadow>
        <sphereGeometry args={[0.30, 14, 10]} />
        <meshStandardMaterial color={color} roughness={0.28} metalness={0.35} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * 0.17, 0.68, -0.12]} rotation={[0, 0, sd * 0.12]}>
          <boxGeometry args={[0.05, 0.3, 0.62]} />
          <meshStandardMaterial color={color} roughness={0.45} metalness={0.2} />
        </mesh>
      ))}
      {/* long seat + raised tail */}
      <mesh position={[0, 0.9, -0.38]} rotation={[0.05, 0, 0]} castShadow>
        <boxGeometry args={[0.27, 0.13, 0.85]} />
        <meshStandardMaterial color="#17181a" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.97, -0.82]} rotation={[0.35, 0, 0]}>
        <boxGeometry args={[0.24, 0.1, 0.34]} />
        <meshStandardMaterial color={color} roughness={0.4} />
      </mesh>
      {/* engine block + round side covers */}
      <mesh position={[0, 0.47, 0.02]} castShadow>
        <boxGeometry args={[0.34, 0.36, 0.48]} />
        <meshStandardMaterial color="#1d1f23" roughness={0.6} metalness={0.4} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * 0.19, 0.47, 0.05]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.11, 0.11, 0.04, 14]} />
          <meshStandardMaterial color="#33373d" metalness={0.7} roughness={0.35} />
        </mesh>
      ))}
      {/* chrome exhaust along the right side */}
      <mesh position={[0.21, 0.4, -0.18]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.035, 0.045, 0.75, 10]} />
        <meshStandardMaterial color="#c7ccd2" metalness={0.9} roughness={0.25} />
      </mesh>
      <mesh position={[0.21, 0.46, -0.66]} rotation={[Math.PI / 2 - 0.12, 0, 0]}>
        <cylinderGeometry args={[0.065, 0.075, 0.42, 12]} />
        <meshStandardMaterial color="#d7dce1" metalness={0.9} roughness={0.22} />
      </mesh>
      {/* red rear shocks + swingarm */}
      {[-0.15, 0.15].map((x) => (
        <mesh key={x} position={[x, 0.58, -0.58]} rotation={[0.38, 0, 0]}>
          <cylinderGeometry args={[0.04, 0.04, 0.5, 8]} />
          <meshStandardMaterial color="#c62828" roughness={0.5} />
        </mesh>
      ))}
      {[-0.1, 0.1].map((x) => (
        <mesh key={x} position={[x, 0.36, -0.55]} rotation={[Math.PI / 2, 0, 0]}>
          <boxGeometry args={[0.06, 0.08, 0.6]} />
          <meshStandardMaterial color="#22252a" roughness={0.6} />
        </mesh>
      ))}
      <mesh position={[0, 0.88, -0.97]} rotation={[0.3, 0, 0]}>
        <boxGeometry args={[0.16, 0.09, 0.05]} />
        <meshStandardMaterial color="#7a0d0d" emissive="#ff2222" emissiveIntensity={0.9} />
      </mesh>
      <mesh position={[0, 0.72, -1.0]} rotation={[0.25, 0, 0]}>
        <boxGeometry args={[0.2, 0.13, 0.02]} />
        <meshStandardMaterial color="#e8e8e2" roughness={0.5} />
      </mesh>
      {/* rider: jacket torso leaning forward, arms to bars, legs, helmet + visor */}
      <mesh position={[0, 1.28, -0.08]} rotation={[0.38, 0, 0]} castShadow>
        <boxGeometry args={[0.38, 0.58, 0.24]} />
        <meshStandardMaterial color={color} roughness={0.7} />
      </mesh>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh position={[sd * 0.24, 1.32, 0.22]} rotation={[-1.0, 0, 0]}>
            <cylinderGeometry args={[0.055, 0.05, 0.5, 8]} />
            <meshStandardMaterial color={color} roughness={0.7} />
          </mesh>
          <mesh position={[sd * 0.2, 0.78, 0.02]} rotation={[-0.75, 0, 0]}>
            <cylinderGeometry args={[0.07, 0.06, 0.5, 8]} />
            <meshStandardMaterial color="#26304a" roughness={0.8} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 1.66, -0.02]} castShadow>
        <sphereGeometry args={[0.175, 14, 10]} />
        <meshStandardMaterial color={color} roughness={0.25} metalness={0.2} />
      </mesh>
      <mesh position={[0, 1.64, 0.13]}>
        <boxGeometry args={[0.24, 0.09, 0.12]} />
        <meshStandardMaterial color="#10151c" metalness={0.5} roughness={0.15} />
      </mesh>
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
    const pickEdge = (nearOnly: boolean, groundOnly: boolean) => {
      const base = groundOnly ? longEdges.filter((e) => e.cls === 'main' || e.cls === 'branch') : longEdges;
      const nearEdges = base.filter((e) => Math.hypot((e.ax + e.bx) / 2 - SPAWN.x, (e.az + e.bz) / 2 - SPAWN.z) < 750);
      const pool = nearOnly && nearEdges.length ? nearEdges : base.length ? base : network.edges;
      let e = pool[Math.floor(Math.random() * pool.length)];
      for (let tries = 0; tries < 16 && Math.hypot((e.ax + e.bx) / 2 - SPAWN.x, (e.az + e.bz) / 2 - SPAWN.z) < 60; tries++) {
        e = pool[Math.floor(Math.random() * pool.length)];
      }
      return e;
    };
    for (let i = 0; i < count; i++) {
      // half of the traffic starts near the player so the streets feel alive immediately
      const type0 = TYPES[i % TYPES.length];
      const e = pickEdge(i % 2 === 0, type0 !== 'car'); // only cars spawn on the overbridge
      const flip = Math.random() < 0.5;
      const cur = flip ? e.b : e.a, next = flip ? e.a : e.b;
      const cn = network.nodes.get(cur)!, nn = network.nodes.get(next)!;
      const len = Math.hypot(nn.x - cn.x, nn.z - cn.z);
      const type = type0;
      const d0 = Math.random() * len * 0.8;
      const ux0 = len > 0 ? (nn.x - cn.x) / len : 0, uz0 = len > 0 ? (nn.z - cn.z) / len : 1;
      const lane0 = type === 'rickshaw' || type === 'motorcycle' ? 1.1 : 2.1;
      const yStart = flip ? e.yB : e.yA, yEnd = flip ? e.yA : e.yB;
      list.push({
        type, cur, next, prev: flip ? e.a : e.b,
        dist: d0, len, speed: CRUISE[type] * 0.6,
        heading: Math.atan2(nn.x - cn.x, nn.z - cn.z),
        color: CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)],
        pos: new THREE.Vector3(cn.x + ux0 * d0 + uz0 * lane0, yStart + (yEnd - yStart) * (len > 0 ? d0 / len : 0), cn.z + uz0 * d0 - ux0 * lane0),
        phase: Math.random() * 10,
        offX: uz0 * lane0, offZ: -ux0 * lane0,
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
          if (a.type !== 'car' && (e.cls === 'deck' || e.cls === 'ramp')) continue; // bridge is cars-only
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
          const ec0 = edgeBetween(network, a.cur, a.next);
          const yy0 = ec0 ? (ec0.a === a.cur ? ec0.yA : ec0.yB) + (((ec0.a === a.cur ? ec0.yB : ec0.yA)) - (ec0.a === a.cur ? ec0.yA : ec0.yB)) * (a.len > 0 ? a.dist / a.len : 0) : 0;
          a.pos.set(cn0.x + ux0 * a.dist + uz0 * lane0, yy0, cn0.z + uz0 * a.dist - ux0 * lane0);
          a.offX = uz0 * lane0; a.offZ = -ux0 * lane0;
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
        a.next = chooseNext(network, a.cur, a.prev, a.type);
        a.dist = 0;
        const nn2 = network.nodes.get(a.next);
        if (nn2) { const c2 = network.nodes.get(a.cur)!; a.heading = Math.atan2(nn2.x - c2.x, nn2.z - c2.z); }
      }
      const c2 = network.nodes.get(a.cur), n2 = network.nodes.get(a.next);
      let ux2 = ux, uz2 = uz;
      if (c2 && n2) { const l2 = Math.max(0.001, Math.hypot(n2.x - c2.x, n2.z - c2.z)); ux2 = (n2.x - c2.x) / l2; uz2 = (n2.z - c2.z) / l2; }
      // Blend the lane offset across junction switches instead of teleporting
      // sideways: vehicles sweep through turns on the LEFT (Bangladesh) like a
      // real turning radius, never darting to the wrong side at crossings.
      const kOff = Math.min(1, dt * 3.2);
      a.offX += (uz2 * lane - a.offX) * kOff;
      a.offZ += (-ux2 * lane - a.offZ) * kOff;
      const px = c2 ? c2.x + ux2 * a.dist + a.offX : a.pos.x;
      const pz = c2 ? c2.z + uz2 * a.dist + a.offZ : a.pos.z;
      const ec = c2 && n2 ? edgeBetween(network, a.cur, a.next) : undefined;
      let yy = 0, yCur = 0, yNext = 0;
      if (ec) {
        yCur = ec.a === a.cur ? ec.yA : ec.yB;
        yNext = ec.a === a.cur ? ec.yB : ec.yA;
        yy = yCur + (yNext - yCur) * Math.min(1, a.dist / len);
      }
      a.pos.set(px, yy, pz);
      const targetHeading = Math.atan2(ux2, uz2);
      let dh = targetHeading - a.heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      a.heading += dh * Math.min(1, dt * 5);

      const g = groups.current[i];
      if (g) {
        g.position.copy(a.pos);
        g.position.y = yy + (a.type === 'rickshaw' ? Math.abs(Math.sin(time * 7 + a.phase)) * 0.03 : 0);
        g.rotation.y = a.heading;
        g.rotation.x = -Math.atan2(yNext - yCur, len) * 0.9;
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
