// Extract REAL Uttara road + building geometry from OpenStreetMap via the Overpass API.
// Usage (requires internet):  npm run extract:uttara
// Writes public/maps/uttara/roads.geojson and buildings.geojson (ODbL attribution required).
import { writeFileSync, mkdirSync } from 'node:fs';

const BBOX = '23.845,90.350,23.925,90.430'; // Uttara sectors 4,6,7,9,11,13,14 + connectors
const QUERY = `
[out:json][timeout:120];
(
  way["highway"](${BBOX});
  relation["type"="route"]["highway"](${BBOX});
);
out body;
>;
out skel qt;
way["building"](${BBOX});
out body;
>;`;

async function main() {
  console.log('Querying Overpass API for Uttara, Dhaka ...');
  let res;
  try {
    res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(QUERY),
    });
  } catch (e) {
    console.error('BLOCKED: could not reach the Overpass API (' + e.message + ').');
    console.error('Run this script on a machine with internet access to overpass-api.de.');
    console.error('Until then the game falls back to the bundled sector grid (see README).');
    process.exit(1);
  }
  if (!res.ok) { console.error('Overpass HTTP', res.status); process.exit(1); }
  const data = await res.json();
  const nodes = new Map();
  for (const el of data.elements) if (el.type === 'node') nodes.set(el.id, [el.lon, el.lat]);
  const line = (el) => (el.nodes ?? []).map((id) => nodes.get(id)).filter(Boolean);
  const roads = { type: 'FeatureCollection', features: [] };
  const buildings = { type: 'FeatureCollection', features: [] };
  for (const el of data.elements) {
    if (el.type !== 'way') continue;
    const coords = line(el);
    if (coords.length < 2) continue;
    const t = el.tags ?? {};
    if (t.highway) roads.features.push({
      type: 'Feature',
      properties: { osm_id: el.id, highway: t.highway, name: t.name ?? '', oneway: t.oneway ?? '', lanes: t.lanes ?? '' },
      geometry: { type: 'LineString', coordinates: coords },
    });
    else if (t.building) buildings.features.push({
      type: 'Feature',
      properties: { osm_id: el.id, building: t.building, name: t.name ?? '' },
      geometry: { type: 'Polygon', coordinates: [coords] },
    });
  }
  mkdirSync('public/maps/uttara', { recursive: true });
  writeFileSync('public/maps/uttara/roads.geojson', JSON.stringify(roads));
  writeFileSync('public/maps/uttara/buildings.geojson', JSON.stringify(buildings));
  console.log(`Wrote ${roads.features.length} roads and ${buildings.features.length} buildings.`);
  console.log('Attribution: © OpenStreetMap contributors, ODbL 1.0.');
}
main();
