import type { UttaraNetwork } from '../maps/types';
import { useGameStore } from '../stores/useGameStore';
import { playerRef } from '../systems/playerRef';
import { setTouchKey } from '../systems/input';
import Minimap from './Minimap';

function hold(code: string) {
  return {
    onPointerDown: (e: any) => { e.preventDefault(); setTouchKey(code, true); },
    onPointerUp: () => setTouchKey(code, false),
    onPointerLeave: () => setTouchKey(code, false),
    onPointerCancel: () => setTouchKey(code, false),
    onContextMenu: (e: any) => e.preventDefault(),
  };
}

const shift = (dir: number) => (e: any) => { e.preventDefault(); playerRef.gearShiftRequest += dir; };

export default function HUD({ network }: { network: UttaraNetwork }) {
  const speed = useGameStore((s) => s.speedKmh);
  const gear = useGameStore((s) => s.gear);
  const rpm = useGameStore((s) => s.rpm);
  const transmission = useGameStore((s) => s.transmission);
  const fuel = useGameStore((s) => s.fuel);
  const damage = useGameStore((s) => s.damage);
  const damageEnabled = useGameStore((s) => s.damageEnabled);
  const refuelling = useGameStore((s) => s.refuelling);
  const towed = useGameStore((s) => s.towed);
  const towEta = useGameStore((s) => s.towEta);
  const tollSec = useGameStore((s) => s.tollSec);
  const fps = useGameStore((s) => s.fps);
  const cam = useGameStore((s) => s.cameraMode);
  const odo = useGameStore((s) => s.odometerKm);
  const topSpeed = useGameStore((s) => s.topSpeedKmh);
  const set = useGameStore((s) => s.set);
  const wrecked = damageEnabled && damage >= 100;
  const stranded = (fuel === 0 || wrecked) && !refuelling;
  const angle = -120 + Math.min(240, (speed / 140) * 240);
  const shiftNow = rpm >= 88 && gear !== 'R' && gear !== 'N' && gear !== '4';

  return (
    <div className="hud">
      <div className="topbar">
        <Minimap network={network} />
      </div>
      <div className="topright">
        <div className="chip" title="Frames per second">{fps} FPS</div>
        <button className="chip" title="Transmission — click to toggle Auto/Manual (E/Q or mouse wheel shifts in manual)"
          onClick={() => set({ transmission: transmission === 'auto' ? 'manual' : 'auto' })}>
          ⚙️ {transmission === 'auto' ? 'Auto 4AT' : 'Manual 4MT'} <span className="kbd">E/Q</span>
        </button>
        <div className="chip" title="Camera mode (C)">{cam === 'first' ? '🚗 Cockpit' : '🎥 Chase'} <span className="kbd">C</span></div>
        <button className="chip" onClick={() => { playerRef.resetRequested = true; }} title="Reset vehicle (R)">↺ Reset</button>
        <button className="chip" onClick={() => set({ screen: 'paused' })} title="Pause (Esc)">⏸</button>
      </div>

      <div className="touch left">
        <button className="tbtn" {...hold('KeyA')}>◀</button>
        <button className="tbtn" {...hold('KeyD')}>▶</button>
      </div>
      <div className="touch right">
        <button className="tbtn gearbtn" title="Shift down (Q)" onPointerDown={shift(-1)}>−</button>
        <button className="tbtn gearbtn" title="Shift up (E)" onPointerDown={shift(1)}>+</button>
        <button className="tbtn" {...hold('Space')}>≡</button>
        <button className="tbtn" style={{ background: 'rgba(160,30,40,.55)' }} {...hold('KeyS')}>▼</button>
        <button className="tbtn" style={{ background: 'rgba(0,106,78,.55)' }} {...hold('KeyW')}>▲</button>
      </div>

      <div className="help-hint">
        <span className="kbd">W</span> drive · <span className="kbd">S</span> brake/reverse · <span className="kbd">A</span><span className="kbd">D</span> steer · <span className="kbd">E</span>/<span className="kbd">Q</span> gear up/down · <span className="kbd">Space</span> handbrake · <span className="kbd">C</span> camera · <span className="kbd">H</span> horn · <span className="kbd">R</span> reset · <span className="kbd">Esc</span> pause
      </div>

      <div className="speedo">
        {(stranded || towed) && (
          <div className={`towbox${towed ? ' towing' : ''}`} title="Tow rescue status">
            <div className="towbox-title">{towed ? '🚛 TOWING TO FUEL PUMP…' : '🚛 TOW TRUCK COMING'}</div>
            {!towed && <div className="towbox-eta">{towEta > 0 ? `${towEta}s` : '···'}</div>}
            <div className="towbox-sub">{towed ? 'Free rescue — hold on!' : fuel === 0 ? '⛔ Fuel empty — engine off' : '💥 Car wrecked — 100% damage'}</div>
          </div>
        )}
        {tollSec > 0 && (
          <div className="towbox tollbox" title="Toll plaza on the overbridge ramps">
            <div className="towbox-title">🛂 TOLL PLAZA</div>
            <div className="towbox-eta">{tollSec}s</div>
            <div className="towbox-sub">Waiting — barrier opening…</div>
          </div>
        )}
        <svg width="210" height="118" viewBox="0 0 210 118">
          <path d="M25 105 A82 82 0 0 1 185 105" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="10" strokeLinecap="round" />
          <path d="M25 105 A82 82 0 0 1 185 105" fill="none" stroke="#2fbf71" strokeWidth="10" strokeLinecap="round"
            strokeDasharray={`${Math.min(1, speed / 140) * 258} 258`} />
          <g transform={`rotate(${angle} 105 105)`}>
            <line x1="105" y1="105" x2="105" y2="38" stroke="#f42a41" strokeWidth="4" strokeLinecap="round" />
          </g>
          <circle cx="105" cy="105" r="8" fill="#12241a" stroke="#7dd598" strokeWidth="2" />
        </svg>
        <div className="num">{speed}</div>
        <div className="unit">KM/H</div>
        <div className="gearbox" title={transmission === 'auto' ? 'Automatic gearbox — press E/Q to take manual control' : 'Manual gearbox — E / mouse-wheel up, Q down'}>
          {(['N', 'R', '1', '2', '3', '4'] as const).map((g) => (
            <div key={g} className={`gear ${gear === g ? 'on' + (g === 'R' ? ' rev' : '') + (shiftNow && g === gear ? ' shift' : '') : ''}`}>{g}</div>
          ))}
        </div>
        <div className="rpmbar" title="Engine revs — flashes when you should shift up">
          <div style={{ width: `${rpm}%`, background: rpm >= 88 ? '#f42a41' : rpm >= 68 ? '#e8b93a' : '#2fbf71' }} />
        </div>
        <div className="rpmlabel">RPM {rpm}%{shiftNow ? ' — SHIFT UP! ⬆' : ''}</div>
        <div className="fuelbar"><div style={{ width: `${fuel}%` }} /></div>
        <div className="fuellabel" style={(fuel === 0 || wrecked) && !towed ? { color: '#ff9d5c' } : undefined}>{towed ? '🚛 TOWING TO NEAREST FUEL PUMP…' : refuelling ? '⛽ REFUELLING + REPAIRING…' : fuel === 0 ? <>⛔ ENGINE OFF — FUEL EMPTY! 🚛 Tow truck arriving in ~{towEta > 0 ? `${towEta}s` : 'a few moments'}…</> : wrecked ? <>💥 WRECKED! Engine off — tow truck coming 🚛</> : <>⛽ FUEL {fuel}%</>}</div>
        {damageEnabled && (
          <>
            <div className="fuelbar" title="Car damage">
              <div style={{ width: `${damage}%`, background: damage > 60 ? '#e53935' : damage > 30 ? '#fb8c00' : '#7dd598' }} />
            </div>
            <div className="fuellabel" style={{ color: damage > 60 ? '#ff8b99' : undefined }}>
              🔧 DAMAGE {damage}%{damage >= 100 ? ' — 💥 WRECKED! tow truck coming, repair at pump' : damage > 60 ? ' — HEAVY! visit a fuel pump ⛽' : damage > 25 ? ' — smoke! repair at fuel pump' : ''}
            </div>
          </>
        )}
        <div className="fuellabel" title="Session statistics">🧭 TRIP {odo.toFixed(1)} km · 🏁 TOP {topSpeed} km/h</div>
      </div>
    </div>
  );
}
