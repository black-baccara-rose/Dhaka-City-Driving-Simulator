import { useState } from 'react';
import { useGameStore, type Quality } from '../stores/useGameStore';
import { sound } from '../systems/sound';
import { playerRef } from '../systems/playerRef';
import ThemeSong, { THEME_URL } from './ThemeSong';

const CAR_COLORS = ['#c62828', '#1565c0', '#e8e8e8', '#20242a', '#1e7a34', '#d8b93a', '#6a1b9a', '#ef6c00'];
const CAR_NAMES: Record<string, string> = {
  '#c62828': 'Toyota Axio Style Sedan', '#1565c0': 'Premio Style Sedan', '#e8e8e8': 'Allion Style Sedan',
  '#20242a': 'Midnight Black Sedan', '#1e7a34': 'Dhaka Green Sedan', '#d8b93a': 'Taxi Yellow Sedan',
  '#6a1b9a': 'Royal Purple Sedan', '#ef6c00': 'Sunset Orange Sedan',
};

function SettingsBody() {
  const s = useGameStore();
  const set = s.set;
  return (
    <div>
      <label className="row">Graphics quality</label>
      <div className="seg">
        {(['low', 'medium', 'high'] as Quality[]).map((q) => (
          <button key={q} className={s.quality === q ? 'sel' : ''} onClick={() => set({ quality: q })}>
            {q === 'low' ? 'Low · 30fps' : q === 'medium' ? 'Medium' : 'High'}</button>
        ))}
      </div>
      <label className="row">Traffic density <b>{s.trafficDensity} vehicles</b></label>
      <input type="range" min={0} max={80} step={2} value={s.trafficDensity}
        onChange={(e) => set({ trafficDensity: Number(e.target.value) })} />
      <label className="row">Render distance <b>{Math.round(s.renderDistance)} m</b></label>
      <input type="range" min={600} max={2600} step={200} value={s.renderDistance}
        onChange={(e) => set({ renderDistance: Number(e.target.value) })} />
      <label className="row">Car damage <b>{s.damageEnabled ? 'ON' : 'OFF'}</b></label>
      <div className="seg">
        <button className={s.damageEnabled ? 'sel' : ''} onClick={() => set({ damageEnabled: true })}>On — crashes damage the car</button>
        <button className={!s.damageEnabled ? 'sel' : ''} onClick={() => { playerRef.damage = 0; set({ damageEnabled: false, damage: 0 }); }}>Off — no damage</button>
      </div>
      <p className="note" style={{ marginTop: -6 }}>When damage is on, hard crashes bend the car (smoke, power loss, steering shake). At <b>100% damage the car is wrecked</b> — engine off, and the tow truck takes you to a pump to repair (watch the red blinking dot on the minimap). Park at a fuel pump (blue F on the minimap) to refuel <i>and</i> repair.</p>
      <label className="row">Transmission <b>{s.transmission === 'auto' ? 'Auto 4AT' : 'Manual 4MT'}</b></label>
      <div className="seg">
        <button className={s.transmission === 'auto' ? 'sel' : ''} onClick={() => set({ transmission: 'auto' })}>Auto — shifts itself</button>
        <button className={s.transmission === 'manual' ? 'sel' : ''} onClick={() => set({ transmission: 'manual' })}>Manual — E/Q shift</button>
      </div>
      <p className="note" style={{ marginTop: -6 }}>4-speed gearbox (gears 1–4, each with its own top speed). Manual: <span className="kbd">E</span> shift up, <span className="kbd">Q</span> shift down, or use the mouse wheel / touch +− buttons. Shifting in Auto takes manual control; switch back here any time.</p>
      <label className="row">Theme song (main menu) <b>{s.themeSong ? 'ON' : 'OFF'}</b></label>
      <div className="seg">
        <button className={s.themeSong ? 'sel' : ''} onClick={() => set({ themeSong: true })}>On — YouTube theme in menu</button>
        <button className={!s.themeSong ? 'sel' : ''} onClick={() => set({ themeSong: false })}>Off</button>
      </div>
      <label className="row">Sound volume <b>{Math.round(s.volume * 100)}%</b></label>
      <input type="range" min={0} max={1} step={0.05} value={s.volume}
        onChange={(e) => { const v = Number(e.target.value); set({ volume: v }); sound.setVolume(v); }} />
      <label className="row">Camera sensitivity <b>{s.cameraSensitivity.toFixed(1)}×</b></label>
      <input type="range" min={0.4} max={2.2} step={0.1} value={s.cameraSensitivity}
        onChange={(e) => set({ cameraSensitivity: Number(e.target.value) })} />
      <p className="note">Shadow quality follows graphics quality. Low mode targets smooth 30 FPS on integrated graphics (1280×720 default).</p>
    </div>
  );
}

export function MainMenu({ mapSource }: { mapSource: string }) {
  const [tab, setTab] = useState<'main' | 'vehicle' | 'map' | 'settings' | 'credits'>('main');
  const s = useGameStore();
  const start = () => {
    sound.start(); sound.setVolume(s.volume);
    if (playerRef.fuel <= 0 || playerRef.damage >= 100) playerRef.resetRequested = true;
    s.set({ screen: 'playing', gear: 'N' });
  };
  return (
    <div className="overlay">
      <div className="panel">
        <div><span className="flagdot" /><span style={{ fontWeight: 800, letterSpacing: 2, color: '#9fe3ae' }}>BANGLADESH · DHAKA</span></div>
        <h1 className="title" style={{ marginTop: 8 }}>DHAKA CITY<br /><em>DRIVING SIMULATOR</em></h1>
        <p className="subtitle">Open-world driving through <b>Uttara</b> — Sectors 4, 6, 7, 9, 11, 13 &amp; 14, Jashimuddin Avenue and Sonargaon Janapath. Real street layout from OpenStreetMap.</p>

        {tab === 'main' && (
          <>
            <button className="btn primary" onClick={start}>▶ Start Driving</button>
            <button className="btn" onClick={() => setTab('vehicle')}>🚗 Vehicle Selection</button>
            <button className="btn" onClick={() => setTab('map')}>🗺️ Map Selection</button>
            <button className="btn" onClick={() => setTab('settings')}>⚙️ Settings</button>
            <button className="btn ghost" onClick={() => setTab('credits')}>ℹ️ Credits &amp; Controls</button>
            <ThemeSong />
            <div className="controls-grid">
              <span><span className="kbd">W</span><span className="kbd">A</span><span className="kbd">S</span><span className="kbd">D</span></span><span>Drive / steer / brake-reverse</span>
              <span><span className="kbd">Space</span></span><span>Handbrake</span>
              <span><span className="kbd">E</span><span className="kbd">Q</span></span><span>Gear up / down (also mouse wheel)</span>
              <span><span className="kbd">C</span></span><span>Cockpit ⇄ chase camera</span>
              <span><span className="kbd">H</span> <span className="kbd">R</span> <span className="kbd">Esc</span></span><span>Horn · reset car · pause</span>
            </div>
            <p className="note">Current vehicle: <b>{s.carName}</b> · Map: Uttara ({mapSource})</p>
          </>
        )}

        {tab === 'vehicle' && (
          <>
            <h2 className="sec">Vehicle Selection</h2>
            <div className="card active">
              <b>{s.carName}</b>
              <div style={{ fontSize: 13, color: '#bcd8bf', marginTop: 4 }}>1.5L sedan · 4-speed Auto/Manual · top speed 120 km/h (gear 4)</div>
              <div className="swatches">
                {CAR_COLORS.map((c) => (
                  <button key={c} className={`sw ${s.carColor === c ? 'sel' : ''}`} style={{ background: c }}
                    onClick={() => s.set({ carColor: c, carName: CAR_NAMES[c] })} title={CAR_NAMES[c]} />
                ))}
              </div>
              <div style={{ fontSize: 13 }}>{s.carName} — Dhaka registration style plate</div>
            </div>
            <button className="btn small" onClick={() => setTab('main')}>← Back</button>
            <button className="btn small primary" onClick={start}>▶ Start Driving</button>
          </>
        )}

        {tab === 'map' && (
          <>
            <h2 className="sec">Map Selection</h2>
            <div className="card active">
              <b>🗺️ Uttara, Dhaka — OpenStreetMap</b>
              <div style={{ fontSize: 13, color: '#bcd8bf', marginTop: 5, lineHeight: 1.6 }}>
                Sectors 4 · 6 · 7 · 9 · 11 · 13 · 14<br />Jashimuddin Avenue · Sonargaon Janapath<br />
                <span style={{ fontSize: 12 }}>Source: {mapSource}</span>
              </div>
            </div>
            <div className="card disabled"><b>Gulshan / Banani</b> — planned (Phase 2)</div>
            <div className="card disabled"><b>Mirpur</b> — planned (Phase 2)</div>
            <p className="note">Roads are laid out exactly as in the supplied <b>road_network.png</b> — the image was digitized into vector roads (<span className="kbd">scripts/digitize-road-network.py</span>): sector grids, Jashimuddin Avenue and the Sonargaon Janapath curve included. You can later replace it with exact OpenStreetMap geometry via <span className="kbd">npm run extract:uttara</span> on a machine with Overpass access.</p>
            <button className="btn small" onClick={() => setTab('main')}>← Back</button>
            <button className="btn small primary" onClick={start}>▶ Start Driving</button>
          </>
        )}

        {tab === 'settings' && (
          <>
            <h2 className="sec">Settings</h2>
            <SettingsBody />
            <button className="btn small" onClick={() => setTab('main')}>← Back</button>
            <button className="btn small primary" onClick={start}>▶ Start Driving</button>
          </>
        )}

        {tab === 'credits' && (
          <>
            <h2 className="sec">Credits</h2>
            <p className="note" style={{ fontSize: 13.5 }}>
              <b>Dhaka City Driving Simulator</b> — built with React 19, TypeScript, Three.js (React Three Fiber) and Rapier physics.<br /><br />
              Made by <a href="https://mdhh-group.netlify.app/" target="_blank" rel="noreferrer"><b>MDHH GROUP</b></a> — AI-Powered Creative Studio, Dhaka.<br /><br />
              Main-menu theme song: <b>Tokyo Ronin – Japanese Underground Boom Bap</b> (MP3 in public/maps/uttara) — <a href={THEME_URL} target="_blank" rel="noreferrer">open file ↗</a> (toggle it in Settings).<br /><br />
              Road layout digitized from the supplied <b>road_network.png</b> (Uttara road network) with <span className="kbd">scripts/digitize-road-network.py</span>. Exact OpenStreetMap geometry can be regenerated any time with <span className="kbd">scripts/extract-uttara.mjs</span> (© OpenStreetMap contributors, ODbL 1.0).<br /><br />
              Traffic includes cars, buses, CNG auto-rickshaws, cycle rickshaws and motorcycles. Traffic lights cycle NS/EW every 30 seconds.
            </p>
            <button className="btn small" onClick={() => setTab('main')}>← Back</button>
          </>
        )}
        <div className="madeby">
          Made by <a href="https://mdhh-group.netlify.app/" target="_blank" rel="noreferrer">MDHH GROUP</a> 🇧🇩
          <div style={{ fontSize: 11, marginTop: 3 }}>AI-Powered Creative Studio · Dhaka → Worldwide</div>
        </div>
      </div>
    </div>
  );
}

export function PauseMenu({ mapSource }: { mapSource: string }) {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const s = useGameStore();
  return (
    <div className="overlay" style={{ justifyContent: 'center', background: 'rgba(3,16,11,.72)' }}>
      <div className="panel center" style={{ marginLeft: 0 }}>
        <h2 className="sec">⏸ Paused</h2>
        {tab === 'main' ? (
          <>
            <button className="btn primary" onClick={() => s.set({ screen: 'playing' })}>▶ Resume Driving</button>
            <button className="btn" onClick={() => s.set({ cameraMode: s.cameraMode === 'first' ? 'third' : 'first' })}>
              🎥 Camera: {s.cameraMode === 'first' ? 'Cockpit view' : 'Chase view'} (C)
            </button>
            <button className="btn" onClick={() => { playerRef.resetRequested = true; s.set({ screen: 'playing' }); }}>↺ Reset Vehicle (refuels)</button>
            <button className="btn" onClick={() => setTab('settings')}>⚙️ Settings</button>
            <button className="btn ghost" onClick={() => s.set({ screen: 'menu' })}>🏠 Quit to Main Menu</button>
            <p className="note">Map: Uttara, Dhaka — {mapSource}<br />© OpenStreetMap contributors · ODbL 1.0<br />Made by <a href="https://mdhh-group.netlify.app/" target="_blank" rel="noreferrer">MDHH GROUP</a> 🇧🇩</p>
          </>
        ) : (
          <>
            <h2 className="sec">Settings</h2>
            <SettingsBody />
            <button className="btn small" onClick={() => setTab('main')}>← Back</button>
            <button className="btn small primary" onClick={() => s.set({ screen: 'playing' })}>▶ Resume</button>
          </>
        )}
      </div>
    </div>
  );
}
