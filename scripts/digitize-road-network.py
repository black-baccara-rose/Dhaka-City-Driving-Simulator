#!/usr/bin/env python3
"""
Digitize the bundled road-network image (public/maps/uttara/road_network.png)
into vector road + building GeoJSON for the game.

Pipeline: threshold -> Zhang-Suen thinning (skeleton) -> branch/end-point
clustering -> path tracing between junctions -> Douglas-Peucker simplification
-> local-metre projection -> lon/lat GeoJSON (same origin as src/utils/geo.ts).

The traced network follows the supplied PNG layout (Uttara sector grids, the
central Jashimuddin Avenue corridor and the southern Sonargaon Janapath curve).

Requires: pillow, numpy   (pip install pillow numpy)
Run from repo root:  python3 scripts/digitize-road-network.py
"""
import sys
import numpy as np
from PIL import Image, ImageDraw

IMG = sys.argv[1] if len(sys.argv) > 1 else "public/maps/uttara/road_network.png"
OUT_ROADS = "public/maps/uttara/roads.geojson"
OUT_BUILDINGS = "public/maps/uttara/buildings.geojson"
SCALE = 2.4  # metres per pixel -> world ~4464 x 4390 m
ORIGIN_LAT, ORIGIN_LON = 23.8825, 90.3980
R = 6371000.0

img = Image.open(IMG).convert("L")
dark = np.array(img) < 160
H, W = dark.shape
CX, CY = (W - 1) / 2.0, (H - 1) / 2.0
print(f"image {W}x{H}, dark frac {dark.mean():.3f}")


def neighbours(P):
    Pp = np.pad(P, 1)
    return [
        Pp[:-2, 1:-1], Pp[:-2, 2:], Pp[1:-1, 2:], Pp[2:, 2:],
        Pp[2:, 1:-1], Pp[2:, :-2], Pp[1:-1, :-2], Pp[:-2, :-2],
    ]  # N NE E SE S SW W NW


def thin(P):
    P = P.copy()
    for it in range(200):
        changed = 0
        for step in (1, 2):
            n = neighbours(P)
            B = sum(x.astype(np.int32) for x in n)
            A = np.zeros(P.shape, dtype=np.int32)
            for i in range(8):
                A += ((n[i] == 0) & (n[(i + 1) % 8] == 1)).astype(np.int32)
            if step == 1:
                cond = (n[0] & n[2] & n[4]) == 0
                cond2 = (n[2] & n[4] & n[6]) == 0
            else:
                cond = (n[0] & n[2] & n[6]) == 0
                cond2 = (n[0] & n[4] & n[6]) == 0
            remove = P & (B >= 2) & (B <= 6) & (A == 1) & cond & cond2
            changed += int(remove.sum())
            P[remove] = False
        print(f"  thinning iter {it}: removed {changed}")
        if changed == 0:
            break
    return P


print("thinning...")
skel = thin(dark)
print(f"skeleton px: {int(skel.sum())}")

# local thickness measure: dark pixels in 11x11 window via integral image
pad5 = np.pad(dark.astype(np.int32), 5)
II = np.zeros((pad5.shape[0] + 1, pad5.shape[1] + 1), dtype=np.int32)
II[1:, 1:] = np.cumsum(np.cumsum(pad5, axis=0), axis=1)


def window_count(y, x):
    # window centred on original (y,x) = padded (y+5,x+5), size 11
    y1, x1 = y + 5, x + 5
    return int(II[y1 + 6, x1 + 6] - II[y1 - 5, x1 + 6] - II[y1 + 6, x1 - 5] + II[y1 - 5, x1 - 5])


cnt = sum(x.astype(np.int32) for x in neighbours(skel))
special = skel & ((cnt == 1) | (cnt >= 3))
specials = [(int(y), int(x)) for y, x in zip(*np.where(special))]
print(f"special px (endpoints+branches): {len(specials)}")

DIRS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def skel_neighbours(p):
    y, x = p
    return [(y + dy, x + dx) for dy, dx in DIRS if 0 <= y + dy < H and 0 <= x + dx < W and skel[y + dy, x + dx]]


# cluster connected special pixels into junction nodes
node_of = {}
nodes = []  # (cy, cx, pixels)
seen = set()
for s in specials:
    if s in seen:
        continue
    stack, comp = [s], []
    seen.add(s)
    while stack:
        p = stack.pop()
        comp.append(p)
        for q in skel_neighbours(p):
            if special[q] and q not in seen:
                seen.add(q)
                stack.append(q)
    nid = len(nodes)
    cy = sum(p[0] for p in comp) / len(comp)
    cx = sum(p[1] for p in comp) / len(comp)
    nodes.append((cy, cx, comp))
    for p in comp:
        node_of[p] = nid
print(f"junction/endpoint nodes: {len(nodes)}")

visited = set()


def ekey(a, b):
    return (a, b) if a < b else (b, a)


def walk(start, nxt):
    path = [start, nxt]
    visited.add(ekey(start, nxt))
    prev, cur = start, nxt
    while cur not in node_of:
        cand = [q for q in skel_neighbours(cur) if q != prev]
        if not cand:
            break
        if len(cand) > 1:
            free = [q for q in cand if ekey(cur, q) not in visited]
            if not free:
                break
            cand = free
        q = cand[0]
        visited.add(ekey(cur, q))
        path.append(q)
        prev, cur = cur, q
        if len(path) > 20000:
            break
    return path


paths = []  # (pixel path, start_node, end_node)
for p in list(node_of.keys()):
    for q in skel_neighbours(p):
        if node_of.get(q) == node_of[p]:
            continue
        if ekey(p, q) in visited:
            continue
        path = walk(p, q)
        paths.append((path, node_of[p], node_of.get(path[-1], node_of[p])))

# remaining unvisited edges belong to pure cycles (roundabouts / closed loops)
rem = 0
skel_px = [(int(y), int(x)) for y, x in zip(*np.where(skel))]
for s in skel_px:
    if s in node_of:
        continue
    for q in skel_neighbours(s):
        if ekey(s, q) in visited:
            continue
        nid = len(nodes)
        nodes.append((float(s[0]), float(s[1]), [s]))
        node_of[s] = nid
        path = walk(s, q)
        paths.append((path, nid, nid))
        rem += 1
print(f"paths traced: {len(paths)} (incl. {rem} pure-cycle paths)")


def rdp(pts, eps):
    if len(pts) <= 2:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        ax, ay = pts[i]
        bx, by = pts[j]
        dx, dy = bx - ax, by - ay
        den = max((dx * dx + dy * dy) ** 0.5, 1e-9)
        mx, md = -1, -1.0
        for k in range(i + 1, j):
            px, py = pts[k]
            d = abs((px - ax) * dy - (py - ay) * dx) / den
            if d > md:
                md, mx = d, k
        if md > eps and mx > 0:
            keep[mx] = True
            stack.append((i, mx))
            stack.append((mx, j))
    return [pts[i] for i, k in enumerate(keep) if k]


def simplify(points, eps, loop):
    if loop and len(points) > 4:
        x0, y0 = points[0]
        far = max(range(len(points)), key=lambda i: (points[i][0] - x0) ** 2 + (points[i][1] - y0) ** 2)
        a = rdp(points[: far + 1], eps)
        b = rdp(points[far:], eps)
        return a + b[1:]
    return rdp(points, eps)


def to_world(px, py):
    return ((px - CX) * SCALE, (py - CY) * SCALE)


def to_lonlat(x, z):
    lon = ORIGIN_LON + (x / (R * np.cos(np.radians(ORIGIN_LAT)))) * (180 / np.pi)
    lat = ORIGIN_LAT + (z / R) * (180 / np.pi)
    return [round(float(lon), 7), round(float(lat), 7)]


features = []
segments = []  # world segments (ax,az,bx,bz,width)
thicknesses = []
for path, na, nb in paths:
    loop = na == nb and len(path) > 12
    pts = [(float(p[1]), float(p[0])) for p in path]  # (x,y) px
    if not loop:
        ca, cb = nodes[na], nodes[nb]
        pts[0] = (ca[1], ca[0])
        pts[-1] = (cb[1], cb[0])
    sp = simplify(pts, 2.2, loop)
    # length in px
    length = sum(((sp[i + 1][0] - sp[i][0]) ** 2 + (sp[i + 1][1] - sp[i][1]) ** 2) ** 0.5 for i in range(len(sp) - 1))
    if length < 4 and not loop:
        continue
    if len(sp) < 2:
        continue
    wc = [window_count(int(round(py)), int(round(px))) for (py, px) in path[:: max(1, len(path) // 40)]]
    med = float(np.median(wc)) if wc else 0
    thicknesses.append(med)
    if med > 82:
        hw, width = "primary", 14.0
    elif med > 68:
        hw, width = "secondary", 12.0
    elif med > 60:
        hw, width = "tertiary", 10.0
    else:
        hw, width = "residential", 8.5
    xs = [p[0] for p in sp]
    ys = [p[1] for p in sp]
    vertical = (max(ys) - min(ys)) > (max(xs) - min(xs))
    ccx, ccy = sum(xs) / len(xs), sum(ys) / len(ys)
    if vertical and hw in ("primary", "secondary") and 700 < ccx < 800:
        name = "Jashimuddin Avenue"
    elif (not vertical) and hw in ("primary", "secondary") and 1300 < ccy < 1450 and ccx > 650:
        name = "Sonargaon Janapath"
    elif hw in ("primary", "secondary"):
        name = "Uttara Avenue"
    else:
        name = "Sector Road, Uttara"
    world = [to_world(x, y) for x, y in sp]
    coords = [to_lonlat(x, z) for x, z in world]
    features.append({
        "type": "Feature",
        "properties": {"osm_id": len(features) + 1, "highway": hw, "name": name, "oneway": "",
                       "source": "digitized from road_network.png (bundled)"},
        "geometry": {"type": "LineString", "coordinates": coords},
    })
    for i in range(len(world) - 1):
        segments.append((world[i][0], world[i][1], world[i + 1][0], world[i + 1][1], width))

print(f"kept paths: {len(features)}  world segments: {len(segments)}")
th = np.array(thicknesses)
print("thickness percentiles 10/25/50/75/90:", [round(float(np.percentile(th, q)), 1) for q in (10, 25, 50, 75, 90)] if len(th) else [])

import json
with open(OUT_ROADS, "w") as f:
    json.dump({"type": "FeatureCollection", "features": features}, f, separators=(",", ":"))
print(f"wrote {OUT_ROADS}")

# ---- spawn: nearest point on any segment to the central avenue pixel (744, 950)
tx, tz = to_world(744, 950)
best = None
for ax, az, bx, bz, wdt in segments:
    dx, dz = bx - ax, bz - az
    den = dx * dx + dz * dz or 1
    t = max(0.0, min(1.0, ((tx - ax) * dx + (tz - az) * dz) / den))
    px, pz = ax + t * dx, az + t * dz
    d = (px - tx) ** 2 + (pz - tz) ** 2
    if best is None or d < best[0]:
        best = (d, px, pz, wdt)
print(f"SPAWN target px(744,950) world({tx:.1f},{tz:.1f}) -> nearest segment point ({best[1]:.1f}, {best[2]:.1f}) width {best[3]}")

# ---- buildings: road-frontage plots, oriented along their road, cleared of road edges
rng = np.random.default_rng(20240126)
seg_arr = np.array([(a, b, c, d) for a, b, c, d, _ in segments], dtype=float)
seg_wid = np.array([w for *_, w in segments], dtype=float)
seg_len = np.hypot(seg_arr[:, 2] - seg_arr[:, 0], seg_arr[:, 3] - seg_arr[:, 1])
cum = np.cumsum(seg_len)
cell = 50.0
seg_grid = {}
for i, (ax, az, bx, bz) in enumerate(seg_arr):
    steps = max(1, int(seg_len[i] // 20))
    for sj in range(steps + 1):
        t = sj / steps
        key = (int((ax + (bx - ax) * t) // cell), int((az + (bz - az) * t) // cell))
        seg_grid.setdefault(key, set()).add(i)


def clearance_at(x, z):
    """minimum distance from (x,z) to a road EDGE (centreline dist minus half width) nearby"""
    gx, gz = int(x // cell), int(z // cell)
    idxs = set()
    for i in range(gx - 1, gx + 2):
        for j in range(gz - 1, gz + 2):
            idxs |= seg_grid.get((i, j), set())
    if not idxs:
        return 1e9
    idx_list = list(idxs)
    S = seg_arr[idx_list]
    vx, vz = S[:, 2] - S[:, 0], S[:, 3] - S[:, 1]
    den = vx * vx + vz * vz
    den[den == 0] = 1
    t = np.clip(((x - S[:, 0]) * vx + (z - S[:, 1]) * vz) / den, 0, 1)
    px, pz = S[:, 0] + t * vx, S[:, 1] + t * vz
    dist = np.sqrt((x - px) ** 2 + (z - pz) ** 2) - seg_wid[idx_list] / 2
    return float(dist.min())


bld_grid = {}
buildings = []  # (x, z, w, d, h, corners)
spawn_x, spawn_z = best[1], best[2]
trials = 0
while len(buildings) < 850 and trials < 90000:
    trials += 1
    si = int(np.searchsorted(cum, rng.random() * cum[-1]))
    ax, az, bx, bz = seg_arr[si]
    L = seg_len[si]
    if L < 18:
        continue
    t = rng.uniform(0.08, 0.92)
    px, pz = ax + (bx - ax) * t, az + (bz - az) * t
    ux, uz = (bx - ax) / L, (bz - az) / L
    vx, vz = -uz, ux  # perpendicular
    side = 1 if rng.random() < 0.5 else -1
    vsx, vsz = vx * side, vz * side
    w = float(rng.uniform(14, 30))   # along the road (frontage)
    d = float(rng.uniform(12, 22))   # depth away from the road
    off = seg_wid[si] / 2 + 2.6 + d / 2 + float(rng.uniform(0.5, 5.0))
    x, z = px + vsx * off, pz + vsz * off
    if abs(x) > 2150 or abs(z) > 2120:
        continue
    if (x - spawn_x) ** 2 + (z - spawn_z) ** 2 < 42 ** 2:
        continue
    corners = [
        (x - ux * w / 2 - vsx * d / 2, z - uz * w / 2 - vsz * d / 2),
        (x + ux * w / 2 - vsx * d / 2, z + uz * w / 2 - vsz * d / 2),
        (x + ux * w / 2 + vsx * d / 2, z + uz * w / 2 + vsz * d / 2),
        (x - ux * w / 2 + vsx * d / 2, z - uz * w / 2 + vsz * d / 2),
    ]
    if any(clearance_at(cx2, cz2) < 3.0 for cx2, cz2 in corners):
        continue
    if clearance_at(x, z) < 3.0:
        continue
    gx, gz = int(x // 40), int(z // 40)
    rad = 0.5 * float(np.hypot(w, d))
    clash = False
    for i in range(gx - 1, gx + 2):
        for j in range(gz - 1, gz + 2):
            for (bx0, bz0, brad) in bld_grid.get((i, j), []):
                if (bx0 - x) ** 2 + (bz0 - z) ** 2 < (brad + rad + 4) ** 2:
                    clash = True
                    break
    if clash:
        continue
    h = float(8 + rng.random() ** 1.5 * 24 + (14 if seg_wid[si] >= 12 and rng.random() < 0.3 else 0) + (16 if rng.random() < 0.10 else 0))
    h = min(h, 55.0)
    buildings.append((x, z, w, d, h, corners))
    bld_grid.setdefault((gx, gz), []).append((x, z, rad))

print(f"buildings (road-frontage, oriented): {len(buildings)} after {trials} trials")
bfeats = []
for i, (x, z, w, d, h, corners) in enumerate(buildings):
    ring = [to_lonlat(cx2, cz2) for cx2, cz2 in corners] + [to_lonlat(corners[0][0], corners[0][1])]
    bfeats.append({
        "type": "Feature",
        "properties": {"osm_id": 900000 + i, "building": "yes", "height_m": round(h, 1), "source": "road-frontage plots beside digitized roads, oriented along road, cleared of road edges"},
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    })
with open(OUT_BUILDINGS, "w") as f:
    json.dump({"type": "FeatureCollection", "features": bfeats}, f, separators=(",", ":"))
print(f"wrote {OUT_BUILDINGS}")

# ---- overlay for visual QA
ov = Image.new("RGB", (W, H), "white")
dr = ImageDraw.Draw(ov)
for feat in features:
    pts = []
    for lon, lat in feat["geometry"]["coordinates"]:
        wx = np.radians(lon - ORIGIN_LON) * R * np.cos(np.radians(ORIGIN_LAT))
        wz = np.radians(lat - ORIGIN_LAT) * R
        pts.append((wx / SCALE + CX, wz / SCALE + CY))
    dr.line(pts, fill=(220, 30, 30), width=2)
ov.save("/tmp/digitized_overlay.png")
print("overlay written to /tmp/digitized_overlay.png")
