export type SignalAxis = 'NS' | 'EW';
/** 30s cycle: NS green 12s, NS yellow 3s, EW green 12s, EW yellow 3s. */
export function signalGreenFor(axis: SignalAxis, timeSec: number): boolean {
  const t = ((timeSec % 30) + 30) % 30;
  if (axis === 'NS') return t < 12;
  return t >= 15 && t < 27;
}
export function signalState(axis: SignalAxis, timeSec: number): 'green' | 'yellow' | 'red' {
  const t = ((timeSec % 30) + 30) % 30;
  if (axis === 'NS') return t < 12 ? 'green' : t < 15 ? 'yellow' : 'red';
  return t >= 15 && t < 27 ? 'green' : t < 30 ? 'yellow' : 'red';
}
export const axisOf = (dx: number, dz: number): SignalAxis => (Math.abs(dx) > Math.abs(dz) ? 'EW' : 'NS');
