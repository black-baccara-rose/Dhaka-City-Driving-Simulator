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
from skimage.morphology import skeletonize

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
transfer_segs = []  # (midX, midZ, name) of old ground segments, for name transfer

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
    # NOTE: old centre-lines are no longer emitted (pixel rebuild below traces
    # ground roads straight from the paint). Only their names are salvaged,
    # transferred to nearby rebuilt runs (Jashimuddin Avenue etc.).
    props0 = f["properties"] or {}
    nm = props0.get("name") or "Uttara road"
    for i in range(len(pts) - 1):
        transfer_segs.append(((pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2, nm))
print("old segments collected for name transfer:", len(transfer_segs))


# ---------------------------------------------------------------------------
# 2) skeleton-trace yellow (deck) and green (ramp) masks
# ---------------------------------------------------------------------------
def neighbours(P):
    Pp = np.pad(P, 1)
    return [Pp[:-2, 1:-1], Pp[:-2, 2:], Pp[1:-1, 2:], Pp[2:, 2:],
            Pp[2:, 1:-1], Pp[2:, :-2], Pp[1:-1, :-2], Pp[:-2, :-2]]


def thin(P):
    """Skeletonize via scikit-image (Lee's algorithm). The previous hand-rolled
    Zhang-Suen left 2-px ladder skeletons on thick diagonal strokes (the
    NE triple-highway strips vanished), so the reference implementation is
    used instead. pip install scikit-image."""
    return skeletonize(P)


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
            if i == n:
                outp.append((x2, z2))
            else:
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


def _weld_chain_ends(worlds, radius=7.2):
    """Cluster chain endpoints within `radius` m (single-linkage over a grid)
    and replace each endpoint by its cluster mean, so chains meeting at a
    skeleton junction blob share exact coordinates."""
    ep = []
    for ci, w in enumerate(worlds):
        ep.append((ci, 0, w[0][0], w[0][1]))
        ep.append((ci, 1, w[-1][0], w[-1][1]))
    par = list(range(len(ep)))

    def find(a):
        while par[a] != a:
            par[a] = par[par[a]]
            a = par[a]
        return a

    grid = {}
    for i, (_ci, _we, ex, ez) in enumerate(ep):
        cell = (int(ex // radius), int(ez // radius))
        for gx in (cell[0] - 1, cell[0], cell[0] + 1):
            for gz in (cell[1] - 1, cell[1], cell[1] + 1):
                for j in grid.get((gx, gz), []):
                    if math.hypot(ep[j][2] - ex, ep[j][3] - ez) <= radius:
                        ra, rb = find(i), find(j)
                        if ra != rb:
                            par[ra] = rb
        grid.setdefault(cell, []).append(i)
    clusters = {}
    for i, (_ci, _we, ex, ez) in enumerate(ep):
        r = find(i)
        c = clusters.setdefault(r, [0.0, 0.0, 0])
        c[0] += ex; c[1] += ez; c[2] += 1
    rep_map = {r: (v[0] / v[2], v[1] / v[2]) for r, v in clusters.items() if v[2] > 1}
    welded = 0
    for i, (ci, we, ex, ez) in enumerate(ep):
        r = find(i)
        if r in rep_map and rep_map[r] != (ex, ez):
            if we == 0:
                worlds[ci][0] = rep_map[r]
            else:
                worlds[ci][-1] = rep_map[r]
            welded += 1
    return welded


def traced_features(mask, elev, highway, snap, name, max_step, min_len=1.2):
    skel = prune_spurs(thin(mask))
    raw = trace_segments(skel)
    feats = []
    total_len = 0.0
    seen = set()
    worlds = []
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
        worlds.append(world)
    _weld_chain_ends(worlds)
    for world in worlds:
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
# 1b) PIXEL REBUILD of ground roads: skeleton-trace the combined red+black
#     paint mask (one skeleton => crossing chains share junction vertices),
#     then colour-classify each chain's segments by perpendicular band
#     voting (red => main/primary, black => branch/residential) and emit
#     main/branch runs. The old digitized centre-lines are NOT reused, so
#     the layout matches the PNG pixel-for-pixel: repainted-offset roads,
#     the NE triple highway and the two painted roundabout rings all come
#     straight from the paint. Names transfer from the nearest old segment
#     (within 25 m) where available.
# ---------------------------------------------------------------------------
def _dilate(P, it=1):
    Q = P
    for _ in range(it):
        Pp = np.pad(Q, 1)
        Q = (Pp[1:-1, 1:-1] | Pp[:-2, 1:-1] | Pp[2:, 1:-1] | Pp[1:-1, :-2] | Pp[1:-1, 2:]
             | Pp[:-2, :-2] | Pp[:-2, 2:] | Pp[2:, :-2] | Pp[2:, 2:])
    return Q


def _erode(P, it=1):
    Q = P
    for _ in range(it):
        Pp = np.pad(Q, 1)
        Q = (Pp[1:-1, 1:-1] & Pp[:-2, 1:-1] & Pp[2:, 1:-1] & Pp[1:-1, :-2] & Pp[1:-1, 2:]
             & Pp[:-2, :-2] & Pp[:-2, 2:] & Pp[2:, :-2] & Pp[2:, 2:])
    return Q


_gm_red = (r_ch > g_ch + 35) & (r_ch > b_ch + 35) & (r_ch > 115)
_gm_green = (g_ch > r_ch + 12) & (g_ch > b_ch + 12) & (g_ch > 85)
_gm_yellow = (r_ch > 165) & (g_ch > 135) & (b_ch < 150) & (r_ch - b_ch > 60)
_gm_max = np.maximum(np.maximum(r_ch, g_ch), b_ch)
_gm_black = (_gm_max < 160) & ~_gm_green
# NOTE: no AA "other" pixels and no closing here — anti-aliased fringe pixels
# in the narrow white gaps between parallel strokes (the NE triple highway
# strips are ~5 px apart) would bridge the gap and merge their skeletons
# into one ribbon between the strips.
ground_mask = _gm_red | _gm_black
print(f"ground mask px {int(ground_mask.sum())}")

if transfer_segs:
    _tm_xy = np.array([(a, b) for a, b, _ in transfer_segs])
    _tm_names = [c for _, _, c in transfer_segs]
else:
    _tm_xy = np.zeros((0, 2))
    _tm_names = []


def _transfer_name(x, z):
    if not len(_tm_xy):
        return None
    d = np.hypot(_tm_xy[:, 0] - x, _tm_xy[:, 1] - z)
    j = int(np.argmin(d))
    return _tm_names[j] if d[j] <= 25 else None


def _runs_for_chain(pts):
    """Colour runs over a densified world chain: [(cls, segStart, segEnd)] ranges."""
    classes = [segment_vote(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    runs = []
    start = 0
    for i in range(1, len(classes) + 1):
        if i == len(classes) or classes[i] != classes[start]:
            runs.append([classes[start], start, i])
            start = i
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
    return [r for r in runs if r[2] - r[1] >= 1]


_skel_g = prune_spurs(thin(ground_mask), iterations=6)
_raw_g = trace_segments(_skel_g)
_g_added = 0
_g_len = 0.0
_new_ground_vertices = []
_worlds = []
for chain in _raw_g:
    pxpts = [(float(x), float(y)) for (y, x) in chain]
    simple = dp_simplify(pxpts, 1.6)
    if len(simple) < 2:
        continue
    world = [((x - CX) * SCALE, (y - CY) * SCALE) for x, y in simple]
    # Closed loops: keep only genuine roundabout rings (large enclosed
    # area); small loops are junction-blob skeleton artifacts.
    if math.hypot(world[-1][0] - world[0][0], world[-1][1] - world[0][1]) < 1.5:
        area2 = 0.0
        for (x1, z1), (x2, z2) in zip(world, world[1:]):
            area2 += x1 * z2 - x2 * z1
        if abs(area2) / 2 < 2500:
            continue
    L = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(world, world[1:]))
    if L < 6:
        continue
    _worlds.append(world)
# Weld chain endpoints that meet at a junction: skeleton junction blobs are
# clusters of degree>=3 pixels, so arms end 1-3 px apart instead of sharing
# one vertex. Single-linkage cluster endpoints within 7.2 m and replace each
# endpoint with the cluster mean -> chains then share exact coordinates.
_ep = []  # (chainIdx, whichEnd 0=first 1=last, x, z)
for ci, w in enumerate(_worlds):
    _ep.append((ci, 0, w[0][0], w[0][1]))
    _ep.append((ci, 1, w[-1][0], w[-1][1]))
_par = list(range(len(_ep)))


def _find(a):
    while _par[a] != a:
        _par[a] = _par[_par[a]]
        a = _par[a]
    return a


_grid = {}
for i, (_ci, _we, ex, ez) in enumerate(_ep):
    cell = (int(ex // 7.2), int(ez // 7.2))
    for gx in (cell[0] - 1, cell[0], cell[0] + 1):
        for gz in (cell[1] - 1, cell[1], cell[1] + 1):
            for j in _grid.get((gx, gz), []):
                if math.hypot(_ep[j][2] - ex, _ep[j][3] - ez) <= 7.2:
                    ra, rb = _find(i), _find(j)
                    if ra != rb:
                        _par[ra] = rb
    _grid.setdefault(cell, []).append(i)
_clusters = {}
for i, (_ci, _we, ex, ez) in enumerate(_ep):
    r = _find(i)
    c = _clusters.setdefault(r, [0.0, 0.0, 0])
    c[0] += ex; c[1] += ez; c[2] += 1
_rep = {r: (v[0] / v[2], v[1] / v[2]) for r, v in _clusters.items() if v[2] > 1}
_welded = 0
for i, (ci, we, ex, ez) in enumerate(_ep):
    r = _find(i)
    if r in _rep and _rep[r] != (ex, ez):
        if we == 0:
            _worlds[ci][0] = _rep[r]
        else:
            _worlds[ci][-1] = _rep[r]
        _welded += 1
print(f"endpoint weld: {_welded} endpoints snapped to {_rep.__len__()} junction points")
# Bridge paint gaps: ground chains are severed where yellow/green paint
# overdraws them (underpasses). Greedily pair endpoint positions facing each
# other across <= 36 m of mostly non-white paint (at least one side must be a
# lone chain end, not a shared junction), and move both to the midpoint.
# Disjoint pairs only -- no single-linkage chaining across dense junctions.
_pos = {}
for ci, w in enumerate(_worlds):
    for we, p in ((0, w[0]), (1, w[-1])):
        _pos.setdefault((round(p[0], 3), round(p[1], 3)), []).append((ci, we))


def _is_singleton(entries):
    chains = {ci for ci, _we in entries}
    return len(entries) == 1 or (len(chains) == 1 and len(entries) == 2 and False)


_upos = list(_pos.keys())
_grid2 = {}
for i, (x, z) in enumerate(_upos):
    _grid2.setdefault((int(x // 36), int(z // 36)), []).append(i)
_pairs = []
for i, (x, z) in enumerate(_upos):
    gx, gz = int(x // 36), int(z // 36)
    for ix in (gx - 1, gx, gx + 1):
        for iz in (gz - 1, gz, gz + 1):
            for j in _grid2.get((ix, iz), []):
                if j <= i:
                    continue
                x2, z2 = _upos[j]
                d = math.hypot(x2 - x, z2 - z)
                if d > 36 or d < 0.5:
                    continue
                if not (_is_singleton(_pos[_upos[i]]) or _is_singleton(_pos[_upos[j]])):
                    continue
                white_ct = 0
                for tt in (0.2, 0.35, 0.5, 0.65, 0.8):
                    px2, py2 = px_at(x + (x2 - x) * tt, z + (z2 - z) * tt)
                    if 0 <= px2 < W and 0 <= py2 < H and classify_px(*img[py2, px2]) == "white":
                        white_ct += 1
                if white_ct <= 1:
                    _pairs.append((d, i, j))
_pairs.sort()
_used2 = set()
_gapweld = 0
for _d, i, j in _pairs:
    if i in _used2 or j in _used2:
        continue
    _used2.add(i); _used2.add(j)
    x, z = _upos[i]
    x2, z2 = _upos[j]
    mid = ((x + x2) / 2, (z + z2) / 2)
    for k in (i, j):
        for ci, we in _pos[_upos[k]]:
            if we == 0:
                _worlds[ci][0] = mid
            else:
                _worlds[ci][-1] = mid
            _gapweld += 1
print(f"paint-gap weld: {_gapweld} chain ends bridged across paint")
for world in _worlds:
    dense = densify(world, 14)
    if len(dense) < 2:
        continue
    coords = [to_lonlat(x, z) for x, z in dense]
    _new_ground_vertices.extend(dense)
    for cls, s0, e0 in _runs_for_chain(dense):
        run_coords = coords[s0:e0 + 1]
        if len(run_coords) < 2:
            continue
        mx = (dense[s0][0] + dense[e0][0]) / 2
        mz = (dense[s0][1] + dense[e0][1]) / 2
        nm = _transfer_name(mx, mz) or ("Uttara Avenue" if cls == "main" else "Sector Road, Uttara")
        out.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": run_coords},
            "properties": {
                "highway": "primary" if cls == "main" else "residential",
                "elev": "",
                "snap": 0,
                "name": nm,
                "oneway": "",
                "source": "traced from road_network-2.png",
            },
        })
        _g_added += 1
        _g_len += sum(math.hypot(dense[j + 1][0] - dense[j][0], dense[j + 1][1] - dense[j][1]) for j in range(s0, e0))
print(f"ground rebuild: {_g_added} runs, {_g_len / 1000:.1f} km from paint skeleton")
existing_vertices = _new_ground_vertices


# --- coverage completion: trace any red/black paint the rebuild missed
# (skeleton quirks can still drop odd pieces). Rasterize the ribbons emitted
# so far (loader widths), dilate 3 px, and trace whatever paint remains
# uncovered into additional ground features. This makes pixel coverage a
# construction guarantee rather than a hope.
from PIL import ImageDraw as _IDraw


def _ribbon_mask(world_feats_widths, dil):
    cov = Image.new("L", (W, H), 0)
    dr = _IDraw.Draw(cov)
    for pts_world, wpx in world_feats_widths:
        pts = [(x / SCALE + CX, z / SCALE + CY) for x, z in pts_world]
        if len(pts) > 1:
            dr.line(pts, fill=255, width=wpx)
        r_ = wpx / 2
        for (pxx, pyy) in pts:
            dr.ellipse([pxx - r_, pyy - r_, pxx + r_, pyy + r_], fill=255)
    return _dilate(np.array(cov) > 0, dil)


_gf_w = []
for _f in out:
    _hw = (_f["properties"] or {}).get("highway")
    _gf_w.append(([to_local(lon, lat) for lon, lat in _f["geometry"]["coordinates"]],
                  6 if _hw in ("primary", "trunk", "motorway", "secondary") else 4))
_cov_g = _ribbon_mask(_gf_w, 3)
_unc_g = (_gm_red | _gm_black) & ~_cov_g
print(f"ground completion: {int(_unc_g.sum())} uncovered paint px before completion")
if int(_unc_g.sum()) > 300:
    _skel_c = prune_spurs(thin(_unc_g), iterations=4)
    _raw_c = trace_segments(_skel_c)
    _c_added = 0
    for chain in _raw_c:
        pxpts = [(float(x), float(y)) for (y, x) in chain]
        simple = dp_simplify(pxpts, 1.6)
        if len(simple) < 2:
            continue
        world = [((x - CX) * SCALE, (y - CY) * SCALE) for x, y in simple]
        if math.hypot(world[-1][0] - world[0][0], world[-1][1] - world[0][1]) < 1.5:
            area2 = 0.0
            for (x1, z1), (x2, z2) in zip(world, world[1:]):
                area2 += x1 * z2 - x2 * z1
            if abs(area2) / 2 < 2500:
                continue
        L = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(world, world[1:]))
        if L < 12:
            continue
        dense = densify(world, 14)
        if len(dense) < 2:
            continue
        coords = [to_lonlat(x, z) for x, z in dense]
        existing_vertices.extend(dense)
        for cls, s0, e0 in _runs_for_chain(dense):
            run_coords = coords[s0:e0 + 1]
            if len(run_coords) < 2:
                continue
            mx = (dense[s0][0] + dense[e0][0]) / 2
            mz = (dense[s0][1] + dense[e0][1]) / 2
            nm = _transfer_name(mx, mz) or ("Uttara Avenue" if cls == "main" else "Sector Road, Uttara")
            out.append({
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": run_coords},
                "properties": {
                    "highway": "primary" if cls == "main" else "residential",
                    "elev": "",
                    "snap": 0,
                    "name": nm,
                    "oneway": "",
                    "source": "coverage completion from road_network-2.png",
                },
            })
            _c_added += 1
    print(f"ground completion: {_c_added} runs added")


deck_feats = traced_features(yellow_mask, "deck", "primary", 0, "Overbridge", 18)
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


def _closest_seg_point(feats, x, z):
    """Closest point on any segment of feats to (x, z).
    Returns (dist, px, pz, feat, seg_index); feat/seg_index locate the split
    point so the target feature can be divided at the projection."""
    best_d, best = 1e18, None
    for f in feats:
        cs = f["geometry"]["coordinates"]
        pts = [to_local(lon, lat) for lon, lat in cs]
        xs = [q[0] for q in pts]; zs = [q[1] for q in pts]
        bx = 0.0 if min(xs) <= x <= max(xs) else min(abs(x - min(xs)), abs(x - max(xs)))
        bz = 0.0 if min(zs) <= z <= max(zs) else min(abs(z - min(zs)), abs(z - max(zs)))
        if math.hypot(bx, bz) >= best_d:
            continue
        for i in range(len(pts) - 1):
            ax, az = pts[i]; bx2, bz2 = pts[i + 1]
            dx, dz = bx2 - ax, bz2 - az
            L2 = dx * dx + dz * dz
            t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / L2))
            px, pz = ax + dx * t, az + dz * t
            dd = math.hypot(px - x, pz - z)
            if dd < best_d:
                best_d, best = dd, (px, pz, f, i)
    if best is None:
        return 1e18, 0.0, 0.0, None, -1
    return best_d, best[0], best[1], best[2], best[3]


def _insert_seg_point(f, seg_i, px, pz):
    """Insert the projection point into feat f at segment seg_i (splitting
    it), unless the point is already a segment endpoint. Returns lonlat."""
    if f is not None and seg_i is not None and seg_i >= 0:
        cs = f["geometry"]["coordinates"]
        ax, az = to_local(*cs[seg_i]); bx, bz = to_local(*cs[seg_i + 1])
        if math.hypot(px - ax, pz - az) > 0.05 and math.hypot(px - bx, pz - bz) > 0.05:
            cs.insert(seg_i + 1, to_lonlat(px, pz))
    return to_lonlat(px, pz)


def _proximity_weld_elevated(deck_feats, ramp_feats, ground_feats):
    """Join elevated endpoints to the closest point on the road they meet
    (deck segment / ground segment / ramp segment): the projection point is
    inserted into the target feature (splitting its segment) and appended
    to the source tip, so the loader shares one exact node and the join is
    a clean T-flare on the far road's centreline instead of a sideways stub
    segment to a distant vertex (which stabbed parapets across the lane).
    Ramp tip -> deck within 45 m / ground within 20 m, preferring a target
    AHEAD of the tip (underpass junctions: the deck vertex ahead beats a
    nearer ground vertex below); deck tip -> ramp within 35 m."""
    joins = 0
    for f in ramp_feats:
        cs = f["geometry"]["coordinates"]
        pts_w = [to_local(lon, lat) for lon, lat in cs]
        if len(pts_w) < 2:
            continue
        for at_start in (True, False):
            lon, lat = cs[0] if at_start else cs[-1]
            x, z = to_local(lon, lat)
            if at_start:
                ox, oz = pts_w[0][0] - pts_w[1][0], pts_w[0][1] - pts_w[1][1]
            else:
                ox, oz = pts_w[-1][0] - pts_w[-2][0], pts_w[-1][1] - pts_w[-2][1]
            ol = math.hypot(ox, oz) or 1.0
            ox, oz = ox / ol, oz / ol
            dd, dpx, dpz, df, di = _closest_seg_point(deck_feats, x, z)
            dg, gpx, gpz, gf, gi = _closest_seg_point(ground_feats, x, z)
            cands = []
            if df is not None and dd <= 45:
                cands.append((dd, dpx, dpz, df, di, dd > 0 and ((dpx - x) * ox + (dpz - z) * oz) >= 0.3 * dd))
            if gf is not None and dg <= 20:
                cands.append((dg, gpx, gpz, gf, gi, dg > 0 and ((gpx - x) * ox + (gpz - z) * oz) >= 0.3 * dg))
            fwd = [c for c in cands if c[5]]
            pick = min(fwd, key=lambda c: c[0]) if fwd else (min(cands, key=lambda c: c[0]) if cands else None)
            if pick and pick[0] > 0.5:
                ll = _insert_seg_point(pick[3], pick[4], pick[1], pick[2])
                if at_start:
                    cs.insert(0, ll)
                else:
                    cs.append(ll)
                joins += 1
    for f in deck_feats:
        cs = f["geometry"]["coordinates"]
        pts_w = [to_local(lon, lat) for lon, lat in cs]
        if len(pts_w) < 2:
            continue
        for at_start in (True, False):
            lon, lat = cs[0] if at_start else cs[-1]
            x, z = to_local(lon, lat)
            if at_start:
                ox, oz = pts_w[0][0] - pts_w[1][0], pts_w[0][1] - pts_w[1][1]
            else:
                ox, oz = pts_w[-1][0] - pts_w[-2][0], pts_w[-1][1] - pts_w[-2][1]
            ol = math.hypot(ox, oz) or 1.0
            ox, oz = ox / ol, oz / ol
            dr, rpx, rpz, rf, ri = _closest_seg_point(ramp_feats, x, z)
            if rf is not None and 0.5 < dr <= 35:
                ahead = ((rpx - x) * ox + (rpz - z) * oz) >= 0.3 * dr
                if dr <= 20 or ahead:
                    ll = _insert_seg_point(rf, ri, rpx, rpz)
                    if at_start:
                        cs.insert(0, ll)
                    else:
                        cs.append(ll)
                    joins += 1
    print(f"proximity weld elevated (projection-split): {joins} endpoints joined")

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
            if O is not None and float(np.min(np.hypot(O[:, 0] - x, O[:, 1] - z))) <= (130 if is_deck else 85):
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


# weld_deck(120) removed: with endpoint welding inside traced_features the
# deck chains already share junction vertices exactly, and the loader's
# deck-tip stitch (<=130 m) handles paint gaps. Long classifier appends
# fought the loader snap and collapsed short segments.
deck_vertices = [to_local(lon, lat) for f in deck_feats
                 for lon, lat in f["geometry"]["coordinates"]]
# ramp coverage completion: trace any green paint the ramp tracing missed
_cov_r = _ribbon_mask([([to_local(lon, lat) for lon, lat in f["geometry"]["coordinates"]], 4)
                       for f in ramp_feats], 2)
_unc_r = green_mask & ~_cov_r
print(f"ramp completion: {int(_unc_r.sum())} uncovered green px")
if int(_unc_r.sum()) > 200:
    ramp_feats.extend(traced_features(_unc_r, "ramp", "secondary", 85, "Overbridge Ramp", 14))
_proximity_weld_elevated(deck_feats, ramp_feats, list(out))  # out = ground feats here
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
