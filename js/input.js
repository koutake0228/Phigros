import { FLICK_DIST_THRESHOLD } from './constants.js';

export class InputManager {
  constructor(canvas, screenToPlayfieldFn) {
    this.canvas = canvas;
    this.screenToPlayfield = screenToPlayfieldFn;
    this.pointers = new Map();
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
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      if (this.canvas.setPointerCapture) {
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture failure on synthetic events
        }
      }
      const pt = this.screenToPlayfield(e.clientX, e.clientY);
      const now = performance.now() / 1000;
      this.pointers.set(e.pointerId, {
        id: `p_${e.pointerId}`,
        x: pt.x,
        y: pt.y,
        history: [{ x: pt.x, y: pt.y, t: now }],
        downTime: now,
        isNew: true,
        consumedTap: false,
        flickActive: false,
        consumedFlick: false,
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

      state.history.push({ x: pt.x, y: pt.y, t: now });
      while (state.history.length > 1 && now - state.history[0].t > 0.09) {
        state.history.shift();
      }
      const anchor = state.history[0];
      const trailDist = Math.hypot(pt.x - anchor.x, pt.y - anchor.y);

      if (trailDist >= FLICK_DIST_THRESHOLD && now - state.flickUsedTime >= 0.09) {
        state.flickActive = true;
        state.consumedFlick = false;
        state.flickUsedTime = now;
        state.history = [{ x: pt.x, y: pt.y, t: now }];
      }

      state.x = pt.x;
      state.y = pt.y;
    };

    this.canvas.addEventListener('pointermove', updateMove);

    const removePointer = (e) => {
      this.pointers.delete(e.pointerId);
    };
    this.canvas.addEventListener('pointerup', removePointer);
    this.canvas.addEventListener('pointercancel', removePointer);
    this.canvas.addEventListener('lostpointercapture', removePointer);

    // iOS Safari gesture / zoom / scroll prevention on canvas
    const prevent = (e) => {
      if (this.enabled) e.preventDefault();
    };
    this.canvas.addEventListener('touchstart', prevent, { passive: false });
    this.canvas.addEventListener('touchmove', prevent, { passive: false });
    this.canvas.addEventListener('gesturestart', prevent, { passive: false });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  getActivePointers() {
    return Array.from(this.pointers.values());
  }

  endFrame() {
    const now = performance.now() / 1000;
    for (const p of this.pointers.values()) {
      p.isNew = false;
      if (p.flickActive && now - p.flickUsedTime > 0.08) {
        p.flickActive = false;
      }
    }
  }
}
