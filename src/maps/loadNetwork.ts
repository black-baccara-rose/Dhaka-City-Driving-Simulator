import type { UttaraNetwork, MapEdge, Building, EdgeCls, TollPoint } from './types';

export const DECK_Y = 6; // overbridge deck height in metres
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
  // spatial grid so deck/ramp feature endpoints can snap to the nearest
  // existing node (joins the traced overbridge/ramps into the ground graph)
  const grid = new Map<string, string[]>();
  const cellOf = (x: number, z: number) => `${Math.floor(x / 30)},${Math.floor(z / 30)}`;
  const ensure = (x: number, z: number) => {
    const id = keyOf(x, z);
    if (!nodes.has(id)) {
      (nodes as Map<string, any>).set(id, { id, x, z, signal: false });
      const k = cellOf(x, z);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k)!.push(id);
    }
    bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minZ = Math.min(bounds.minZ, z); bounds.maxZ = Math.max(bounds.maxZ, z);
    return id;
  };
  const snapTo = (x: number, z: number, r: number, excludeId?: string, allowSet?: Set<string>): string | null => {
    if (r <= 0) return null;
    const cx = Math.floor(x / 30), cz = Math.floor(z / 30), cr = Math.ceil(r / 30);
    let best: string | null = null, bd = r;
    for (let i = cx - cr; i <= cx + cr; i++) for (let j = cz - cr; j <= cz + cr; j++) {
      for (const id of grid.get(`${i},${j}`) ?? []) {
        if (id === excludeId || (allowSet && !allowSet.has(id))) continue;
        const n = (nodes as Map<string, any>).get(id);
        const d = Math.hypot(n.x - x, n.z - z);
        if (d < bd) { bd = d; best = id; }
      }
    }
    return best;
  };
  // pass 1: create every exact vertex node first, so endpoint snapping in
  // pass 2 is order-independent (the same coordinate always snaps the same way).
  // Also record which nodes touch deck / ground edges so snapping can be
  // class-restricted (deck endpoints only join the deck, ramp endpoints only
  // join deck-or-ground anchors — never stray ramp-internal vertices).
  const deckTouchNodes = new Set<string>(), groundTouchNodes = new Set<string>();
  for (const f of features) {
    const coords: number[][] = f.geometry?.coordinates ?? [];
    if (coords.length < 2) continue;
    const ppts = coords.map(([lon, lat]) => latLonToLocal(lat, lon));
    for (const p of ppts) ensure(p.x, p.z);
    const felev = (f.properties ?? {}).elev;
    const touchSet = felev === 'deck' ? deckTouchNodes : felev === 'ramp' ? null : groundTouchNodes;
    if (touchSet) for (const p of ppts) touchSet.add(keyOf(p.x, p.z));
  }
  const anchorNodes = new Set<string>([...deckTouchNodes, ...groundTouchNodes]);
  let id = 0;
  for (const f of features) {
    const coords: number[][] = f.geometry?.coordinates ?? [];
    if (coords.length < 2) continue;
    const pts = coords.map(([lon, lat]) => latLonToLocal(lat, lon));
    const props = f.properties ?? {};
    const elev: 'deck' | 'ramp' | 'ground' = props.elev === 'deck' || props.elev === 'ramp' ? props.elev : 'ground';
    let width = widthFor(props.highway ?? 'residential');
    if (elev === 'deck') width = 12; else if (elev === 'ramp') width = 10;
    const cls: EdgeCls = elev !== 'ground' ? elev : (width >= 11 ? 'main' : 'branch');
    const snapR = Number(props.snap) || 0;
    const oneway = props.oneway === 'yes' || props.oneway === 'true';
    const onewayRev = props.oneway === '-1';
    const at = (i: number) => {
      const p = pts[i];
      const ownId = keyOf(p.x, p.z);
      if (snapR > 0 && (i === 0 || i === pts.length - 1)) {
        const allow = cls === 'deck' ? deckTouchNodes : cls === 'ramp' ? anchorNodes : undefined;
        const s = snapTo(p.x, p.z, snapR, ownId, allow);
        if (s) return s;
      }
      return ownId;
    };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = at(i), b = at(i + 1);
      if (a === b) continue;
      const yEnd = cls === 'deck' ? DECK_Y : 0;
      edges.push({
        id: id++, a, b, ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z,
        width, name: props.name ?? 'Uttara road', oneway, avenue: width >= 11,
        cls, yA: yEnd, yB: yEnd,
      });
      if (!adjacency.has(a)) adjacency.set(a, []);
      if (!adjacency.has(b)) adjacency.set(b, []);
      if (!onewayRev) adjacency.get(a)!.push(b);
      if (!oneway) adjacency.get(b)!.push(a);
      if (onewayRev) adjacency.get(b)!.push(a);
    }
  }
  if (edges.length < 10) return null;
  // ---- ramp heights: interpolate 0..DECK_Y along each ramp component by
  // graph distance to its ground anchors vs its deck anchors ----
  const deckTouch = new Set<string>(), groundTouch = new Set<string>();
  for (const e of edges) {
    if (e.cls === 'deck') { deckTouch.add(e.a); deckTouch.add(e.b); }
    else if (e.cls === 'main' || e.cls === 'branch') { groundTouch.add(e.a); groundTouch.add(e.b); }
  }
  // Remove degenerate micro ramp edges: traced green pixels snapped across a
  // junction can leave 1-3 m segments directly joining a deck anchor (6 m) to
  // a ground anchor (0 m) — a near-vertical wall of road the car jerks over.
  // A real ramp needs run-up, so drop anchor-to-anchor ramp edges < 12 m
  // (from both the edge list and the routing adjacency).
  const edgeLenOf = (e: MapEdge) => Math.hypot(e.bx - e.ax, e.bz - e.az);
  for (let i = edges.length - 1; i >= 0; i--) {
    const e = edges[i];
    if (e.cls !== 'ramp' || edgeLenOf(e) >= 12) continue;
    const opposite = (deckTouch.has(e.a) && groundTouch.has(e.b)) || (groundTouch.has(e.a) && deckTouch.has(e.b));
    if (!opposite) continue;
    edges.splice(i, 1);
    for (const [u, v] of [[e.a, e.b], [e.b, e.a]] as const) {
      const arr = adjacency.get(u); if (!arr) continue;
      const ix = arr.indexOf(v); if (ix >= 0) arr.splice(ix, 1);
    }
  }
  const rampAdj = new Map<string, { to: string; len: number }[]>();
  for (const e of edges) {
    if (e.cls !== 'ramp') continue;
    const len = Math.hypot(e.bx - e.ax, e.bz - e.az);
    if (!rampAdj.has(e.a)) rampAdj.set(e.a, []);
    if (!rampAdj.has(e.b)) rampAdj.set(e.b, []);
    rampAdj.get(e.a)!.push({ to: e.b, len });
    rampAdj.get(e.b)!.push({ to: e.a, len });
  }
  const dijkstra = (sources: Set<string>) => {
    const dist = new Map<string, number>();
    const pq: [number, string][] = [];
    sources.forEach((s) => { dist.set(s, 0); pq.push([0, s]); });
    while (pq.length) {
      let bi = 0;
      for (let i = 1; i < pq.length; i++) if (pq[i][0] < pq[bi][0]) bi = i;
      const [d, u] = pq.splice(bi, 1)[0];
      if (d > (dist.get(u) ?? Infinity)) continue;
      for (const { to, len } of rampAdj.get(u) ?? []) {
        const nd = d + len;
        if (nd < (dist.get(to) ?? Infinity)) { dist.set(to, nd); pq.push([nd, to]); }
      }
    }
    return dist;
  };
  const deckSources = new Set<string>(), groundSources = new Set<string>();
  rampAdj.forEach((_v, n) => {
    if (deckTouch.has(n)) deckSources.add(n);
    if (groundTouch.has(n)) groundSources.add(n);
  });
  const distDeck = dijkstra(deckSources), distGround = dijkstra(groundSources);
  const rampY = (n: string) => {
    const dd = distDeck.get(n), dg = distGround.get(n);
    if (dd === 0) return DECK_Y;
    if (dg === 0) return 0;
    if (dd === undefined && dg === undefined) return DECK_Y / 2;
    if (dd === undefined) return 0;
    if (dg === undefined) return DECK_Y;
    return (DECK_Y * dg) / (dd + dg);
  };
  // Smooth the ramp profiles: neighbour-averaging (Laplace) iterations with
  // the anchors held fixed replace the raw distance-ratio heights with a
  // gentle, kink-free climb — no more zig-zag grades where ramp branches meet.
  const rampHeight = new Map<string, number>();
  rampAdj.forEach((_v, n) => rampHeight.set(n, rampY(n)));
  const rampFixed = new Set<string>();
  rampAdj.forEach((_v, n) => { if (distDeck.get(n) === 0 || distGround.get(n) === 0) rampFixed.add(n); });
  for (let iter = 0; iter < 80; iter++) {
    const next = new Map(rampHeight);
    rampAdj.forEach((ns, n) => {
      if (rampFixed.has(n) || !ns.length) return;
      let sw = 0, sv = 0;
      for (const { to, len } of ns) { const w = 1 / Math.max(0.5, len); sw += w; sv += w * (rampHeight.get(to) ?? 0); }
      next.set(n, sv / sw);
    });
    rampHeight.clear(); next.forEach((v, k) => rampHeight.set(k, v));
  }
  for (const e of edges) if (e.cls === 'ramp') { e.yA = rampHeight.get(e.a) ?? e.yA; e.yB = rampHeight.get(e.b) ?? e.yB; }
  // toll plazas at both ends of every ramp (deck boundary + ground boundary)
  const tolls: TollPoint[] = [];
  const seenToll = new Set<string>();
  rampAdj.forEach((_v, n) => {
    const isTop = distDeck.get(n) === 0, isBot = distGround.get(n) === 0;
    if (!isTop && !isBot) return;
    const node = (nodes as Map<string, any>).get(n);
    const key = `${Math.round(node.x / 25)},${Math.round(node.z / 25)},${isTop ? 't' : 'b'}`;
    if (seenToll.has(key)) return;
    seenToll.add(key);
    let ry = 0;
    for (const e of edges) {
      if (e.cls === 'ramp' && (e.a === n || e.b === n)) { ry = Math.atan2(e.bx - e.ax, e.bz - e.az); break; }
    }
    tolls.push({ x: node.x, z: node.z, y: isTop ? DECK_Y : 0, ry });
  });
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
    if (ns.length >= 3 && av >= 2 && groundTouch.has(nodeId)) { // no signals floating on the pure deck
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
    nodes: nodes as UttaraNetwork['nodes'], edges, adjacency, buildings: [], tolls,
    bounds: { minX: bounds.minX, maxX: bounds.maxX, minZ: bounds.minZ, maxZ: bounds.maxZ },
    source: 'Digitized from road_network.png, classified by road_network-2.png: red = main roads, black = branch roads, yellow = overbridge (deck), green = ramps (public/maps/uttara/roads.geojson)',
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
