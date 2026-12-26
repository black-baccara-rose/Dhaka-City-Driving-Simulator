#!/usr/bin/env python3
"""
Reclassify the digitized Uttara road network from road_network-2.png.

The new map uses colours:
  red    -> main roads (wider than branch roads)
  black  -> branch roads
  yellow -> overbridge (elevated deck, ~6 m)
  green  -> overbridge ramps (connect deck to the ground network)

Pipeline:
  1. Keep the existing vector geometry of roads.geojson (already aligned
     pixel-perfect with the new image: same 1860x1829 canvas).
  2. Sample every existing segment against the new image and tag it
     main (red) or branch (black) by majority vote.
  3. Skeleton-trace the yellow mask -> overbridge deck features, and the
     green mask -> ramp features (new geometry, not present as centre-lines
     in the old tracing). Densify them so the loader's node snapping can
     join ramp tops to nearby deck vertices.
  4. Rewrite roads.geojson with highway/elev/snap properties per feature:
       highway: primary (main/deck) | secondary (ramp) | residential (branch)
       elev:    deck | ramp | '' (ground)
       snap:    metres for loader endpoint node-snapping (deck 16, ramp 85, ground 0)

Run from repo root:  python3 scripts/classify-road-network.py
Requires: pillow, numpy
"""
import json
import math
import collections

import numpy as np
from PIL import Image

GEOJSON = "public/maps/uttara/roads.geojson"
IMG_PATH = "public/maps/uttara/road_network-2.png"
SCALE = 2.4  # metres per pixel (same as digitize-road-network.py)
R = 6371000.0
OLAT, OLON = 23.8825, 90.3980

img = np.array(Image.open(IMG_PATH).convert("RGB")).astype(int)
H, W = img.shape[:2]
CX, CY = (W - 1) / 2.0, (H - 1) / 2.0
print(f"image {W}x{H}")


def to_local(lon, lat):
    return (math.radians(lon - OLON) * R * math.cos(math.radians(OLAT)),
            math.radians(lat - OLAT) * R)


def to_lonlat(x, z):
    lon = OLON + (x / (R * math.cos(math.radians(OLAT)))) * (180 / math.pi)
    lat = OLAT + (z / R) * (180 / math.pi)
    return [lon, lat]


def classify_px(r, g, b):
    if r > 205 and g > 205 and b > 205:
        return "white"
    if r > 165 and g > 135 and b < 150 and r - b > 60:
        return "yellow"
    if g > r + 12 and g > b + 12 and g > 85:
        return "green"
    if r > g + 35 and r > b + 35 and r > 115:
        return "red"
    if max(r, g, b) < 160:
        return "black"
    return "other"


def px_at(x, z):
    return int(round(x / SCALE + CX)), int(round(z / SCALE + CY))


# ---------------------------------------------------------------------------
# 1) reclassify existing features: segment runs of main/branch by sampling
# ---------------------------------------------------------------------------
gj = json.load(open(GEOJSON))
old_features = gj["features"]
existing_vertices = []  # world coords, for ramp-endpoint proximity report

out = []
stats = collections.Counter()


def segment_vote(p1, p2):
    """Majority main/branch vote along one segment (yellow counts as main).

    Samples across a +-14 m perpendicular band, not just on the centre-line:
    repainted roads in the new paint can sit a few pixels off the old
    centre-line, and a single-line sample would miss their colour entirely."""
    x1, z1 = p1
    x2, z2 = p2
    L = math.hypot(x2 - x1, z2 - z1)
    n = max(1, int(L // 6))
    ux = (x2 - x1) / L if L > 0 else 1.0
    uz = (z2 - z1) / L if L > 0 else 0.0
    rx, rz = -uz, ux
    main = branch = 0
    for i in range(n):
        t = (i + 0.5) / n
        cxp, czp = x1 + (x2 - x1) * t, z1 + (z2 - z1) * t
        for off in (-14.0, -7.0, 0.0, 7.0, 14.0):
            px, py = px_at(cxp + rx * off, czp + rz * off)
            if 0 <= px < W and 0 <= py < H:
                c = classify_px(*img[py, px])
                if c in ("red", "yellow"):
                    main += 1
                elif c in ("black", "green"):
                    branch += 1
    return "main" if main > 0 and main * 2 >= main + branch else "branch"


for f in old_features:
    if (f["properties"] or {}).get("elev"):
        continue  # previously traced deck/ramp features: regenerated below (idempotent re-runs)
    coords = f["geometry"]["coordinates"]
    if len(coords) < 2:
        continue
    pts = [to_local(lon, lat) for lon, lat in coords]
    existing_vertices.extend(pts)
    classes = [segment_vote(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    # runs of equal class over segment indices
    runs = []
    start = 0
    for i in range(1, len(classes) + 1):
        if i == len(classes) or classes[i] != classes[start]:
            runs.append([classes[start], start, i])  # seg range [start, i)
            start = i
    # smooth tiny runs sandwiched between equal classes (colour flicker)
    changed = True
    while changed and len(runs) > 2:
        changed = False
        for k in range(1, len(runs) - 1):
            seg_len = sum(math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1])
                          for j in range(runs[k][1], runs[k][2]))
            if seg_len < 15 and runs[k - 1][0] == runs[k + 1][0]:
                runs[k - 1][2] = runs[k + 1][2]
                del runs[k:k + 2]
                changed = True
                break
    props0 = f["properties"] or {}
    for cls, s, e in runs:
        if e - s < 1:
            continue
        run_coords = coords[s:e + 1]
        if len(run_coords) < 2:
            continue
        stats[cls] += 1
        out.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": run_coords},
            "properties": {
                "highway": "primary" if cls == "main" else "residential",
                "elev": "",
                "snap": 0,
                "name": props0.get("name") or "Uttara road",
                "oneway": props0.get("oneway") or "",
                "source": "reclassified from road_network-2.png",
            },
        })
print("existing reclassified:", dict(stats))


# ---------------------------------------------------------------------------
# 2) skeleton-trace yellow (deck) and green (ramp) masks
# ---------------------------------------------------------------------------
def neighbours(P):
    Pp = np.pad(P, 1)
    return [Pp[:-2, 1:-1], Pp[:-2, 2:], Pp[1:-1, 2:], Pp[2:, 2:],
            Pp[2:, 1:-1], Pp[2:, :-2], Pp[1:-1, :-2], Pp[:-2, :-2]]


def thin(P):
    """Zhang-Suen thinning (same as digitize-road-network.py)."""
    P = P.copy()
    for _ in range(200):
        changed = 0
        for step in (1, 2):
            n = neighbours(P)
            B = sum(x.astype(np.int32) for x in n)
            A = np.zeros(P.shape, dtype=np.int32)
            for i in range(8):
                A += ((n[i] == 0) & (n[(i + 1) % 8] == 1)).astype(np.int32)
            if step == 1:
                cond = (n[0] & n[2] & n[4]) == 0
                cond2 = (n[0] & n[2] & n[6]) == 0
            else:
                cond = (n[0] & n[4] & n[6]) == 0
                cond2 = (n[0] & n[4] & n[2]) == 0
            remove = P & (B >= 2) & (B <= 6) & (A == 1) & cond & cond2
            changed += int(remove.sum())
            P[remove] = False
        if changed == 0:
            break
    return P


def trace_segments(skel):
    """Walk skeleton chains between special pixels (deg != 2); leftovers are loops."""
    pts = set(map(tuple, np.argwhere(skel)))  # (y, x)

    def neigh(p):
        y, x = p
        return [(y + dy, x + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1)
                if (dy or dx) and (y + dy, x + dx) in pts]

    def ekey(a, b):
        return (a, b) if a <= b else (b, a)

    special = {p for p in pts if len(neigh(p)) != 2}
    visited = set()
    segs = []

    def walk(chain):
        while chain[-1] not in special or len(chain) == 1:
            cur = chain[-1]
            prev = chain[-2] if len(chain) > 1 else None
            ns = [q for q in neigh(cur) if q != prev and ekey(cur, q) not in visited]
            if not ns:
                break
            q = ns[0]
            visited.add(ekey(cur, q))
            chain.append(q)
            if len(chain) > 30000:
                break
        return chain

    for s in list(special):
        for nb in neigh(s):
            if ekey(s, nb) in visited:
                continue
            visited.add(ekey(s, nb))
            segs.append(walk([s, nb]))
    for p in list(pts):
        for nb in neigh(p):
            if ekey(p, nb) in visited:
                continue
            visited.add(ekey(p, nb))
            chain = walk([p, nb])
            if len(chain) > 2 and chain[-1] == p:
                segs.append(chain)
            elif len(chain) > 2:
                segs.append(chain)
    return segs


def dp_simplify(points, eps):
    """Douglas-Peucker on pixel points [(x, y), ...]."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        ax, ay = points[a]
        bx, by = points[b]
        dx, dy = bx - ax, by - ay
        den = math.hypot(dx, dy) or 1
        dmax, imax = -1, -1
        for i in range(a + 1, b):
            px, py = points[i]
            d = abs((py - ay) * dx - (px - ax) * dy) / den
            if d > dmax:
                dmax, imax = d, i
        if dmax > eps:
            keep[imax] = True
            stack.append((a, imax))
            stack.append((imax, b))
    return [p for p, k in zip(points, keep) if k]


def densify(pts_world, max_step):
    outp = [pts_world[0]]
    for (x1, z1), (x2, z2) in zip(pts_world, pts_world[1:]):
        L = math.hypot(x2 - x1, z2 - z1)
        n = max(1, int(math.ceil(L / max_step)))
        for i in range(1, n + 1):
            t = i / n
            outp.append((x1 + (x2 - x1) * t, z1 + (z2 - z1) * t))
    return outp


def prune_spurs(skel, iterations=9):
    """Repeatedly shave degree-1 endpoint pixels: removes short spur branches
    inside thick junction blobs (and shortens true termini by a few px,
    which the loader's endpoint snapping absorbs)."""
    P = skel.copy()
    for _ in range(iterations):
        deg = sum(x.astype(np.int32) for x in neighbours(P))
        ends = P & (deg == 1)
        if not ends.any():
            break
        P[ends] = False
    return P


def traced_features(mask, elev, highway, snap, name, max_step, min_len=1.2):
    skel = prune_spurs(thin(mask))
    raw = trace_segments(skel)
    feats = []
    total_len = 0.0
    seen = set()
    for chain in raw:
        pxpts = [(float(x), float(y)) for (y, x) in chain]
        simple = dp_simplify(pxpts, 1.6)
        if len(simple) < 2:
            continue
        world = [((x - CX) * SCALE, (y - CY) * SCALE) for x, y in simple]
        L = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(world, world[1:]))
        if L < min_len:
            continue
        # Degenerate closed loops inside junction blobs (skeleton going
        # out-and-back around a paint blob, start == end): they fake graph
        # connections (their far point looks like a through-node) and block
        # endpoint welding. The deck route has no real closed loops, and
        # junction connectivity survives via the branch node itself.
        if math.hypot(world[-1][0] - world[0][0], world[-1][1] - world[0][1]) < 1.5:
            continue
        key = (tuple(round(v) for v in world[0]), tuple(round(v) for v in world[-1]), round(L))
        rkey = (key[1], key[0], key[2])
        if key in seen or rkey in seen:
            continue
        seen.add(key)
        total_len += L
        dense = densify(world, max_step)
        feats.append({
            "type": "Feature",
            "geometry": {"type": "LineString",
                         "coordinates": [to_lonlat(x, z) for x, z in dense]},
            "properties": {
                "highway": highway, "elev": elev, "snap": snap,
                "name": name, "oneway": "",
                "source": "traced from road_network-2.png",
            },
        })
    print(f"{elev}: {len(feats)} segments, {total_len/1000:.2f} km traced")
    return feats


r_ch, g_ch, b_ch = img[:, :, 0], img[:, :, 1], img[:, :, 2]
yellow_mask = (r_ch > 200) & (g_ch > 170) & (b_ch < 140)
green_mask = (g_ch > 110) & (g_ch > r_ch + 35) & (g_ch > b_ch + 35)
print(f"yellow px {int(yellow_mask.sum())}, green px {int(green_mask.sum())}")


# ---------------------------------------------------------------------------
# 1b) trace ground roads that exist in the new paint but have no digitized
#     centre-line (e.g. the NE triple highway lines): skeleton-trace the
#     red/black masks and keep chains lying far (median > 28 m) from every
#     existing centre-line. Repainted-offset roads stay excluded -- the
#     perpendicular voting above already classifies those correctly.
# ---------------------------------------------------------------------------
def _existing_segs():
    segs = []
    for f in old_features:
        if (f["properties"] or {}).get("elev"):
            continue
        pts = [to_local(lon, lat) for lon, lat in f["geometry"]["coordinates"]]
        for a, b in zip(pts, pts[1:]):
            segs.append((a, b))
    return segs


def _median_clearance(pts_world, segs):
    samples = [pts_world[0]]
    acc = 0.0
    prev = pts_world[0]
    for p in pts_world[1:]:
        acc += math.hypot(p[0] - prev[0], p[1] - prev[1])
        if acc >= 12:
            samples.append(p)
            acc = 0.0
        prev = p
    if pts_world[-1] != samples[-1]:
        samples.append(pts_world[-1])
    A = np.array([s[0] for s in segs])
    B = np.array([s[1] for s in segs])
    AB = B - A
    den = (AB * AB).sum(axis=1)
    den[den == 0] = 1e-9
    ds = []
    for (x, z) in samples:
        AP = np.array([x, z]) - A
        t = np.clip((AP * AB).sum(axis=1) / den, 0, 1)
        proj = A + AB * t[:, None]
        ds.append(float(np.min(np.hypot(proj[:, 0] - x, proj[:, 1] - z))))
    ds.sort()
    return ds[len(ds) // 2] if ds else 0.0


def _trace_missing(mask, highway, name, min_len_m):
    skel = prune_spurs(thin(mask), iterations=5)
    raw = trace_segments(skel)
    segs = _existing_segs()
    ev = np.array(existing_vertices)
    added = 0
    for chain in raw:
        pxpts = [(float(x), float(y)) for (y, x) in chain]
        simple = dp_simplify(pxpts, 1.6)
        if len(simple) < 2:
            continue
        world = [((x - CX) * SCALE, (y - CY) * SCALE) for x, y in simple]
        L = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(world, world[1:]))
        if L < min_len_m:
            continue
        med = _median_clearance(world, segs)
        if med <= 28:
            continue
        dense = densify(world, 18)
        coords = [to_lonlat(x, z) for x, z in dense]
        for at_start in (True, False):
            lonlat = coords[0] if at_start else coords[-1]
            x, z = to_local(lonlat[0], lonlat[1])
            d = np.hypot(ev[:, 0] - x, ev[:, 1] - z)
            j = int(np.argmin(d))
            if 1.0 < d[j] <= 45:
                if at_start:
                    coords.insert(0, to_lonlat(float(ev[j, 0]), float(ev[j, 1])))
                else:
                    coords.append(to_lonlat(float(ev[j, 0]), float(ev[j, 1])))
        out.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": coords},
            "properties": {
                "highway": highway, "elev": "", "snap": 0,
                "name": name, "oneway": "",
                "source": "traced missing road from road_network-2.png",
            },
        })
        added += 1
        print(f"  added missing ground road ({name}): {L:.0f} m, median clearance {med:.0f} m")
    print(f"missing-road trace ({name}): {added} chains added")


red_mask2 = (r_ch > g_ch + 35) & (r_ch > b_ch + 35) & (r_ch > 115)
black_mask2 = (r_ch < 160) & (g_ch < 160) & (b_ch < 160) & ~((g_ch > r_ch + 12) & (g_ch > b_ch + 12) & (g_ch > 85))
def _weld_added_ground(start_idx):
    """Join added missing-road chain endpoints to the nearest ground vertex
    (existing network or another added chain) within 60 m by appending the
    exact vertex coordinates -- fragments of one new road (split at paint
    crossings) thereby connect into a drivable whole."""
    added = out[start_idx:]
    if not added:
        return
    all_verts = list(existing_vertices)
    for f in added:
        for lon, lat in f["geometry"]["coordinates"]:
            all_verts.append(to_local(lon, lat))
    T = np.array(all_verts)
    cnt = collections.Counter()
    for f in out:
        if (f["properties"] or {}).get("elev"):
            continue
        cs = f["geometry"]["coordinates"]
        cnt[tuple(cs[0])] += 1
        cnt[tuple(cs[-1])] += 1
    joined = 0
    for f in added:
        cs = f["geometry"]["coordinates"]
        for at_start in (True, False):
            if cnt[tuple(cs[0] if at_start else cs[-1])] > 1:
                continue
            lon, lat = cs[0] if at_start else cs[-1]
            x, z = to_local(lon, lat)
            d = np.hypot(T[:, 0] - x, T[:, 1] - z)
            j = int(np.argmin(d))
            if 1.0 < d[j] <= 60:
                if at_start:
                    cs.insert(0, to_lonlat(float(T[j, 0]), float(T[j, 1])))
                else:
                    cs.append(to_lonlat(float(T[j, 0]), float(T[j, 1])))
                joined += 1
    print(f"weld added-ground endpoints: {joined} joined")


_added_start = len(out)
_trace_missing(red_mask2, "primary", "Uttara road", 35)
_trace_missing(black_mask2, "residential", "Uttara road", 100)
_weld_added_ground(_added_start)

deck_feats = traced_features(yellow_mask, "deck", "primary", 24, "Overbridge", 18)
ramp_feats = traced_features(green_mask, "ramp", "secondary", 85, "Overbridge Ramp", 14)


def weld_endpoints(feats, target_world, max_dist, label):
    """Append the nearest target vertex to each dangling feature endpoint.

    Skeleton tracing breaks chains at junction blobs (segments end a few
    metres apart) and ramp tips stop short of the road they must join.
    Welding each endpoint to its nearest vertex in the target set (deck
    vertices for deck features; ground+deck vertices for ramps) restores
    graph connectivity deterministically, before the loader's snapping.
    """
    targets = np.array(target_world) if len(target_world) else None
    # only dangling endpoints (degree-1 in this class's endpoint graph) get welded;
    # endpoints already shared with a sibling segment stay untouched
    end_count = collections.Counter()
    for f in feats:
        cs = f["geometry"]["coordinates"]
        end_count[tuple(cs[0])] += 1
        end_count[tuple(cs[-1])] += 1
    welded = 0
    for f in feats:
        if targets is None:
            break
        coords = f["geometry"]["coordinates"]
        for at_start in (True, False):
            if end_count[tuple(coords[0] if at_start else coords[-1])] > 1:
                continue
            lon, lat = coords[0] if at_start else coords[-1]
            x, z = to_local(lon, lat)
            d = np.hypot(targets[:, 0] - x, targets[:, 1] - z)
            j = int(np.argmin(d))
            if 1.0 < d[j] <= max_dist:
                tx, tz = float(targets[j, 0]), float(targets[j, 1])
                if at_start:
                    coords.insert(0, to_lonlat(tx, tz))
                else:
                    coords.append(to_lonlat(tx, tz))
                welded += 1
    print(f"weld {label}: {welded} endpoints joined")


deck_vertices = [to_local(lon, lat) for f in deck_feats
                 for lon, lat in f["geometry"]["coordinates"]]


def weld_deck(feats, max_dist):
    """Join graph-degree-1 deck endpoints to the nearest vertex of another
    deck feature. Traced segments break at junction blobs / paint gaps where
    the yellow line is crossed by other colours; welding restores one
    continuous deck graph (degree computed on the exact rounded-key graph,
    so degenerate micro-segments don't mask real dangling ends)."""
    verts = []  # (x, z, feat_idx)
    for idx, f in enumerate(feats):
        for lon, lat in f["geometry"]["coordinates"]:
            verts.append((*to_local(lon, lat), idx))
    if not verts:
        print("weld deck-deck: 0 endpoints joined")
        return
    targets = np.array([(x, z) for x, z, _ in verts])
    owners = np.array([i for _, _, i in verts])
    adj = collections.defaultdict(set)
    for idx, f in enumerate(feats):
        ks = []
        for lon, lat in f["geometry"]["coordinates"]:
            x, z = to_local(lon, lat)
            ks.append(f"{round(x)},{round(z)}")
        for a, b in zip(ks, ks[1:]):
            if a != b:
                adj[a].add(b)
                adj[b].add(a)
    welded = 0
    for idx, f in enumerate(feats):
        cs = f["geometry"]["coordinates"]
        for at_start in (True, False):
            coord = cs[0] if at_start else cs[-1]
            x, z = to_local(coord[0], coord[1])
            if len(adj.get(f"{round(x)},{round(z)}", ())) != 1:
                continue  # not a dangling end in the exact graph
            d = np.hypot(targets[:, 0] - x, targets[:, 1] - z)
            d[owners == idx] = np.inf  # never weld to own feature
            j = int(np.argmin(d))
            if d[j] <= max_dist:
                tx, tz = float(targets[j, 0]), float(targets[j, 1])
                if at_start:
                    cs.insert(0, to_lonlat(tx, tz))
                else:
                    cs.append(to_lonlat(tx, tz))
                welded += 1
    print(f"weld deck-deck: {welded} endpoints joined")


def _elev_graph(feat_lists):
    """Exact rounded-key graph over elevated features: node key -> neighbour keys."""
    adj = collections.defaultdict(set)
    for feats in feat_lists:
        for f in feats:
            ks = []
            for lon, lat in f["geometry"]["coordinates"]:
                x, z = to_local(lon, lat)
                ks.append(f"{round(x)},{round(z)}")
            for a, b in zip(ks, ks[1:]):
                if a != b:
                    adj[a].add(b)
                    adj[b].add(a)
    return adj


def _dangling_ends(feats, adj):
    """(feat, at_start, x, z) for feature endpoints whose graph degree is 1."""
    ends = []
    for f in feats:
        cs = f["geometry"]["coordinates"]
        for at_start in (True, False):
            lon, lat = cs[0] if at_start else cs[-1]
            x, z = to_local(lon, lat)
            if len(adj.get(f"{round(x)},{round(z)}", ())) == 1:
                ends.append((f, at_start, x, z))
    return ends


def weld_cross_elevated(deck_feats, ramp_feats, max_dist=90):
    """Join dangling deck tips to the nearest ramp vertex and dangling ramp
    tips to the nearest deck vertex. Where a ramp meets the deck the paint
    changes colour (yellow -> green) mid-junction, so deck-only and
    ramp-only welds both miss the join: the ramp is left floating at
    ground level and the deck ending in air. This cross-weld restores
    those joins deterministically (exact shared coordinates)."""
    for src, dst, label in ((deck_feats, ramp_feats, "deck->ramp"),
                            (ramp_feats, deck_feats, "ramp->deck")):
        adj = _elev_graph([deck_feats, ramp_feats])
        welded = 0
        for f, at_start, x, z in _dangling_ends(src, adj):
            pts = []
            for g in dst:
                if g is f:
                    continue
                for lon, lat in g["geometry"]["coordinates"]:
                    pts.append(to_local(lon, lat))
            if not pts:
                continue
            T = np.array(pts)
            d = np.hypot(T[:, 0] - x, T[:, 1] - z)
            j = int(np.argmin(d))
            if 1.0 < d[j] <= max_dist:
                tx, tz = float(T[j, 0]), float(T[j, 1])
                cs = f["geometry"]["coordinates"]
                if at_start:
                    cs.insert(0, to_lonlat(tx, tz))
                else:
                    cs.append(to_lonlat(tx, tz))
                welded += 1
        print(f"weld cross {label}: {welded} endpoints joined")


def prune_isolated_elevated(deck_feats, ramp_feats, ground_world):
    """Drop elevated fragments that connect to nothing (loader snapping
    could never reach them): exact-key components whose endpoints are all
    beyond snap range of the ground network and of other elevated
    components, plus micro fragments under 12 m. These are skeleton
    double-line artifacts that would render as floating road stubs."""
    all_feats = [("deck", f) for f in deck_feats] + [("ramp", f) for f in ramp_feats]
    parent = list(range(len(all_feats)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    owner = {}
    for i, (_, f) in enumerate(all_feats):
        for lon, lat in f["geometry"]["coordinates"]:
            x, z = to_local(lon, lat)
            k = f"{round(x)},{round(z)}"
            if k in owner:
                ra, rb = find(i), find(owner[k])
                if ra != rb:
                    parent[ra] = rb
            else:
                owner[k] = i
    comps = collections.defaultdict(list)
    for i in range(len(all_feats)):
        comps[find(i)].append(i)
    ground = np.array(ground_world) if ground_world else None
    drop = set()
    for root, idxs in comps.items():
        L = 0.0
        ends = []  # (x, z, is_deck_feature)
        for i in idxs:
            cls_i, f = all_feats[i]
            pts = [to_local(lon, lat) for lon, lat in f["geometry"]["coordinates"]]
            L += sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:]))
            ends.append((pts[0][0], pts[0][1], cls_i == "deck"))
            ends.append((pts[-1][0], pts[-1][1], cls_i == "deck"))
        others = []
        for i2, (_, f2) in enumerate(all_feats):
            if find(i2) == root:
                continue
            for lon, lat in f2["geometry"]["coordinates"]:
                others.append(to_local(lon, lat))
        O = np.array(others) if others else None
        linked = False
        for (x, z, is_deck) in ends:
            if O is not None and float(np.min(np.hypot(O[:, 0] - x, O[:, 1] - z))) <= (24 if is_deck else 85):
                linked = True
                break
            if not is_deck and ground is not None and \
                    float(np.min(np.hypot(ground[:, 0] - x, ground[:, 1] - z))) <= 85:
                linked = True
                break
        if not linked or L < 12:
            drop.update(idxs)
            print(f"prune isolated {all_feats[idxs[0]][0]} fragment: "
                  f"{len(idxs)} feats, {L:.1f} m, unlinked -> dropped")
    return ([f for i, (c, f) in enumerate(all_feats) if c == "deck" and i not in drop],
            [f for i, (c, f) in enumerate(all_feats) if c == "ramp" and i not in drop])


weld_deck(deck_feats, 120)
deck_vertices = [to_local(lon, lat) for f in deck_feats
                 for lon, lat in f["geometry"]["coordinates"]]
weld_endpoints(ramp_feats, list(existing_vertices) + deck_vertices, 90, "ramp-ground/deck")
weld_cross_elevated(deck_feats, ramp_feats, 120)
deck_feats, ramp_feats = prune_isolated_elevated(deck_feats, ramp_feats, existing_vertices)
out.extend(deck_feats)
out.extend(ramp_feats)

# report ramp endpoint distances to nearest existing vertex (sanity for snap)
ev = np.array(existing_vertices)
for f in ramp_feats:
    coords = f["geometry"]["coordinates"]
    for lon, lat in (coords[0], coords[-1]):
        x, z = to_local(lon, lat)
        d = float(np.min(np.hypot(ev[:, 0] - x, ev[:, 1] - z)))
        print(f"ramp endpoint ({x:.0f},{z:.0f}) nearest existing vertex {d:.1f} m")

with open(GEOJSON, "w") as fh:
    json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))
print(f"wrote {GEOJSON}: {len(out)} features "
      f"(main/branch runs + {len(deck_feats)} deck + {len(ramp_feats)} ramp)")
