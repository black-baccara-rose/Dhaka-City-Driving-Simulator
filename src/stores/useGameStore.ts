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
  gear: 'P' | 'R' | 'N' | 'D';
  fuel: number;
  damageEnabled: boolean;
  damage: number; // 0..100
  refuelling: boolean;
  towed: boolean;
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
  gear: 'P',
  fuel: 100,
  damageEnabled: true,
  damage: 0,
  refuelling: false,
  towed: false,
  fps: 60,
  mapName: 'Uttara, Dhaka (OSM pipeline)',
  set: (p) => set(p),
}));
