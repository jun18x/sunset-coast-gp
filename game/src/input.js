// Input: the keyboard (arrows and WASD) does the driving; a held pointer steers toward
// where it is pressed and pushes the car forward, so a mouse or a finger can drive too.
// Space (or a tap on the on-screen item button) fires the held item. One-shot actions
// (confirm, pause, mute, item) are queued as flags for the main loop to take.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MUTE = 4;
export const ACTION_ITEM = 8;

const STEER_KEYS_LEFT = ['ArrowLeft', 'a', 'A'];
const STEER_KEYS_RIGHT = ['ArrowRight', 'd', 'D'];
const ACCEL_KEYS = ['ArrowUp', 'w', 'W'];
const BRAKE_KEYS = ['ArrowDown', 's', 'S'];

/**
 * The item button's geometry, shared with the renderer: a circle at bottom centre.
 * Returns its centre and hit radius in CSS pixels for a window of the given size.
 */
export function itemButtonGeometry(width, height) {
  const u = height / 720;
  return { x: width / 2, y: height - 56 * u, r: 52 * u };
}

export function createInput(canvas) {
  const held = new Set();
  let actions = 0;
  let pointer = null;

  window.addEventListener('keydown', (event) => {
    if ([...STEER_KEYS_LEFT, ...STEER_KEYS_RIGHT, ...ACCEL_KEYS, ...BRAKE_KEYS, ' '].includes(event.key)) {
      event.preventDefault();
    }
    if (event.repeat) return;
    held.add(event.key);
    if (event.key === ' ') actions |= ACTION_ITEM | ACTION_CONFIRM;
    else if (event.key === 'Enter') actions |= ACTION_CONFIRM;
    else if (event.key === 'p' || event.key === 'P' || event.key === 'Escape') actions |= ACTION_PAUSE;
    else if (event.key === 'm' || event.key === 'M') actions |= ACTION_MUTE;
  });
  window.addEventListener('keyup', (event) => held.delete(event.key));
  window.addEventListener('blur', () => held.clear());

  canvas.addEventListener('pointerdown', (event) => {
    // A tap on the item button fires the item and does nothing else — no steering,
    // no confirm — so a pointer driver can shoot without lifting off the road.
    const button = itemButtonGeometry(window.innerWidth, window.innerHeight);
    if (Math.hypot(event.clientX - button.x, event.clientY - button.y) < button.r) {
      actions |= ACTION_ITEM;
      return;
    }
    pointer = { x: event.clientX, y: event.clientY };
    actions |= ACTION_CONFIRM;
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (pointer) pointer = { x: event.clientX, y: event.clientY };
  });
  const release = () => { pointer = null; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  function anyHeld(keys) {
    return keys.some((key) => held.has(key));
  }

  return {
    /** The driving state right now: { steer: -1..1, accel, brake }. */
    read() {
      let steer = (anyHeld(STEER_KEYS_RIGHT) ? 1 : 0) - (anyHeld(STEER_KEYS_LEFT) ? 1 : 0);
      let accel = anyHeld(ACCEL_KEYS);
      let brake = anyHeld(BRAKE_KEYS);
      if (pointer) {
        const centre = window.innerWidth / 2;
        const dead = window.innerWidth * 0.04;
        if (pointer.x < centre - dead) steer = -1;
        else if (pointer.x > centre + dead) steer = 1;
        else steer = 0;
        accel = true;
        brake = pointer.y > window.innerHeight * 0.78;
      }
      return { steer, accel, brake };
    },
    /** Take (and clear) the one-shot actions pressed since the last call. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
