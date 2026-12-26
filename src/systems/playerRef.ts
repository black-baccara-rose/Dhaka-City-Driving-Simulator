import * as THREE from 'three';
import { SPAWN } from '../utils/geo';
/** Mutable per-frame state shared between the 3D loop, HUD and minimap (no React re-renders). */
export const playerRef = {
  pos: new THREE.Vector3(SPAWN.x, 0, SPAWN.z),
  heading: SPAWN.heading, // facing -z (north, up Jashimuddin Avenue)
  speed: 0, // m/s, signed
  steer: 0,
  braking: false,
  throttle: 0,
  resetRequested: false,
  fuel: 100,
  damage: 0, // 0..100
  refuelling: false,
  towed: false, // true while the tow truck is moving the car
  tollTimer: 0, // seconds remaining at a toll-plaza barrier (0 = none)
  gear: 1, // current forward gear 1..4
  gearShiftRequest: 0, // +1 shift up / -1 shift down, consumed by PlayerCar each frame
  rpm: 0.08, // 0..1 normalised engine revs (derived from gear + speed)
  distanceM: 0, // odometer
  topSpeedKmh: 0,
  towTruck: { x: 0, z: 0, active: false }, // live tow-truck position, drawn as a blinking red dot on the minimap
  fps: 60,
  frameCount: 0,
};
export interface TrafficDot { x: number; z: number; heading: number; }
export const trafficDots: TrafficDot[] = [];
/** Police patrol dots (drawn blue on the minimap, collidable like traffic). */
export const policeDots: TrafficDot[] = [];
