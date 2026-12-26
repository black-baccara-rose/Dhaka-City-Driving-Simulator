import { useEffect, useState } from 'react';
import { useGameStore } from '../stores/useGameStore';

/** Main-menu theme song (user-supplied YouTube video). */
export const THEME_VIDEO_ID = 'i2BgUndnJgI';
export const THEME_URL = `https://youtu.be/${THEME_VIDEO_ID}`;
const EMBED_SRC = `https://www.youtube.com/embed/${THEME_VIDEO_ID}?autoplay=1&controls=0&loop=1&playlist=${THEME_VIDEO_ID}&rel=0&playsinline=1`;

/**
 * Plays the theme song in the main menu only.
 * Browsers block audible autoplay, so playback starts on the first click/key
 * press anywhere in the menu (a user gesture), or via the Play button.
 * Removing the iframe (pause / leaving the menu) stops the audio.
 */
export default function ThemeSong() {
  const enabled = useGameStore((s) => s.themeSong);
  const set = useGameStore((s) => s.set);
  const [playing, setPlaying] = useState(false);

  // First interaction with the menu starts the song (if enabled in Settings).
  useEffect(() => {
    if (!enabled) return;
    const start = () => setPlaying(true);
    window.addEventListener('pointerdown', start, { once: true });
    window.addEventListener('keydown', start, { once: true });
    return () => {
      window.removeEventListener('pointerdown', start);
      window.removeEventListener('keydown', start);
    };
  }, [enabled]);

  useEffect(() => { if (!enabled) setPlaying(false); }, [enabled]);

  return (
    <div className="theme-widget">
      <div className="theme-head">
        <span>🎵 Main Menu Theme Song</span>
        <span className="theme-status">{!enabled ? 'off — enable in Settings' : playing ? '♪ now playing' : 'tap anywhere or press Play ♪'}</span>
      </div>
      <div className="theme-btns">
        <button className="btn small primary" onClick={() => setPlaying((p) => !p)} disabled={!enabled}>
          {playing ? '⏸ Pause Song' : '▶ Play Song'}
        </button>
        <button className="btn small" onClick={() => set({ themeSong: !enabled })}>{enabled ? 'Music: On' : 'Music: Off'}</button>
        <a className="btn small ghost" href={THEME_URL} target="_blank" rel="noreferrer">↗ YouTube</a>
      </div>
      {playing && enabled && (
        <iframe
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
