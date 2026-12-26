export const keys = new Set<string>();
const has = (code: string) => keys.has(code);
export const input = {
  accel: () => has('KeyW') || has('ArrowUp'),
  brake: () => has('KeyS') || has('ArrowDown'),
  left: () => has('KeyA') || has('ArrowLeft'),
  right: () => has('KeyD') || has('ArrowRight'),
  handbrake: () => has('Space'),
  shiftUpHeld: () => has('KeyE') || has('PageUp'),
  shiftDownHeld: () => has('KeyQ') || has('PageDown'),
};
export function installKeyboard() {
  const down = (e: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
  };
  const up = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => keys.clear();
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}
export const setTouchKey = (code: string, on: boolean) => { on ? keys.add(code) : keys.delete(code); };
