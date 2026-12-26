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
  // Signalize well-connected interior junctions (degree >= 3).
  adjacency.forEach((ns, nodeId) => {
    if (ns.length >= 3) {
      const n = (nodes as Map<string, any>).get(nodeId);
      const interior = n.x > bounds.minX + 60 && n.x < bounds.maxX - 60 && n.z > bounds.minZ + 60 && n.z < bounds.maxZ - 60;
      n.signal = interior;
    }
  });
  const net: UttaraNetwork = {
    nodes: nodes as UttaraNetwork['nodes'], edges, adjacency, buildings: [],
    bounds: { minX: bounds.minX, maxX: bounds.maxX, minZ: bounds.minZ, maxZ: bounds.maxZ },
    source: 'OpenStreetMap via public/maps/uttara/roads.geojson (ODbL)',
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
    const xs = pts.map((p: any) => p.x), zs = pts.map((p: any) => p.z);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
    const w = maxX - minX, d = maxZ - minZ;
    if (w < 4 || d < 4 || w > 160 || d > 160) continue;
    out.push({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, w, d, h: 9 + ((i * 37) % 30), color: palette[i++ % palette.length] });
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
