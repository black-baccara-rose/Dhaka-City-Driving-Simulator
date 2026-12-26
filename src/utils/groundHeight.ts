import type { UttaraNetwork } from '../maps/types';

/**
 * Height of the road surface at (x, z) for a vehicle with the given heading
 * and current height. Elevated deck edges (y=6) pass over ground roads, so
 * plain nearest-edge sampling would snap a car on the ground under the
 * bridge up onto the deck (and vice versa). Scoring therefore combines
 * distance to the segment, alignment with the vehicle's heading, and a
 * continuity penalty against the vehicle's current height — the car stays
 * on whichever level it is already on unless the road itself carries it
 * up/down a ramp.
 */
export function groundHeightAt(net: UttaraNetwork, x: number, z: number, heading: number, curY: number): number {
  const fx = Math.sin(heading), fz = Math.cos(heading);
  let bestScore = Infinity, bestY = curY;
  for (const e of net.edges) {
    if (x < Math.min(e.ax, e.bx) - 17 || x > Math.max(e.ax, e.bx) + 17) continue;
    if (z < Math.min(e.az, e.bz) - 17 || z > Math.max(e.az, e.bz) + 17) continue;
    const dx = e.bx - e.ax, dz = e.bz - e.az;
    const len2 = dx * dx + dz * dz || 1e-6;
    let t = ((x - e.ax) * dx + (z - e.az) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(x - (e.ax + dx * t), z - (e.az + dz * t));
    if (dist > 17) continue;
    const y = e.yA + (e.yB - e.yA) * t;
    const align = Math.abs((dx * fx + dz * fz) / Math.sqrt(len2));
    const dy = Math.abs(y - curY);
    const score = dist + (1 - align) * 7 + (dy > 3.2 ? 7 + dy : dy * 0.35);
    if (score < bestScore) { bestScore = score; bestY = y; }
  }
  return bestY;
}

/** Slope angle (rad) of the road under the vehicle, positive when climbing.
 * Taken from the best-matching road edge (same scoring as groundHeightAt)
 * so it follows the ramp's own grade smoothly instead of jittering between
 * overlapping edges sampled ahead/behind the car. */
export function groundSlopeAt(net: UttaraNetwork, x: number, z: number, heading: number, curY: number): number {
  const fx = Math.sin(heading), fz = Math.cos(heading);
  let bestScore = Infinity, slope = 0;
  for (const e of net.edges) {
    if (x < Math.min(e.ax, e.bx) - 17 || x > Math.max(e.ax, e.bx) + 17) continue;
    if (z < Math.min(e.az, e.bz) - 17 || z > Math.max(e.az, e.bz) + 17) continue;
    const dx = e.bx - e.ax, dz = e.bz - e.az;
    const len2 = dx * dx + dz * dz || 1e-6;
    let t = ((x - e.ax) * dx + (z - e.az) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(x - (e.ax + dx * t), z - (e.az + dz * t));
    if (dist > 17) continue;
    const y = e.yA + (e.yB - e.yA) * t;
    const len = Math.sqrt(len2);
    const align = Math.abs((dx * fx + dz * fz) / len);
    const dy = Math.abs(y - curY);
    const score = dist + (1 - align) * 7 + (dy > 3.2 ? 7 + dy : dy * 0.35);
    if (score < bestScore) {
      bestScore = score;
      const dirS = (dx * fx + dz * fz) / len; // +1 heading a->b, -1 against
      slope = Math.atan2((e.yB - e.yA) * dirS, len);
    }
  }
  return Math.max(-0.3, Math.min(0.3, slope));
}
