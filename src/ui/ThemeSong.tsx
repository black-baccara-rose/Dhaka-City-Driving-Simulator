import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../stores/useGameStore';

/** Main-menu theme song (user-supplied YouTube video). */
export const THEME_VIDEO_ID = 'i2BgUndnJgI';
export const THEME_URL = `https://youtu.be/${THEME_VIDEO_ID}`;
export const THEME_TITLE = 'Tokyo Ronin – Japanese Underground Boom Bap · Rensai';

let apiPromise: Promise<any> | null = null;
/** Load the YouTube IFrame API once (shared across mounts). */
function loadYouTubeApi(): Promise<any> {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve) => {
    const w = window as any;
    if (w.YT?.Player) { resolve(w.YT); return; }
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => { prev?.(); resolve(w.YT); };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.async = true;
    document.head.appendChild(tag);
  });
  return apiPromise;
}

/**
 * Main-menu theme song — AUTOMATIC, with a single Music ON/OFF toggle.
 *
 * Browsers block *audible* autoplay, and a click on the parent page does not
 * count as a gesture for a cross-origin YouTube iframe — that is why a plain
 * <iframe autoplay> embed stays silent. So this uses the YouTube IFrame API:
 * the player starts muted-autoplay as soon as the menu opens, and on the
 * first click/keypress anywhere in the menu we call unMute() + playVideo()
 * (allowed because it happens inside a user-gesture handler). The small
 * visible player doubles as a fallback: if a browser/preview still blocks
 * the unmute, tapping the video itself plays it with sound.
 * Leaving the menu destroys the player, which stops the song.
 */
export default function ThemeSong() {
  const enabled = useGameStore((s) => s.themeSong);
  const set = useGameStore((s) => s.set);
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const kickedRef = useRef(false); // true after the first user gesture in the menu
  const [unmuted, setUnmuted] = useState(false);
  const [failed, setFailed] = useState(false);

  const unmutePlayer = () => {
    const pl = playerRef.current;
    if (!pl) return;
    try { pl.unMute(); pl.setVolume(80); pl.playVideo(); setUnmuted(true); } catch { /* player not ready yet */ }
  };

  // create the player once
  useEffect(() => {
    let cancelled = false;
    loadYouTubeApi().then((YT) => {
      if (cancelled || !hostRef.current || playerRef.current) return;
      if (hostRef.current.querySelector('iframe')) return; // StrictMode double-mount guard
      playerRef.current = new YT.Player(hostRef.current, {
        videoId: THEME_VIDEO_ID,
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 1, controls: 0, loop: 1, playlist: THEME_VIDEO_ID, playsinline: 1, rel: 0, modestbranding: 1, disablekb: 1 },
        events: {
          onReady: (e: any) => {
            e.target.mute(); // muted autoplay is allowed everywhere
            e.target.playVideo();
            if (kickedRef.current) unmutePlayer();
          },
          onStateChange: (e: any) => {
            if (e.data === YT.PlayerState.PLAYING && kickedRef.current) setUnmuted(true);
          },
          onError: () => setFailed(true),
        },
      });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // destroy the player when leaving the main menu (stops the music)
  useEffect(() => () => {
    try { playerRef.current?.destroy?.(); } catch { /* already gone */ }
    playerRef.current = null;
  }, []);

  // first click/keypress anywhere in the menu -> unmute with sound
  useEffect(() => {
    if (!enabled) return;
    const go = () => { kickedRef.current = true; unmutePlayer(); };
    window.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    return () => {
      window.removeEventListener('pointerdown', go);
      window.removeEventListener('keydown', go);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // Music ON/OFF toggle -> play/pause the player
  useEffect(() => {
    const pl = playerRef.current;
    if (!pl) return;
    try {
      if (enabled) { pl.playVideo(); if (kickedRef.current) unmutePlayer(); }
      else pl.pauseVideo();
    } catch { /* player not ready yet; onReady handles it */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  const status = failed
    ? '⚠️ embed failed — use the link below'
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
      <div className="theme-player" style={{ display: enabled ? 'block' : 'none' }}>
        <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
      </div>
      {failed && (
        <a className="theme-link" href={THEME_URL} target="_blank" rel="noreferrer">▶ Open the theme song on YouTube ↗</a>
      )}
      <div className="theme-btns">
        <button
          className={`btn small ${enabled ? 'primary' : ''}`}
          onClick={() => {
            if (!enabled) { kickedRef.current = true; unmutePlayer(); }
            set({ themeSong: !enabled });
          }}
        >
          🎵 Music: {enabled ? 'ON' : 'OFF'}
        </button>
      </div>
    </div>
  );
}
