import { useEffect, useState } from 'react';
import { useGameStore } from '../stores/useGameStore';

/**
 * Main-menu theme song: the user's MP3 on Google Drive.
 * Direct-download URL for drive file 1Xf0JY8w-03G-dicZp17uOogrEQbjQSDV
 * (shared as "anyone with the link"). Played through a same-document
 * HTMLAudio element, so the first click/keypress in the menu counts as a
 * user gesture for it (unlike cross-origin embeds): the track starts
 * muted-autoplay when the menu opens and unmutes on that first tap.
 * The audio element is a module singleton, so switching menu tabs pauses
 * and returning resumes the same track instead of restarting it.
 */
export const THEME_MP3_URL = 'https://drive.google.com/uc?export=download&id=1Xf0JY8w-03G-dicZp17uOogrEQbjQSDV';
export const THEME_URL = 'https://drive.google.com/file/d/1Xf0JY8w-03G-dicZp17uOogrEQbjQSDV/view?usp=sharing';
export const THEME_TITLE = 'Main Menu Theme Song (MP3)';

let sharedAudio: HTMLAudioElement | null = null;
let gestureDone = false; // true after the first click/keypress in the menu
function getAudio(): HTMLAudioElement {
  if (!sharedAudio) {
    sharedAudio = new Audio(THEME_MP3_URL);
    sharedAudio.loop = true;
    sharedAudio.preload = 'auto';
    sharedAudio.volume = 0.85;
  }
  return sharedAudio;
}

export default function ThemeSong() {
  const enabled = useGameStore((s) => s.themeSong);
  const set = useGameStore((s) => s.set);
  const [unmuted, setUnmuted] = useState(gestureDone);
  const [failed, setFailed] = useState(false);

  const unmute = (a: HTMLAudioElement) => {
    a.muted = false;
    setUnmuted(true);
    a.play().catch(() => { /* browser may still block; next tap retries */ });
  };

  // mount (main tab shown) -> start playback; unmount (tab switch / start driving) -> pause
  useEffect(() => {
    const a = getAudio();
    const onError = () => setFailed(true);
    a.addEventListener('error', onError);
    if (useGameStore.getState().themeSong) {
      a.muted = !gestureDone;
      if (gestureDone) setUnmuted(true);
      a.play().catch(() => { /* muted autoplay retries on first gesture */ });
    }
    return () => {
      a.removeEventListener('error', onError);
      a.pause();
    };
  }, []);

  // first click/keypress anywhere in the menu -> unmute with sound
  useEffect(() => {
    if (!enabled) return;
    const go = () => { gestureDone = true; unmute(getAudio()); };
    window.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    return () => {
      window.removeEventListener('pointerdown', go);
      window.removeEventListener('keydown', go);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // Music ON/OFF toggle -> play/pause
  useEffect(() => {
    const a = getAudio();
    if (enabled) {
      a.muted = !gestureDone;
      if (gestureDone) setUnmuted(true);
      a.play().catch(() => { /* handled by gesture listener */ });
    } else {
      a.pause();
      setUnmuted(false);
    }
  }, [enabled]);

  const status = failed
    ? '⚠️ MP3 load failed — use the Drive link below'
    : !enabled
      ? 'music off'
      : unmuted
        ? '♪ now playing'
        : '♪ tap anywhere for sound';

  return (
    <div className="theme-widget">
      <div className="theme-head">
        <span>🎵 Theme Song</span>
        <span className="theme-status">{status}</span>
      </div>
      <div className="theme-title">“{THEME_TITLE}” — plays automatically in the menu</div>
      {failed && (
        <a className="theme-link" href={THEME_URL} target="_blank" rel="noreferrer">▶ Open the MP3 on Google Drive ↗</a>
      )}
      <div className="theme-btns">
        <button
          className={`btn small ${enabled ? 'primary' : ''}`}
          onClick={() => {
            if (!enabled) { gestureDone = true; unmute(getAudio()); }
            set({ themeSong: !enabled });
          }}
        >
          🎵 Music: {enabled ? 'ON' : 'OFF'}
        </button>
      </div>
    </div>
  );
}
