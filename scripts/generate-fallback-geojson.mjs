// Generates the BUNDLED offline Uttara map (roads + buildings GeoJSON) from the sector-grid
// topology in src/maps/fallbackNetwork.ts. This is a connectivity fallback used only when
// exact OSM extraction (scripts/extract-uttara.mjs) has not been run. It is clearly labelled
// as a fallback in-game and in the README; replace it with real OSM data via the extractor.
import { writeFileSync, mkdirSync } from 'node:fs';

const ORIGIN = { lat: 23.8825, lon: 90.3980 };
const R = 6371000, rad = (d) => (d * Math.PI) / 180;
const toLL = (x, z) => [ORIGIN.lon + (x / (R * Math.cos(rad(ORIGIN.lat)))) * (180 / Math.PI),
                        ORIGIN.lat + (z / R) * (180 / Math.PI)];

const xs = [], zs = [];
for (let x = -720; x <= 720; x += 90) xs.push(x);
for (let z = -540; z <= 540; z += 90) zs.push(z);
const vName = (x) => x === 360 ? 'Jashimuddin Avenue' : x === -360 ? 'Airport Road' : x % 180 === 0 ? `Avenue Road ${Math.round((x + 720) / 180) + 1}` : 'Sector Road, Uttara';
const hName = (z) => z === -180 ? 'Sonargaon Janapath' : z % 180 === 0 ? `Janapath Avenue ${Math.round((z + 540) / 180) + 1}` : 'Sector Road, Uttara';

const edges = [], features = [];
let id = 1;
const addEdge = (ax, az, bx, bz, vertical) => {
  const avenue = vertical ? ax % 180 === 0 : az % 180 === 0;
  edges.push({ ax, az, bx, bz, width: avenue ? 12 : 7.5 });
  features.push({
    type: 'Feature',
    properties: { osm_id: id++, highway: avenue ? 'secondary' : 'residential', name: vertical ? vName(ax) : hName(az), oneway: '', source: 'bundled-fallback-sector-grid' },
    geometry: { type: 'LineString', coordinates: [toLL(ax, az), toLL(bx, bz)] },
  });
};
for (const z of zs) for (let i = 0; i < xs.length - 1; i++) addEdge(xs[i], z, xs[i + 1], z, false);
for (const x of xs) for (let i = 0; i < zs.length - 1; i++) addEdge(x, zs[i], x, zs[i + 1], true);

// deterministic RNG (same algorithm as the TS fallback)
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const distSeg = (px, pz, e) => {
  const dx = e.bx - e.ax, dz = e.bz - e.az, l2 = dx * dx + dz * dz || 1;
  let t = Math.max(0, Math.min(1, ((px - e.ax) * dx + (pz - e.az) * dz) / l2));
  return Math.hypot(px - (e.ax + t * dx), pz - (e.az + t * dz));
};
const rnd = mulberry32(202401);
const buildings = [];
let attempts = 0;
while (buildings.length < 340 && attempts < 6000) {
  attempts++;
  const x = -680 + rnd() * 1360, z = -500 + rnd() * 1000;
  const w = 16 + rnd() * 20, d = 16 + rnd() * 20;
  if (Math.hypot(x, z - 46) < 34) continue;
  if (edges.some((e) => distSeg(x, z, e) < Math.max(w, d) / 2 + 9)) continue;
  if (buildings.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 + 6 && Math.abs(b.z - z) < (b.d + d) / 2 + 6)) continue;
  buildings.push({ x, z, w, d });
}
const bFeatures = buildings.map((b, i) => {
  const c = [[b.x - b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z + b.d / 2], [b.x - b.w / 2, b.z + b.d / 2], [b.x - b.w / 2, b.z - b.d / 2]].map(([x, z]) => toLL(x, z));
  return { type: 'Feature', properties: { osm_id: 900000 + i, building: 'yes', source: 'bundled-fallback-sector-grid' }, geometry: { type: 'Polygon', coordinates: [c] } };
});

mkdirSync('public/maps/uttara', { recursive: true });
writeFileSync('public/maps/uttara/roads.geojson', JSON.stringify({ type: 'FeatureCollection', features }));
writeFileSync('public/maps/uttara/buildings.geojson', JSON.stringify({ type: 'FeatureCollection', features: bFeatures }));
console.log(`Fallback map: ${features.length} road segments, ${bFeatures.length} buildings.`);
