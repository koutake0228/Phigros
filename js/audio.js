import { LEAD_IN_SEC } from './constants.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffer = null;
    this.source = null;
    this.isPlaying = false;
    this.isPaused = false;
    this.startCtxTime = 0;
    this.startPerfTime = 0;
    this.pausedTime = -LEAD_IN_SEC;
    this.audioName = '';
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    return this.ctx;
  }

  unlock() {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  async decodeAudio(bytesOrBuffer, name = '') {
    const ctx = this.ensureContext();
    if (!ctx) {
      throw new Error('このブラウザは Web Audio API に対応していません。');
    }
    const rawBuffer = bytesOrBuffer instanceof ArrayBuffer
      ? bytesOrBuffer.slice(0)
      : bytesOrBuffer.buffer.slice(
          bytesOrBuffer.byteOffset,
          bytesOrBuffer.byteOffset + bytesOrBuffer.byteLength
        );
    this.buffer = await ctx.decodeAudioData(rawBuffer);
    this.audioName = name;
    return this.buffer.duration;
  }

  clearAudio() {
    this.stop();
    this.buffer = null;
    this.audioName = '';
  }

  hasAudio() {
    return this.buffer !== null;
  }

  getDuration() {
    return this.buffer ? this.buffer.duration : 0;
  }

  _stopSource() {
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        // Ignore already-stopped source
      }
      this.source.disconnect();
      this.source = null;
    }
  }

  _startFrom(timeSec) {
    this._stopSource();
    if (this.buffer && this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;
      src.connect(this.ctx.destination);

      if (timeSec < 0) {
        src.start(now - timeSec, 0);
      } else if (timeSec < this.buffer.duration) {
        src.start(now, timeSec);
      }
      this.source = src;
      this.startCtxTime = now - timeSec;
    } else {
      this.startPerfTime = performance.now() / 1000 - timeSec;
    }
  }

  play(startTimeSec = -LEAD_IN_SEC) {
    this.unlock();
    this.isPlaying = true;
    this.isPaused = false;
    this.pausedTime = startTimeSec;
    this._startFrom(startTimeSec);
  }

  pause() {
    if (!this.isPlaying || this.isPaused) return;
    this.pausedTime = this.getCurrentTime();
    this._stopSource();
    this.isPaused = true;
    this.isPlaying = false;
  }

  resume() {
    if (!this.isPaused) return;
    this.unlock();
    this.isPlaying = true;
    this.isPaused = false;
    this._startFrom(this.pausedTime);
  }

  stop() {
    this._stopSource();
    this.isPlaying = false;
    this.isPaused = false;
    this.pausedTime = -LEAD_IN_SEC;
  }

  getCurrentTime() {
    if (!this.isPlaying) {
      return this.pausedTime;
    }
    if (this.buffer && this.ctx) {
      return this.ctx.currentTime - this.startCtxTime;
    }
    return performance.now() / 1000 - this.startPerfTime;
  }
}
