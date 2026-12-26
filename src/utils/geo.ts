// Local tangent-plane projection around Uttara, Dhaka (OSM convention: lon/lat).
export const ORIGIN = { lat: 23.8825, lon: 90.3980 };
const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

export function latLonToLocal(lat: number, lon: number) {
  return {
    x: rad(lon - ORIGIN.lon) * R * Math.cos(rad(ORIGIN.lat)),
    z: rad(lat - ORIGIN.lat) * R, // +z = south in three.js scene space
  };
}
export function localToLatLon(x: number, z: number) {
  return {
    lat: ORIGIN.lat + (z / R) * (180 / Math.PI),
    lon: ORIGIN.lon + (x / (R * Math.cos(rad(ORIGIN.lat)))) * (180 / Math.PI),
  };
}
export const keyOf = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;

/** Player spawn on Jashimuddin Avenue corridor (digitized from road_network.png, pixel 744,950). */
export const SPAWN = { x: -444.9, z: 86.4, heading: Math.PI };
