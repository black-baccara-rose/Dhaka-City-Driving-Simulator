import type { UttaraNetwork, MapEdge, Building } from './types';
import { keyOf, SPAWN } from '../utils/geo';

export function mulberry32(seed: number) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distToSegment(px: number, pz: number, e: MapEdge) {
  const dx = e.bx - e.ax, dz = e.bz - e.az;
  const len2 = dx * dx + dz * dz || 1;
  let t = ((px - e.ax) * dx + (pz - e.az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = e.ax + t * dx, cz = e.az + t * dz;
  return Math.hypot(px - cx, pz - cz);
}
export const distToRoads = (x: number, z: number, edges: MapEdge[]) =>
  edges.reduce((m, e) => Math.min(m, distToSegment(x, z, e)), Infinity);

const PALETTE = ['#cbb89d', '#b7a284', '#9fb4c0', '#c0a08a', '#a8b8a4', '#d3c5ae', '#8fa3b0', '#c9b8a3', '#b5bfae', '#d8cfc0'];

export function placeBuildings(net: UttaraNetwork, target = 340): Building[] {
  const rnd = mulberry32(202401);
  const out: Building[] = [];
  let attempts = 0;
  while (out.length < target && attempts < 6000) {
    attempts++;
    const x = net.bounds.minX + 40 + rnd() * (net.bounds.maxX - net.bounds.minX - 80);
    const z = net.bounds.minZ + 40 + rnd() * (net.bounds.maxZ - net.bounds.minZ - 80);
    const w = 16 + rnd() * 20, d = 16 + rnd() * 20;
    const centreBoost = 1 + Math.max(0, 1 - Math.abs(z + 180) / 600) * 0.9 + Math.max(0, 1 - Math.abs(x) / 800) * 0.4;
    const h = (9 + rnd() * 30) * centreBoost;
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 34) continue; // keep spawn clear
    if (distToRoads(x, z, net.edges) < Math.max(w, d) / 2 + 9) continue;
    if (out.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 + 6 && Math.abs(b.z - z) < (b.d + d) / 2 + 6)) continue;
    out.push({ x, z, w, d, h, color: PALETTE[Math.floor(rnd() * PALETTE.length)] });
  }
  return out;
}

/**
 * Bundled fallback network. This approximates the Uttara sector-grid topology so the
 * game is playable offline; run `npm run extract:uttara` (scripts/extract-uttara.mjs)
 * against the Overpass API to replace it with exact OpenStreetMap geometry.
 * The app loads public/maps/uttara/roads.geojson first and only uses this if missing.
 */
export function buildFallbackNetwork(): UttaraNetwork {
  const xs: number[] = []; for (let x = -720; x <= 720; x += 90) xs.push(x);
  const zs: number[] = []; for (let z = -540; z <= 540; z += 90) zs.push(z);
  const nodes = new Map<string, UttaraNetwork['nodes'] extends Map<string, infer V> ? V : never>();
  const edges: MapEdge[] = [];
  const adjacency = new Map<string, string[]>();
  const nodeId = (x: number, z: number) => keyOf(x, z);
  const ensure = (x: number, z: number) => {
    const id = nodeId(x, z);
    if (!nodes.has(id)) nodes.set(id, { id, x, z, signal: x % 180 === 0 && z % 180 === 0 });
    return id;
  };
  const sectorOf = (x: number, z: number) => (x < 0 ? (z < 0 ? 7 : 14) : z < 0 ? (x > 300 ? 13 : 6) : 11);
  const vName = (x: number) => x === 360 ? 'Jashimuddin Avenue' : x === -360 ? 'Airport Road' : x % 180 === 0 ? `Avenue Road ${Math.round((x + 720) / 180) + 1}` : `Sector Road, Uttara`;
  const hName = (z: number) => z === -180 ? 'Sonargaon Janapath' : z % 180 === 0 ? `Janapath Avenue ${Math.round((z + 540) / 180) + 1}` : `Sector Road, Uttara`;
  let id = 0;
  const link = (ax: number, az: number, bx: number, bz: number, vertical: boolean) => {
    const a = ensure(ax, az), b = ensure(bx, bz);
    const avenue = vertical ? ax % 180 === 0 : az % 180 === 0;
    edges.push({
      id: id++, a, b, ax, az, bx, bz,
      width: avenue ? (vertical && az === -180 ? 14 : 12) : 7.5,
      name: vertical ? vName(ax) : hName(az), oneway: false, avenue,
      cls: avenue ? 'main' : 'branch', yA: 0, yB: 0,
    });
    if (!adjacency.has(a)) adjacency.set(a, []);
    if (!adjacency.has(b)) adjacency.set(b, []);
    adjacency.get(a)!.push(b); adjacency.get(b)!.push(a);
  };
  for (const z of zs) for (let i = 0; i < xs.length - 1; i++) link(xs[i], z, xs[i + 1], z, false);
  for (const x of xs) for (let i = 0; i < zs.length - 1; i++) link(x, zs[i], x, zs[i + 1], true);
  const net: UttaraNetwork = {
    nodes: nodes as UttaraNetwork['nodes'], edges, adjacency, buildings: [], tolls: [],
    bounds: { minX: -720, maxX: 720, minZ: -540, maxZ: 540 },
    source: 'Bundled fallback sector-grid (replace via scripts/extract-uttara.mjs)',
  };
  net.buildings = placeBuildings(net);
  return net;
}
