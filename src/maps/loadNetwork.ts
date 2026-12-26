import type { UttaraNetwork, MapEdge, Building } from './types';
import { buildFallbackNetwork, placeBuildings } from './fallbackNetwork';
import { latLonToLocal, keyOf } from '../utils/geo';

const widthFor = (hw: string) =>
  ['motorway', 'trunk', 'primary'].includes(hw) ? 14 :
  hw === 'secondary' ? 12 : hw === 'tertiary' ? 10 : hw === 'service' ? 6 : 8.5;

async function fetchJson(url: string): Promise<any | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

function networkFromRoadsGeoJSON(gj: any): UttaraNetwork | null {
  const features = gj?.features ?? [];
  if (!features.length) return null;
  const nodes = new Map<string, UttaraNetwork['nodes'] extends Map<string, infer V> ? V : never>();
  const edges: MapEdge[] = [];
  const adjacency = new Map<string, string[]>();
  let bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  const ensure = (x: number, z: number) => {
    const id = keyOf(x, z);
    if (!nodes.has(id)) (nodes as Map<string, any>).set(id, { id, x, z, signal: false });
    bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minZ = Math.min(bounds.minZ, z); bounds.maxZ = Math.max(bounds.maxZ, z);
    return id;
  };
  let id = 0;
  for (const f of features) {
    const coords: number[][] = f.geometry?.coordinates ?? [];
    if (coords.length < 2) continue;
    const pts = coords.map(([lon, lat]) => latLonToLocal(lat, lon));
    const props = f.properties ?? {};
    const width = widthFor(props.highway ?? 'residential');
    const oneway = props.oneway === 'yes' || props.oneway === 'true';
    const onewayRev = props.oneway === '-1';
    for (let i = 0; i < pts.length - 1; i++) {
      const a = ensure(pts[i].x, pts[i].z), b = ensure(pts[i + 1].x, pts[i + 1].z);
      if (a === b) continue;
      edges.push({
        id: id++, a, b, ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z,
        width, name: props.name ?? 'Uttara road', oneway, avenue: width >= 11,
      });
      if (!adjacency.has(a)) adjacency.set(a, []);
      if (!adjacency.has(b)) adjacency.set(b, []);
      if (!onewayRev) adjacency.get(a)!.push(b);
      if (!oneway) adjacency.get(b)!.push(a);
      if (onewayRev) adjacency.get(b)!.push(a);
    }
  }
  if (edges.length < 10) return null;
  // Signalize only major junctions: degree >= 3 with at least two avenue-class
  // roads meeting, spaced at least 180 m apart (the digitized PNG network has a
  // junction every ~45 m in the sectors, so signalling all of them would jam traffic).
  const avenueCount = new Map<string, number>();
  for (const e of edges) {
    if (!e.avenue) continue;
    avenueCount.set(e.a, (avenueCount.get(e.a) ?? 0) + 1);
    avenueCount.set(e.b, (avenueCount.get(e.b) ?? 0) + 1);
  }
  const candidates: { id: string; x: number; z: number; score: number }[] = [];
  adjacency.forEach((ns, nodeId) => {
    const av = avenueCount.get(nodeId) ?? 0;
    if (ns.length >= 3 && av >= 2) {
      const n = (nodes as Map<string, any>).get(nodeId);
      const interior = n.x > bounds.minX + 80 && n.x < bounds.maxX - 80 && n.z > bounds.minZ + 80 && n.z < bounds.maxZ - 80;
      if (interior) candidates.push({ id: nodeId, x: n.x, z: n.z, score: av });
    }
  });
  candidates.sort((a, b) => b.score - a.score);
  const chosen: { x: number; z: number }[] = [];
  for (const c of candidates) {
    if (chosen.length >= 48) break;
    if (chosen.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 180)) continue;
    (nodes as Map<string, any>).get(c.id).signal = true;
    chosen.push(c);
  }
  const net: UttaraNetwork = {
    nodes: nodes as UttaraNetwork['nodes'], edges, adjacency, buildings: [],
    bounds: { minX: bounds.minX, maxX: bounds.maxX, minZ: bounds.minZ, maxZ: bounds.maxZ },
    source: 'Digitized from supplied road_network.png (public/maps/uttara/roads.geojson)',
  };
  return net;
}

function buildingsFromGeoJSON(gj: any): Building[] {
  const out: Building[] = [];
  const palette = ['#cbb89d', '#b7a284', '#9fb4c0', '#c0a08a', '#a8b8a4', '#d3c5ae', '#8fa3b0'];
  let i = 0;
  for (const f of gj?.features ?? []) {
    const rings = f.geometry?.type === 'Polygon' ? f.geometry.coordinates : [];
    const ring = rings?.[0] ?? [];
    if (ring.length < 4) continue;
    const pts = ring.map(([lon, lat]: number[]) => latLonToLocal(lat, lon));
    // oriented rectangle: edge0 = width along the road frontage, edge1 = depth
    const cx = pts.reduce((s2: number, q: any) => s2 + q.x, 0) / pts.length;
    const cz = pts.reduce((s2: number, q: any) => s2 + q.z, 0) / pts.length;
    const e0x = pts[1].x - pts[0].x, e0z = pts[1].z - pts[0].z;
    const e1x = pts[2].x - pts[1].x, e1z = pts[2].z - pts[1].z;
    let w = Math.hypot(e0x, e0z), d = Math.hypot(e1x, e1z);
    let ry = Math.atan2(-e0z, e0x);
    if (!(w >= 4 && d >= 4)) { // fall back to axis-aligned bbox for irregular footprints
      const xs = pts.map((q: any) => q.x), zs = pts.map((q: any) => q.z);
      w = Math.max(...xs) - Math.min(...xs); d = Math.max(...zs) - Math.min(...zs); ry = 0;
    }
    if (w < 4 || d < 4 || w > 160 || d > 160) continue;
    const hm = Number((f.properties ?? {}).height_m);
    out.push({ x: cx, z: cz, w, d, ry, h: Number.isFinite(hm) && hm > 0 ? hm : 9 + ((i * 37) % 30), color: palette[i++ % palette.length] });
  }
  return out;
}

export async function loadUttaraNetwork(): Promise<UttaraNetwork> {
  const [roads, buildings] = await Promise.all([
    fetchJson('maps/uttara/roads.geojson'),
    fetchJson('maps/uttara/buildings.geojson'),
  ]);
  let net = roads ? networkFromRoadsGeoJSON(roads) : null;
  if (!net) return buildFallbackNetwork();
  const b = buildings ? buildingsFromGeoJSON(buildings) : [];
  net.buildings = b.length > 20 ? b : placeBuildings(net);
  return net;
}
