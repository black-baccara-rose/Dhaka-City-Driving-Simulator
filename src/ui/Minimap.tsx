import { useEffect, useMemo, useRef, useState } from 'react';
import type { UttaraNetwork } from '../maps/types';
import { playerRef, trafficDots, policeDots } from '../systems/playerRef';
import { useGameStore } from '../stores/useGameStore';
import { getFuelStations } from '../components/fuelStationData';

export default function Minimap({ network }: { network: UttaraNetwork }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fullRef = useRef<HTMLCanvasElement>(null);
  const [roadName, setRoadName] = useState('Uttara');
  const [open, setOpen] = useState(false);
  const zoom = useGameStore((s) => s.minimapZoom);
  const set = useGameStore((s) => s.set);
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const fuelStations = useMemo(() => getFuelStations(network), [network]);
  const lastName = useRef(0);
  // full-map view: centre (world m) + metres across the canvas
  const viewRef = useRef({ cx: 0, cz: 0, view: 4600 });
  const bounds = useMemo(() => network.bounds, [network]);

  const openFull = () => {
    const b = bounds;
    viewRef.current = {
      cx: (b.minX + b.maxX) / 2,
      cz: (b.minZ + b.maxZ) / 2,
      view: Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 1.06,
    };
    setOpen(true);
  };

  useEffect(() => {
    let raf = 0;
    const drawMap = (g: CanvasRenderingContext2D, W: number, H: number, cx: number, cz: number, view: number) => {
      const p = playerRef;
      const s = W / view;
      const X = (x: number) => W / 2 + (x - cx) * s;
      const Y = (z: number) => H / 2 + (z - cz) * s;
      g.fillStyle = '#22392b'; g.fillRect(0, 0, W, H);
      // blocks tint
      g.fillStyle = '#2c4a36';
      for (const b of network.buildings) {
        const x = X(b.x - b.w / 2), y = Y(b.z - b.d / 2);
        if (x + b.w * s < 0 || y + b.d * s < 0 || x > W || y > H) continue;
        g.fillRect(x, y, b.w * s, b.d * s);
      }
      // roads
      for (const e of network.edges) {
        g.strokeStyle = e.cls === 'deck' ? '#ffd54f' : e.cls === 'ramp' ? '#69d97a' : e.avenue ? '#d8d3b8' : '#9aa48f';
        g.lineWidth = Math.max(1, e.width * s * 0.8);
        g.beginPath(); g.moveTo(X(e.ax), Y(e.az)); g.lineTo(X(e.bx), Y(e.bz)); g.stroke();
      }
      // fuel stations
      for (const fs of fuelStations) {
        const fx = X(fs.x), fy = Y(fs.z);
        if (fx < -8 || fy < -8 || fx > W + 8 || fy > H + 8) continue;
        g.fillStyle = '#19b5e6';
        g.beginPath(); g.arc(fx, fy, 5, 0, 7); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 1.4; g.stroke();
        g.fillStyle = '#fff'; g.font = 'bold 7px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('F', fx, fy + 0.5);
      }
      // traffic
      g.fillStyle = '#ffb400';
      for (const t of trafficDots) { g.beginPath(); g.arc(X(t.x), Y(t.z), 2.6, 0, 7); g.fill(); }
      // police patrols: blue dots
      g.fillStyle = '#3d7bff';
      for (const t of policeDots) { g.beginPath(); g.arc(X(t.x), Y(t.z), 3.1, 0, 7); g.fill(); }
      // tow truck: big BLINKING RED dot while a rescue is en route / towing
      if (p.towTruck.active) {
        const tx = X(p.towTruck.x), ty = Y(p.towTruck.z);
        if (tx >= -16 && ty >= -16 && tx <= W + 16 && ty <= H + 16) {
          const blink = 0.3 + 0.7 * Math.abs(Math.sin(performance.now() / 270)); // ~2 Hz blink
          g.globalAlpha = blink * 0.75;
          g.strokeStyle = '#ff4d4d'; g.lineWidth = 2.5;
          g.beginPath(); g.arc(tx, ty, 10 + 3.5 * Math.sin(performance.now() / 270), 0, 7); g.stroke();
          g.globalAlpha = blink;
          g.fillStyle = '#ff1f1f';
          g.beginPath(); g.arc(tx, ty, 6.5, 0, 7); g.fill();
          g.globalAlpha = 1;
          g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
          g.fillStyle = '#fff'; g.font = 'bold 7px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText('T', tx, ty + 0.5);
        }
      }
      // player arrow
      g.save();
      g.translate(X(p.pos.x), Y(p.pos.z)); g.rotate(Math.PI - p.heading);
      g.fillStyle = '#f42a41';
      g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(-6, 7); g.closePath(); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.stroke();
      g.restore();
    };
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const p = playerRef;
      const cv = ref.current;
      if (cv) {
        const g = cv.getContext('2d');
        if (g) drawMap(g, cv.width, cv.height, p.pos.x, p.pos.z, 640 / zoomRef.current);
      }
      if (open) {
        const fv = fullRef.current;
        if (fv) {
          const g = fv.getContext('2d');
          if (g) drawMap(g, fv.width, fv.height, viewRef.current.cx, viewRef.current.cz, viewRef.current.view);
        }
      }
      // nearest road label (throttled)
      const now = performance.now();
      if (now - lastName.current > 400) {
        lastName.current = now;
        let best: string | null = null, bd = Infinity;
        for (const e of network.edges) {
          const dx = e.bx - e.ax, dz = e.bz - e.az, l2 = dx * dx + dz * dz || 1;
          let t = ((p.pos.x - e.ax) * dx + (p.pos.z - e.az) * dz) / l2;
          t = Math.max(0, Math.min(1, t));
          const d = Math.hypot(p.pos.x - (e.ax + t * dx), p.pos.z - (e.az + t * dz));
          if (d < bd) { bd = d; best = e.name; }
        }
        if (best) setRoadName(best);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [network, open, fuelStations]);

  // full-map interactions: Esc closes (capture phase, so the pause menu's
  // own Esc handler does not also fire), wheel zooms, drag pans.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    };
    window.addEventListener('keydown', onKey, true);
    const cv = fullRef.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      v.view = Math.min(9000, Math.max(180, v.view * Math.exp(e.deltaY * 0.0012)));
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    let drag: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const rect = cv.getBoundingClientRect();
      const scale = viewRef.current.view / rect.width; // metres per css px
      viewRef.current.cx -= (e.clientX - drag.x) * scale;
      viewRef.current.cz -= (e.clientY - drag.y) * scale;
      drag = { x: e.clientX, y: e.clientY };
    };
    const onUp = () => { drag = null; };
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      cv.removeEventListener('wheel', onWheel);
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
    };
  }, [open]);

  return (
    <>
      <div className="minimap-wrap" onClick={openFull} title="Click for full map">
        <canvas ref={ref} width={196} height={196} />
        <div className="roadname">📍 {roadName}</div>
        <div className="zoomrow">
          <button onClick={(e) => { e.stopPropagation(); set({ minimapZoom: Math.max(0.5, zoom - 0.5) }); }} title="Zoom out">−</button>
          <button onClick={(e) => { e.stopPropagation(); set({ minimapZoom: Math.min(4, zoom + 0.5) }); }} title="Zoom in">+</button>
        </div>
      </div>
      {open && (
        <div className="minimap-full" onClick={() => setOpen(false)}>
          <canvas
            ref={fullRef}
            width={920}
            height={920}
            onClick={(e) => e.stopPropagation()}
          />
          <button className="mf-close" onClick={() => setOpen(false)} title="Close map (Esc)">✕</button>
          <div className="mf-hint">🗺️ Uttara full map — drag to pan · scroll to zoom · Esc to close</div>
        </div>
      )}
    </>
  );
}
