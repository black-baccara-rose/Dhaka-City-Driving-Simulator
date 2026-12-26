import { useEffect, useState } from 'react';
import { useGameStore } from '../stores/useGameStore';

/** Main-menu theme song (user-supplied YouTube video). */
export const THEME_VIDEO_ID = 'i2BgUndnJgI';
export const THEME_URL = `https://youtu.be/${THEME_VIDEO_ID}`;
const EMBED_SRC = `https://www.youtube.com/embed/${THEME_VIDEO_ID}?autoplay=1&controls=0&loop=1&playlist=${THEME_VIDEO_ID}&rel=0&playsinline=1`;

/**
 * Theme song in the main menu — AUTOMATIC: the player loads and starts as soon
 * as the menu appears (if Music is ON in Settings). The only control here is
 * the Music On/Off toggle. Browsers can block *audible* autoplay before any
 * interaction, so on the first click/keypress anywhere in the menu the player
 * is restarted once — after that user gesture the song plays with sound.
 * Leaving the menu (Start Driving) unmounts the player and stops the song.
 */
export default function ThemeSong() {
  const enabled = useGameStore((s) => s.themeSong);
  const set = useGameStore((s) => s.set);
  const [kick, setKick] = useState(0); // bumped on first interaction to re-request audible autoplay

  useEffect(() => {
    if (!enabled) return;
    const go = () => setKick(1);
    window.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    return () => {
      window.removeEventListener('pointerdown', go);
      window.removeEventListener('keydown', go);
    };
  }, [enabled]);

  return (
    <div className="theme-widget">
      <div className="theme-head">
        <span>🎵 Theme Song</span>
        <span className="theme-status">
          {!enabled ? 'music off' : kick ? '♪ playing automatically' : '♪ starts automatically — tap once if silent'}
        </span>
      </div>
      <div className="theme-btns">
        <button
          className={`btn small ${enabled ? 'primary' : ''}`}
          onClick={() => { if (!enabled) setKick(1); set({ themeSong: !enabled }); }}
        >
          🎵 Music: {enabled ? 'ON' : 'OFF'}
        </button>
      </div>
      {enabled && (
        <iframe
          key={kick}
          className="theme-frame"
          src={EMBED_SRC}
          title="Dhaka City Driving Simulator — main menu theme song"
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      )}
    </div>
  );
}
