import type { UttaraNetwork } from '../maps/types';
import { SPAWN } from '../utils/geo';

export interface FuelStation {
  x: number; z: number;
  /** road direction angle (local +Z of the station group runs along the road) */
  ry: number;
  /** +1 station is on the right side of the road direction, -1 on the left */
  side: number;
}

const cache = new WeakMap<UttaraNetwork, FuelStation[]>();

/**
 * Pick fuel-station plots beside real roads near a spread of anchor points,
 * clear of buildings and of each other. Deterministic for a given network.
 */
export function getFuelStations(network: UttaraNetwork): FuelStation[] {
  const hit = cache.get(network);
  if (hit) return hit;

  const anchors: [number, number][] = [
    [SPAWN.x + 120, SPAWN.z - 180],
    [SPAWN.x - 700, SPAWN.z - 520],
    [SPAWN.x + 650, SPAWN.z - 680],
    [SPAWN.x - 820, SPAWN.z + 720],
    [SPAWN.x + 820, SPAWN.z + 560],
    [-1500, -1500],
    [1250, 1250],
    [-1750, 650],
    [1700, -1250],
  ];

  const stations: FuelStation[] = [];
  const b = network.bounds;
  const clearOfBuildings = (x: number, z: number) =>
    network.buildings.every((bd) => Math.hypot(bd.x - x, bd.z - z) > 38);

  for (const [ax, az] of anchors) {
    const scored = network.edges
      .map((e) => ({ e, d: Math.hypot((e.ax + e.bx) / 2 - ax, (e.az + e.bz) / 2 - az) }))
      .filter((s) => s.d < 900)
      .sort((p, q) => p.d - q.d)
      .slice(0, 260);
    let placed = false;
    for (const { e } of scored) {
      if (placed) break;
      const dx = e.bx - e.ax, dz = e.bz - e.az;
      const len = Math.hypot(dx, dz);
      if (len < 26) continue;
      const ux = dx / len, uz = dz / len;
      const rx = -uz, rz = ux;
      const mx = (e.ax + e.bx) / 2, mz = (e.az + e.bz) / 2;
      const ry = Math.atan2(dx, dz);
      // try the side with more clearance first
      const sides = [1, -1].sort((s1, s2) => {
        const c = (sd: number) => {
          const cx = mx + rx * sd * (e.width / 2 + 11), cz = mz + rz * sd * (e.width / 2 + 11);
          let m = Infinity;
          for (const bd of network.buildings) m = Math.min(m, Math.hypot(bd.x - cx, bd.z - cz));
          return m;
        };
        return c(s2) - c(s1);
      });
      for (const side of sides) {
        const x = mx + rx * side * (e.width / 2 + 11);
        const z = mz + rz * side * (e.width / 2 + 11);
        if (x < b.minX + 60 || x > b.maxX - 60 || z < b.minZ + 60 || z > b.maxZ - 60) continue;
        if (stations.some((o) => Math.hypot(o.x - x, o.z - z) < 380)) continue;
        if (!clearOfBuildings(x, z)) continue;
        stations.push({ x, z, ry, side });
        placed = true;
        break;
      }
    }
  }

  cache.set(network, stations);
  return stations;
}
