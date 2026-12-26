import { useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import type { UttaraNetwork } from './maps/types';
import { loadUttaraNetwork } from './maps/loadNetwork';
import Scene from './components/Scene';
import HUD from './ui/HUD';
import { MainMenu, PauseMenu } from './ui/Menus';
import { useGameStore } from './stores/useGameStore';
import { installKeyboard } from './systems/input';
import { playerRef } from './systems/playerRef';
import { sound } from './systems/sound';

export default function App() {
  const [network, setNetwork] = useState<UttaraNetwork | null>(null);
  const screen = useGameStore((s) => s.screen);
  const quality = useGameStore((s) => s.quality);
  const set = useGameStore((s) => s.set);

  useEffect(() => {
    let alive = true;
    loadUttaraNetwork().then((n) => { if (alive) setNetwork(n); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const cleanup = installKeyboard();
    const onKey = (e: KeyboardEvent) => {
      const st = useGameStore.getState();
      if (e.code === 'Escape') {
        if (st.screen === 'playing') st.set({ screen: 'paused' });
        else if (st.screen === 'paused') st.set({ screen: 'playing' });
      }
      if (e.code === 'KeyC' && st.screen === 'playing') {
        st.set({ cameraMode: st.cameraMode === 'first' ? 'third' : 'first' });
      }
      if (e.code === 'KeyR' && st.screen === 'playing') playerRef.resetRequested = true;
      if (e.code === 'KeyH' && st.screen === 'playing') sound.horn();
    };
    window.addEventListener('keydown', onKey);
    return () => { cleanup(); window.removeEventListener('keydown', onKey); };
  }, []);

  if (!network) {
    return (
      <div className="splash">
        <div className="spin" />
        <div style={{ fontSize: 18, fontWeight: 700 }}>Loading Uttara, Dhaka…</div>
        <div style={{ color: '#9fc4a8', fontSize: 13 }}>Building roads, buildings and traffic from OpenStreetMap data</div>
      </div>
    );
  }

  const dpr: [number, number] = quality === 'low' ? [1, 1] : quality === 'medium' ? [1, 1.5] : [1, 2];
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <Canvas
        key={quality}
        shadows
        dpr={dpr}
        gl={{ antialias: quality !== 'low', powerPreference: 'high-performance' }}
        camera={{ fov: 62, near: 0.1, far: 5000, position: [-60, 200, 480] }}
      >
        <Scene network={network} />
      </Canvas>
      {(screen === 'playing' || screen === 'paused') && <HUD network={network} />}
      {screen === 'menu' && <MainMenu mapSource={network.source} />}
      {screen === 'paused' && <PauseMenu mapSource={network.source} />}
      <div style={{ position: 'absolute', right: 12, bottom: 6, zIndex: 5, fontSize: 11, color: 'rgba(230,245,232,.75)', pointerEvents: 'none' }}>
        Map data © OpenStreetMap contributors · ODbL 1.0
      </div>
    </div>
  );
}
