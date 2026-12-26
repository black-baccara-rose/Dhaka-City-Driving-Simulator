import { useEffect, useMemo, useRef, useState } from 'react';
import type { UttaraNetwork } from '../maps/types';
import { playerRef, trafficDots } from '../systems/playerRef';
import { useGameStore } from '../stores/useGameStore';
import { getFuelStations } from '../components/fuelStationData';

export default function Minimap({ network }: { network: UttaraNetwork }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [roadName, setRoadName] = useState('Uttara');
  const zoom = useGameStore((s) => s.minimapZoom);
  const set = useGameStore((s) => s.set);
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const fuelStations = useMemo(() => getFuelStations(network), [network]);
  const lastName = useRef(0);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = ref.current; if (!cv) return;
      const g = cv.getContext('2d'); if (!g) return;
      const W = cv.width, H = cv.height;
      const p = playerRef;
      const view = 640 / zoomRef.current; // metres across
      const s = W / view;
      const X = (x: number) => W / 2 + (x - p.pos.x) * s;
      const Y = (z: number) => H / 2 + (z - p.pos.z) * s;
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
      g.translate(W / 2, H / 2); g.rotate(Math.PI - p.heading);
      g.fillStyle = '#f42a41';
      g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(-6, 7); g.closePath(); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.stroke();
      g.restore();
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
  }, [network]);

  return (
    <div className="minimap-wrap">
      <canvas ref={ref} width={196} height={196} />
      <div className="roadname">📍 {roadName}</div>
      <div className="zoomrow">
        <button onClick={() => set({ minimapZoom: Math.max(0.5, zoom - 0.5) })} title="Zoom out">−</button>
        <button onClick={() => set({ minimapZoom: Math.min(4, zoom + 0.5) })} title="Zoom in">+</button>
      </div>
    </div>
  );
}
