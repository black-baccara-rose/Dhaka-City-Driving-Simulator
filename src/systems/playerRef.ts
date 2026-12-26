import * as THREE from 'three';
/** Mutable per-frame state shared between the 3D loop, HUD and minimap (no React re-renders). */
export const playerRef = {
  pos: new THREE.Vector3(0, 0, 46),
  heading: Math.PI, // facing -z (north)
  speed: 0, // m/s, signed
  steer: 0,
  braking: false,
  throttle: 0,
  resetRequested: false,
  fuel: 100,
  fps: 60,
  frameCount: 0,
};
export interface TrafficDot { x: number; z: number; heading: number; }
export const trafficDots: TrafficDot[] = [];
