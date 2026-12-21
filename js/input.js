import { FLICK_DIST_THRESHOLD, FLICK_VEL_THRESHOLD, KEY_LANES } from './constants.js';

export class InputManager {
  constructor(canvas, screenToPlayfieldFn) {
    this.canvas = canvas;
    this.screenToPlayfield = screenToPlayfieldFn;
    this.pointers = new Map();
    this.keys = new Map();
    this.enabled = false;
    this._bindEvents();
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.clear();
    }
  }

  clear() {
    this.pointers.clear();
    this.keys.clear();
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      if (this.canvas.setPointerCapture) {
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture failure on synthetic events
        }
      }
      const pt = this.screenToPlayfield(e.clientX, e.clientY);
      this.pointers.set(e.pointerId, {
        id: `p_${e.pointerId}`,
        isKeyboard: false,
        x: pt.x,
        y: pt.y,
        prevX: pt.x,
        prevY: pt.y,
        downTime: performance.now() / 1000,
        lastMoveTime: performance.now() / 1000,
        isNew: true,
        consumedTap: false,
        flickActive: false,
        flickUsedTime: -10,
      });
    });

    const updateMove = (e) => {
      if (!this.enabled) return;
      const state = this.pointers.get(e.pointerId);
      if (!state) return;
      e.preventDefault();
      const pt = this.screenToPlayfield(e.clientX, e.clientY);
      const now = performance.now() / 1000;
      const dx = pt.x - state.x;
      const dy = pt.y - state.y;
      const dist = Math.hypot(dx, dy);
      const dt = Math.max(0.004, now - state.lastMoveTime);
      const vel = dist / dt;

      if (dist >= FLICK_DIST_THRESHOLD || vel >= FLICK_VEL_THRESHOLD) {
        state.flickActive = true;
        state.flickUsedTime = now;
      }

      state.prevX = state.x;
      state.prevY = state.y;
      state.x = pt.x;
      state.y = pt.y;
      state.lastMoveTime = now;
    };

    this.canvas.addEventListener('pointermove', updateMove);

    const removePointer = (e) => {
      this.pointers.delete(e.pointerId);
    };
    this.canvas.addEventListener('pointerup', removePointer);
    this.canvas.addEventListener('pointercancel', removePointer);

    // iOS Safari gesture / zoom / scroll prevention on canvas
    const prevent = (e) => {
      if (this.enabled) e.preventDefault();
    };
    this.canvas.addEventListener('touchstart', prevent, { passive: false });
    this.canvas.addEventListener('touchmove', prevent, { passive: false });
    this.canvas.addEventListener('gesturestart', prevent, { passive: false });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // PC keyboard support
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || e.repeat) return;
      const laneX = KEY_LANES[e.code];
      if (laneX === undefined) return;
      e.preventDefault();
      if (!this.keys.has(e.code)) {
        this.keys.set(e.code, {
          id: `k_${e.code}`,
          isKeyboard: true,
          laneX,
          isNew: true,
          consumedTap: false,
          flickActive: true,
        });
      }
    });

    window.addEventListener('keyup', (e) => {
      if (KEY_LANES[e.code] !== undefined) {
        this.keys.delete(e.code);
      }
    });
  }

  getActivePointers() {
    const list = [];
    for (const p of this.pointers.values()) list.push(p);
    for (const k of this.keys.values()) list.push(k);
    return list;
  }

  endFrame() {
    const now = performance.now() / 1000;
    for (const p of this.pointers.values()) {
      p.isNew = false;
      if (p.flickActive && now - p.flickUsedTime > 0.09) {
        p.flickActive = false;
      }
    }
    for (const k of this.keys.values()) {
      k.isNew = false;
      k.flickActive = false;
    }
  }
}
