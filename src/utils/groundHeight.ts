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
  // Tiered selection: edges near the vehicle's current level (dy <= 2.8 m)
  // always win over edges on another level (deck above / ground below),
  // however close the other level's centreline is. Only when nothing is
  // near the current level (e.g. after a fall) do we fall back to the
  // closest-height edge overall. This keeps a car under the bridge glued
  // to the ground road even when corner-cutting far from its centreline.
  let bestScore = Infinity, bestY = curY;
  for (const e of net.edges) {
    if (x < Math.min(e.ax, e.bx) - 26 || x > Math.max(e.ax, e.bx) + 26) continue;
    if (z < Math.min(e.az, e.bz) - 26 || z > Math.max(e.az, e.bz) + 26) continue;
    const dx = e.bx - e.ax, dz = e.bz - e.az;
    const len2 = dx * dx + dz * dz || 1e-6;
    let t = ((x - e.ax) * dx + (z - e.az) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(x - (e.ax + dx * t), z - (e.az + dz * t));
    if (dist > 26) continue;
    const y = e.yA + (e.yB - e.yA) * t;
    const align = Math.abs((dx * fx + dz * fz) / Math.sqrt(len2));
    const dy = Math.abs(y - curY);
    const score = dist + (1 - align) * 7 + (dy <= 1 ? dy * 0.35 : 3 + (dy - 1) * 5);
    if (dy <= 2.8 && score < bestScore) { bestScore = score; bestY = y; }
  }
  // No edge near the current level in range (wide junction plaza, off-road
  // wandering): stay at the current level instead of snapping to whichever
  // other level's centreline happens to pass nearest (e.g. the deck above).
  return bestScore < Infinity ? bestY : curY;
}

/** Slope angle (rad) of the road under the vehicle, positive when climbing.
 * Taken from the best-matching road edge (same scoring as groundHeightAt)
 * so it follows the ramp's own grade smoothly instead of jittering between
 * overlapping edges sampled ahead/behind the car. */
export function groundSlopeAt(net: UttaraNetwork, x: number, z: number, heading: number, curY: number): number {
  const fx = Math.sin(heading), fz = Math.cos(heading);
  let bestScore = Infinity, slope = 0;
  for (const e of net.edges) {
    if (x < Math.min(e.ax, e.bx) - 26 || x > Math.max(e.ax, e.bx) + 26) continue;
    if (z < Math.min(e.az, e.bz) - 26 || z > Math.max(e.az, e.bz) + 26) continue;
    const dx = e.bx - e.ax, dz = e.bz - e.az;
    const len2 = dx * dx + dz * dz || 1e-6;
    let t = ((x - e.ax) * dx + (z - e.az) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(x - (e.ax + dx * t), z - (e.az + dz * t));
    if (dist > 26) continue;
    const y = e.yA + (e.yB - e.yA) * t;
    const len = Math.sqrt(len2);
    const align = Math.abs((dx * fx + dz * fz) / len);
    const dy = Math.abs(y - curY);
    const score = dist + (1 - align) * 7 + (dy <= 1 ? dy * 0.35 : 3 + (dy - 1) * 5);
    const dirS = (dx * fx + dz * fz) / len; // +1 heading a->b, -1 against
    const s = Math.atan2((e.yB - e.yA) * dirS, len);
    if (dy <= 2.8 && score < bestScore) { bestScore = score; slope = s; }
  }
  return Math.max(-0.3, Math.min(0.3, slope));
}
