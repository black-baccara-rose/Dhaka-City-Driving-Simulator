import type { UttaraNetwork, MapEdge, Building, EdgeCls, TollPoint } from './types';

export const DECK_Y = 6; // overbridge deck height in metres

/** NE airport site on the three long straight roads (local +X along the
 *  strips, +Z toward the city). Buildings are cleared out of this rect. */
export const AIRPORT_SITE = {
  x: 1545, z: -110,
  ry: Math.atan2(-0.8158, 0.5785),
  ux: 0.5785, uz: 0.8158,
};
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
    if (elev === 'deck') width = 15; else if (elev === 'ramp') width = 12; // wider overbridge (v1.20)
    const cls: EdgeCls = elev !== 'ground' ? elev : (width >= 11 ? 'main' : 'branch');
    const snapR = Number(props.snap) || 0;
    const oneway = props.oneway === 'yes' || props.oneway === 'true';
    const onewayRev = props.oneway === '-1';
    const at = (i: number) => {
      const p = pts[i];
      const ownId = keyOf(p.x, p.z);
      if (snapR > 0 && (i === 0 || i === pts.length - 1)) {
        const allow = cls === 'deck' ? deckTouchNodes : cls === 'ramp' ? anchorNodes : undefined;
        // already exactly on an anchor vertex (classifier-welded junction):
        // keep it — snapping away to the nearest OTHER anchor would sever
        // the exact join (e.g. a ramp tip welded to the deck overpass above
        // its ground junction, or vice versa).
        if (allow && allow.has(ownId)) return ownId;
        const s = snapTo(p.x, p.z, snapR, ownId, allow);
        if (s) return s;
      }
      return ownId;
    };
    for (let i = 0; i < pts.length - 1; i++) {
      let a = at(i), b = at(i + 1);
      if (a === b) {
        // Both ends snapped to the same anchor: happens for short INTERNAL
        // segments of a traced ramp/deck chain (their true junction points
        // are not anchors). Keep the exact pass-1 nodes instead of dropping
        // the segment — neighbouring segments share those exact vertices.
        const oa = keyOf(pts[i].x, pts[i].z), ob = keyOf(pts[i + 1].x, pts[i + 1].z);
        if (oa === ob) continue;
        a = oa; b = ob;
      }
      const yEnd = cls === 'deck' ? DECK_Y : 0;
      // edge geometry uses the NODE coordinates (not the raw feature points):
      // when an endpoint snapped to a nearby junction node, the segment now
      // stretches all the way to that node instead of leaving a visible gap
      // in the road ribbon at the junction mouth.
      const nodeA = (nodes as Map<string, any>).get(a);
      const nodeB = (nodes as Map<string, any>).get(b);
      edges.push({
        id: id++, a, b, ax: nodeA.x, az: nodeA.z, bx: nodeB.x, bz: nodeB.z,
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
  const oppositeAnchors = (e: MapEdge) =>
    (deckTouch.has(e.a) && groundTouch.has(e.b)) || (groundTouch.has(e.a) && deckTouch.has(e.b));
  const removeRampEdgeAt = (i: number) => {
    const e = edges[i];
    edges.splice(i, 1);
    for (const [u, v] of [[e.a, e.b], [e.b, e.a]] as const) {
      const arr = adjacency.get(u); if (!arr) continue;
      const ix = arr.indexOf(v); if (ix >= 0) arr.splice(ix, 1);
    }
  };
  for (let i = edges.length - 1; i >= 0; i--) {
    const e = edges[i];
    if (e.cls !== 'ramp' || edgeLenOf(e) >= 12 || !oppositeAnchors(e)) continue;
    removeRampEdgeAt(i);
  }
  // Longer anchor-to-anchor shortcuts (< 40 m: a 6 m climb at sensible grade
  // needs more run than that) are dropped too — but only when the ramp graph
  // stays connected without them. A shortcut that is the ONLY join between
  // the deck and its ramp (short green connectors where the paint changes
  // colour right at the junction) is kept despite its steeper grade.
  {
    const adj2 = new Map<string, string[]>();
    const add2 = (u: string, v: string) => {
      if (!adj2.has(u)) adj2.set(u, []);
      adj2.get(u)!.push(v);
    };
    for (const e of edges) {
      if (e.cls !== 'ramp' || (edgeLenOf(e) < 40 && oppositeAnchors(e))) continue;
      add2(e.a, e.b); add2(e.b, e.a);
    }
    const compId = new Map<string, number>();
    let cid = 0;
    adj2.forEach((_v, n) => {
      if (compId.has(n)) return;
      const stack = [n];
      compId.set(n, cid);
      while (stack.length) {
        const u = stack.pop()!;
        for (const w of adj2.get(u) ?? []) {
          if (!compId.has(w)) { compId.set(w, cid); stack.push(w); }
        }
      }
      cid++;
    });
    for (let i = edges.length - 1; i >= 0; i--) {
      const e = edges[i];
      if (e.cls !== 'ramp' || edgeLenOf(e) >= 40 || !oppositeAnchors(e)) continue;
      if (compId.get(e.a) !== undefined && compId.get(e.a) === compId.get(e.b)) removeRampEdgeAt(i);
    }
  }
  // Prune micro deck splinters: junction paint blobs traced as a few metres
  // of disconnected deck (floating slabs). Components of <= 2 nodes and
  // < 10 m total length are dropped from edges + adjacency.
  {
    const dAdj = new Map<string, string[]>();
    for (const e of edges) if (e.cls === 'deck') {
      if (!dAdj.has(e.a)) dAdj.set(e.a, []);
      if (!dAdj.has(e.b)) dAdj.set(e.b, []);
      dAdj.get(e.a)!.push(e.b); dAdj.get(e.b)!.push(e.a);
    }
    const seenD = new Set<string>();
    const drop = new Set<MapEdge>();
    dAdj.forEach((_v, n0) => {
      if (seenD.has(n0)) return;
      const stack = [n0]; seenD.add(n0);
      const members: string[] = []; let totalLen = 0;
      while (stack.length) {
        const u = stack.pop()!; members.push(u);
        for (const w of dAdj.get(u) ?? []) if (!seenD.has(w)) { seenD.add(w); stack.push(w); }
      }
      if (members.length > 2) return;
      const ms = new Set(members);
      const mine: MapEdge[] = [];
      for (const e of edges) if (e.cls === 'deck' && ms.has(e.a) && ms.has(e.b)) { totalLen += Math.hypot(e.bx - e.ax, e.bz - e.az); mine.push(e); }
      if (totalLen >= 10) return; // a real (if short) deck piece — keep it
      for (const e of mine) drop.add(e);
    });
    // Anchorless micro ramp slivers: <=2-node ramp components that never
    // touch the ground network (single-edge stubs at deck level).
    {
      const rAdj = new Map<string, string[]>();
      for (const e of edges) if (e.cls === 'ramp') {
        if (!rAdj.has(e.a)) rAdj.set(e.a, []);
        if (!rAdj.has(e.b)) rAdj.set(e.b, []);
        rAdj.get(e.a)!.push(e.b); rAdj.get(e.b)!.push(e.a);
      }
      const seenR = new Set<string>();
      rAdj.forEach((_v, n0) => {
        if (seenR.has(n0)) return;
        const stack = [n0]; seenR.add(n0);
        const members: string[] = []; let totalLen = 0;
        while (stack.length) {
          const u = stack.pop()!; members.push(u);
          for (const w of rAdj.get(u) ?? []) if (!seenR.has(w)) { seenR.add(w); stack.push(w); }
        }
        if (members.length > 2) return;
        if (members.some((m) => groundTouch.has(m))) return;
        const ms = new Set(members);
        const mine: MapEdge[] = [];
        for (const e of edges) if (e.cls === 'ramp' && ms.has(e.a) && ms.has(e.b)) { totalLen += Math.hypot(e.bx - e.ax, e.bz - e.az); mine.push(e); }
        if (totalLen >= 20) return;
        for (const e of mine) drop.add(e);
      });
    }
    if (drop.size) {
      for (let i = edges.length - 1; i >= 0; i--) if (drop.has(edges[i])) edges.splice(i, 1);
      drop.forEach((e) => {
        for (const [u, v] of [[e.a, e.b], [e.b, e.a]] as const) {
          const arr = adjacency.get(u); if (!arr) continue;
          const ix = arr.indexOf(v); if (ix >= 0) arr.splice(ix, 1);
        }
      });
    }
  }
  // Stitch dangling deck tips across paint gaps: where the yellow line is
  // overdrawn by other colours the skeleton trace breaks, leaving a visible
  // gap in the deck ribbon (and a graph component traffic cannot reach).
  // Connect nearest degree-1 tips of separate deck components (<= 130 m)
  // with a straight deck edge between the canonical junction nodes.
  {
    const deckAdj = new Map<string, string[]>();
    const dAdd = (u: string, v: string) => {
      if (!deckAdj.has(u)) deckAdj.set(u, []);
      deckAdj.get(u)!.push(v);
    };
    for (const e of edges) if (e.cls === 'deck') { dAdd(e.a, e.b); dAdd(e.b, e.a); }
    const compOf = new Map<string, number>();
    let nc = 0;
    deckAdj.forEach((_v, n) => {
      if (compOf.has(n)) return;
      const stack = [n];
      compOf.set(n, nc);
      while (stack.length) {
        const u = stack.pop()!;
        for (const w of deckAdj.get(u) ?? []) {
          if (!compOf.has(w)) { compOf.set(w, nc); stack.push(w); }
        }
      }
      nc++;
    });
    if (nc > 1) {
      const tips: { id: string; c: number }[] = [];
      deckAdj.forEach((ns, n) => {
        if (ns.length === 1) tips.push({ id: n, c: compOf.get(n)! });
      });
      const usedTips = new Set<string>();
      const joins: [string, string][] = [];
      for (const t of tips) {
        if (usedTips.has(t.id)) continue;
        const nt = (nodes as Map<string, any>).get(t.id);
        let bestId: string | null = null, bestD = 130;
        for (const o of tips) {
          if (o.c === t.c || usedTips.has(o.id)) continue;
          const no = (nodes as Map<string, any>).get(o.id);
          const d = Math.hypot(nt.x - no.x, nt.z - no.z);
          if (d < bestD) { bestD = d; bestId = o.id; }
        }
        if (bestId) { joins.push([t.id, bestId]); usedTips.add(t.id); usedTips.add(bestId); }
      }
      for (const [u, v] of joins) {
        const nu = (nodes as Map<string, any>).get(u), nv = (nodes as Map<string, any>).get(v);
        edges.push({
          id: edges.length, a: u, b: v, ax: nu.x, az: nu.z, bx: nv.x, bz: nv.z,
          width: 15, name: 'Overbridge', oneway: false, avenue: true,
          cls: 'deck', yA: DECK_Y, yB: DECK_Y,
        });
        if (!adjacency.has(u)) adjacency.set(u, []);
        if (!adjacency.has(v)) adjacency.set(v, []);
        adjacency.get(u)!.push(v);
        adjacency.get(v)!.push(u);
      }
    }
  }
  // Stitch disconnected GROUND fragments into the main network: where the
  // elevated paint overdraws a surface road (underpasses), or paint gaps
  // break a centre-line, whole pieces of the road graph can be severed.
  // Each round finds, for every degree-1 end of every non-largest ground
  // component, the nearest node of a different component (<= 230 m, spatial
  // grid), then applies a batch of non-conflicting joins. Repeats until no
  // component can reach another within range.
  {
    const isGround = (c: EdgeCls) => c === 'main' || c === 'branch';
    for (let round = 0; round < 40; round++) {
      const gAdj = new Map<string, string[]>();
      const gEdgeOf = new Map<string, MapEdge>();
      for (const e of edges) {
        if (!isGround(e.cls)) continue;
        if (!gAdj.has(e.a)) gAdj.set(e.a, []);
        if (!gAdj.has(e.b)) gAdj.set(e.b, []);
        gAdj.get(e.a)!.push(e.b); gAdj.get(e.b)!.push(e.a);
        if (!gEdgeOf.has(e.a)) gEdgeOf.set(e.a, e);
        if (!gEdgeOf.has(e.b)) gEdgeOf.set(e.b, e);
      }
      const compOf = new Map<string, number>();
      const compNodes = new Map<number, string[]>();
      let nc = 0;
      gAdj.forEach((_v, n) => {
        if (compOf.has(n)) return;
        const stack = [n]; compOf.set(n, nc);
        const members: string[] = [];
        while (stack.length) {
          const u = stack.pop()!; members.push(u);
          for (const w of gAdj.get(u) ?? []) if (!compOf.has(w)) { compOf.set(w, nc); stack.push(w); }
        }
        compNodes.set(nc, members);
        nc++;
      });
      if (nc <= 1) break;
      let largestC = -1, largestN = 0;
      compNodes.forEach((ns, c) => { if (ns.length > largestN) { largestN = ns.length; largestC = c; } });
      // spatial grid over all ground nodes for fast nearest-other-comp search
      const CELL = 128;
      const grid = new Map<string, string[]>();
      const nodeXY = new Map<string, [number, number]>();
      gAdj.forEach((_v, n) => {
        const nd = (nodes as Map<string, any>).get(n);
        nodeXY.set(n, [nd.x, nd.z]);
        const k = `${Math.floor(nd.x / CELL)},${Math.floor(nd.z / CELL)}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k)!.push(n);
      });
      const srcEnds: string[] = [];
      compNodes.forEach((ns, c) => {
        if (c === largestC) return;
        const deg1 = ns.filter((n) => (gAdj.get(n) ?? []).length === 1);
        for (const n of deg1.length ? deg1 : ns) srcEnds.push(n);
      });
      // nearest node of a different component for each source end
      const cand: { d: number; u: string; v: string }[] = [];
      for (const u of srcEnds) {
        const [ux, uz] = nodeXY.get(u)!;
        const cu = compOf.get(u);
        const gx = Math.floor(ux / CELL), gz = Math.floor(uz / CELL);
        let bestD = 300, bestV: string | null = null;
        for (let i = gx - 2; i <= gx + 2; i++) for (let j = gz - 2; j <= gz + 2; j++) {
          for (const v of grid.get(`${i},${j}`) ?? []) {
            if (compOf.get(v) === cu) continue;
            const [vx, vz] = nodeXY.get(v)!;
            const d = Math.hypot(ux - vx, uz - vz);
            if (d < bestD) { bestD = d; bestV = v; }
          }
        }
        if (bestV) cand.push({ d: bestD, u, v: bestV });
      }
      if (!cand.length) break;
      cand.sort((a, b) => a.d - b.d);
      // apply batch: skip joins whose endpoints are used or whose components
      // were already merged this round
      const parent = new Map<number, number>();
      const findP = (a: number): number => {
        let r = a;
        while (parent.get(r) !== undefined && parent.get(r) !== r) r = parent.get(r)!;
        let c = a;
        while (parent.get(c) !== undefined && parent.get(c) !== r) { const nx = parent.get(c)!; parent.set(c, r); c = nx; }
        return r;
      };
      const usedEnd = new Set<string>();
      let joins = 0;
      for (const { u, v } of cand) {
        if (usedEnd.has(u) || usedEnd.has(v)) continue;
        const cu = findP(compOf.get(u)!), cv = findP(compOf.get(v)!);
        if (cu === cv) continue;
        parent.set(cu, cv);
        usedEnd.add(u); usedEnd.add(v);
        const tmpl = gEdgeOf.get(u) ?? gEdgeOf.get(v);
        const [ux2, uz2] = nodeXY.get(u)!, [vx2, vz2] = nodeXY.get(v)!;
        edges.push({
          id: edges.length, a: u, b: v, ax: ux2, az: uz2, bx: vx2, bz: vz2,
          width: tmpl?.width ?? 10, name: tmpl?.name ?? 'Uttara road', oneway: false,
          avenue: (tmpl?.width ?? 10) >= 11, cls: tmpl?.cls ?? 'branch', yA: 0, yB: 0,
        });
        if (!adjacency.has(u)) adjacency.set(u, []);
        if (!adjacency.has(v)) adjacency.set(v, []);
        adjacency.get(u)!.push(v); adjacency.get(v)!.push(u);
        joins++;
      }
      if (!joins) break;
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
  // toll plaza in the MIDDLE of each ramp's green line: one toll per ramp
  // component, at the node equidistant (along the ramp graph) from its
  // ground anchor and its deck anchor — i.e. half-way up the climb (y ≈ 3 m).
  const tolls: TollPoint[] = [];
  const tollSeen = new Set<string>();
  rampAdj.forEach((_v, n) => {
    if (tollSeen.has(n)) return;
    const comp: string[] = [];
    const stack = [n];
    tollSeen.add(n);
    while (stack.length) {
      const u = stack.pop()!;
      comp.push(u);
      for (const { to } of rampAdj.get(u) ?? []) {
        if (!tollSeen.has(to)) { tollSeen.add(to); stack.push(to); }
      }
    }
    // toll node: arc-length midpoint of the MAIN climb path (shortest ramp
    // route from a ground anchor to a deck anchor) — the gate must sit on
    // the line drivers actually take, middle of the green paint.
    const gSrc = comp.filter((cn) => distGround.get(cn) === 0);
    const dDst = new Set(comp.filter((cn) => distDeck.get(cn) === 0));
    if (!gSrc.length || !dDst.size) return;
    const distM = new Map<string, number>(), prevM = new Map<string, string>();
    const pqM: [number, string][] = [];
    for (const s0 of gSrc) { distM.set(s0, 0); pqM.push([0, s0]); }
    let endNode: string | null = null;
    while (pqM.length) {
      let bi = 0;
      for (let i = 1; i < pqM.length; i++) if (pqM[i][0] < pqM[bi][0]) bi = i;
      const [d, u] = pqM.splice(bi, 1)[0];
      if (d > (distM.get(u) ?? Infinity)) continue;
      if (dDst.has(u) && d > 0) { endNode = u; break; }
      for (const { to, len } of rampAdj.get(u) ?? []) {
        const nd = d + len;
        if (nd < (distM.get(to) ?? Infinity)) { distM.set(to, nd); prevM.set(to, u); pqM.push([nd, to]); }
      }
    }
    if (!endNode) return; // ramp fragment without a full climb: no toll
    const pathNodes: string[] = [];
    let curN: string | undefined = endNode;
    while (curN) { pathNodes.push(curN); curN = prevM.get(curN); }
    pathNodes.reverse();
    let totalPath = 0;
    const segLens: number[] = [];
    for (let i = 0; i < pathNodes.length - 1; i++) {
      let L = 0;
      for (const { to, len } of rampAdj.get(pathNodes[i]) ?? []) if (to === pathNodes[i + 1]) L = len;
      segLens.push(L);
      totalPath += L;
    }
    // toll point: arc-length midpoint ON the path, interpolated along the
    // containing segment (position + height), so even a short direct
    // anchor-to-anchor connector gets its gate mid-segment at ~3 m elevation
    // instead of landing on an endpoint node.
    let tollX = 0, tollZ = 0, tollY = DECK_Y / 2, tollRy = 0;
    {
      let acc2 = 0, placedT = false;
      for (let i = 0; i < segLens.length; i++) {
        const L = segLens[i];
        if (!placedT && acc2 + L >= totalPath / 2) {
          const t = L > 0 ? (totalPath / 2 - acc2) / L : 0;
          const na = (nodes as Map<string, any>).get(pathNodes[i]);
          const nb = (nodes as Map<string, any>).get(pathNodes[i + 1]);
          tollX = na.x + (nb.x - na.x) * t;
          tollZ = na.z + (nb.z - na.z) * t;
          const ha = rampHeight.get(pathNodes[i]) ?? 0;
          const hb = rampHeight.get(pathNodes[i + 1]) ?? DECK_Y;
          tollY = ha + (hb - ha) * t;
          tollRy = Math.atan2(nb.x - na.x, nb.z - na.z);
          placedT = true;
          break;
        }
        acc2 += L;
      }
      if (!placedT && pathNodes.length) {
        const nn = (nodes as Map<string, any>).get(pathNodes[pathNodes.length - 1]);
        tollX = nn.x; tollZ = nn.z;
        tollY = rampHeight.get(pathNodes[pathNodes.length - 1]) ?? DECK_Y / 2;
      }
    }
    tolls.push({ x: tollX, z: tollZ, y: tollY, ry: tollRy });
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

/**
 * Buildings were generated against the old digitized network; after the
 * paint rebuild many plots overlap the new roads. Push every footprint to
 * >=2 m clear of ground-road ribbons (buildings/shops/gardens sit behind
 * the sidewalk line), drop plots that still cannot fit, and drop any plot
 * intersecting the overbridge deck/ramp ribbons (nothing stands on the bridge).
 * Clearance is measured on sampled footprint-perimeter points so corners
 * count, not just the centre projection.
 */
function enforceBuildingClearance(net: UttaraNetwork) {
  const ground = net.edges.filter((e) => e.cls === 'main' || e.cls === 'branch');
  const elev = net.edges.filter((e) => e.cls === 'deck' || e.cls === 'ramp');
  if (!net.buildings.length || !ground.length) return;
  // airport plot (NE strips): keep the whole terminal/apron rect clear
  net.buildings = net.buildings.filter((bd) => {
    const lx = (bd.x - AIRPORT_SITE.x) * AIRPORT_SITE.ux + (bd.z - AIRPORT_SITE.z) * AIRPORT_SITE.uz;
    const lz = (bd.x - AIRPORT_SITE.x) * -AIRPORT_SITE.uz + (bd.z - AIRPORT_SITE.z) * AIRPORT_SITE.ux;
    return !(Math.abs(lx) < 215 && Math.abs(lz) < 175);
  });
  const TARGET = 2.15; // aim a touch past 2 m: samples sit between perimeter points
  const CELL = 120;
  const grid = new Map<string, number[]>();
  ground.forEach((e, i) => {
    const k = `${Math.floor((e.ax + e.bx) / 2 / CELL)},${Math.floor((e.az + e.bz) / 2 / CELL)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(i);
  });
  const nearGround = (x: number, z: number): MapEdge[] => {
    const out: MapEdge[] = [];
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    for (let ix = gx - 1; ix <= gx + 1; ix++) for (let iz = gz - 1; iz <= gz + 1; iz++) {
      for (const i of grid.get(`${ix},${iz}`) ?? []) out.push(ground[i]);
    }
    return out;
  };
  // footprint perimeter sample offsets in world axes (corners + quarter points)
  const perimOf = (bd: Building): [number, number][] => {
    const ry = bd.ry ?? 0;
    const ux = Math.cos(ry), uz = -Math.sin(ry), vx = Math.sin(ry), vz = Math.cos(ry);
    const hw = bd.w / 2, hd = bd.d / 2;
    const pts: [number, number][] = [];
    for (const s of [-1, -0.5, 0, 0.5, 1]) {
      pts.push([ux * hw * s + vx * hd, uz * hw * s + vz * hd]);
      pts.push([ux * hw * s - vx * hd, uz * hw * s - vz * hd]);
      pts.push([ux * hd * s + vx * hw, uz * hd * s + vz * hw]);
      pts.push([ux * hd * s - vx * hw, uz * hd * s - vz * hw]);
    }
    return pts;
  };
  type ClearHit = { c: number; nx: number; nz: number; e: MapEdge };
  const clearanceEdge = (offs: [number, number][], x: number, z: number, e: MapEdge): ClearHit => {
    const dx = e.bx - e.ax, dz = e.bz - e.az, l2 = dx * dx + dz * dz || 1e-6;
    let bestC = Infinity, bnx = 0, bnz = 0;
    for (const [ox, oz] of offs) {
      const px = x + ox, pz = z + oz;
      let t = ((px - e.ax) * dx + (pz - e.az) * dz) / l2;
      t = Math.max(0, Math.min(1, t));
      const qx = e.ax + dx * t, qz = e.az + dz * t;
      const ddx = px - qx, ddz = pz - qz;
      const dist = Math.hypot(ddx, ddz);
      const c = dist - e.width / 2;
      if (c < bestC) {
        bestC = c;
        if (dist > 1e-4) { bnx = ddx / dist; bnz = ddz / dist; } else { bnx = -dz; bnz = dx; const il = Math.hypot(bnx, bnz) || 1; bnx /= il; bnz /= il; }
      }
    }
    return { c: bestC, nx: bnx, nz: bnz, e };
  };
  const evalAt = (bd: Building, offs: [number, number][], x: number, z: number) => {
    const hits = nearGround(x, z).map((e) => clearanceEdge(offs, x, z, e)).sort((a, b) => a.c - b.c);
    return { c: hits.length ? hits[0].c : Infinity, hits };
  };
  // greedy fit: each step tries push-outs from the nearest roads plus slides
  // along the worst road, keeps the candidate with the best true clearance
  for (const bd of net.buildings) {
    const offs = perimOf(bd);
    let cur = evalAt(bd, offs, bd.x, bd.z);
    for (let step = 0; step < 8 && cur.c < TARGET; step++) {
      const cands: [number, number][] = [];
      for (const r of cur.hits.slice(0, 3)) {
        const need = Math.max(0, TARGET - r.c);
        const ex = r.e.bx - r.e.ax, ez = r.e.bz - r.e.az, el = Math.hypot(ex, ez) || 1;
        const tx = ex / el, tz = ez / el;
        const bx = bd.x + r.nx * (need + 0.4), bz = bd.z + r.nz * (need + 0.4);
        cands.push([bx, bz]);
        for (const s of [18, 36]) { cands.push([bx + tx * s, bz + tz * s]); cands.push([bx - tx * s, bz - tz * s]); }
      }
      let bestX = bd.x, bestZ = bd.z, bestC = cur.c;
      for (const [cx, cz] of cands) {
        const ev = evalAt(bd, offs, cx, cz);
        if (ev.c > bestC) { bestC = ev.c; bestX = cx; bestZ = cz; }
      }
      if (bestC <= cur.c + 1e-6) break;
      bd.x = bestX; bd.z = bestZ;
      cur = evalAt(bd, offs, bd.x, bd.z);
    }
  }
  net.buildings = net.buildings.filter((bd) => {
    const offs = perimOf(bd);
    if (evalAt(bd, offs, bd.x, bd.z).c < 2) return false; // no legal plot nearby
    for (const e of elev) {
      if (bd.x < Math.min(e.ax, e.bx) - 70 || bd.x > Math.max(e.ax, e.bx) + 70) continue;
      if (bd.z < Math.min(e.az, e.bz) - 70 || bd.z > Math.max(e.az, e.bz) + 70) continue;
      if (clearanceEdge(offs, bd.x, bd.z, e).c < 0.3) return false; // footprint pierces the deck/ramp
    }
    return true;
  });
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
  enforceBuildingClearance(net); // >=2 m behind road ribbons; nothing on the overbridge
  return net;
}
