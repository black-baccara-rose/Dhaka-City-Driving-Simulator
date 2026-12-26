import { create } from 'zustand';

export type Screen = 'menu' | 'playing' | 'paused';
export type CameraMode = 'third' | 'first';
export type Quality = 'low' | 'medium' | 'high';

interface GameState {
  screen: Screen;
  cameraMode: CameraMode;
  quality: Quality;
  trafficDensity: number; // 0..80 vehicles
  volume: number; // 0..1
  cameraSensitivity: number; // 0.5..2
  renderDistance: number; // metres
  minimapZoom: number;
  carColor: string;
  carName: string;
  speedKmh: number;
  gear: string; // 'N', 'R', '1'..'4'
  rpm: number; // 0..100 engine revs, follows the current gear
  transmission: 'auto' | 'manual';
  themeSong: boolean; // main-menu YouTube theme song enabled
  odometerKm: number; // session distance driven
  topSpeedKmh: number; // session top speed
  fuel: number;
  damageEnabled: boolean;
  damage: number; // 0..100
  refuelling: boolean;
  towed: boolean;
  towEta: number; // seconds until the tow truck reaches the car (0 = none en route)
  tollSec: number; // seconds remaining at the toll plaza (0 = none)
  fps: number;
  mapName: string;
  set: (p: Partial<GameState>) => void;
}

export const useGameStore = create<GameState>((set) => ({
  screen: 'menu',
  cameraMode: 'third',
  quality: 'medium',
  trafficDensity: 42,
  volume: 0.7,
  cameraSensitivity: 1,
  renderDistance: 1400,
  minimapZoom: 1,
  carColor: '#c62828',
  carName: 'Toyota Axio Style Sedan',
  speedKmh: 0,
  gear: 'N',
  rpm: 8,
  transmission: 'auto',
  themeSong: true,
  odometerKm: 0,
  topSpeedKmh: 0,
  fuel: 100,
  damageEnabled: true,
  damage: 0,
  refuelling: false,
  towed: false,
  towEta: 0,
  tollSec: 0,
  fps: 60,
  mapName: 'Uttara, Dhaka (OSM pipeline)',
  set: (p) => set(p),
}));
