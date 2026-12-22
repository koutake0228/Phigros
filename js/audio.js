import { LEAD_IN_SEC } from './constants.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffer = null;
    this.source = null;
    this.htmlAudio = null;
    this.htmlAudioUrl = null;
    this.leadInTimer = null;
    this.isPlaying = false;
    this.isPaused = false;
    this.startCtxTime = 0;
    this.startPerfTime = 0;
    this.pausedTime = -LEAD_IN_SEC;
    this.playbackRate = 1.0;
    this.audioName = '';
    this.seBuffers = null;
    this.seGain = null;
  }

  ensureContext() {
    if (typeof navigator !== 'undefined' && navigator.audioSession) {
      try {
        navigator.audioSession.type = 'playback';
      } catch {
        // Ignore if browser restricts audioSession
      }
    }
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    return this.ctx;
  }

  unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(() => {});
    }
    try {
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore unlock blip errors
    }
    if (!this.seBuffers) {
      this._initSeBuffers();
    }
  }

  _initSeBuffers() {
    const ctx = this.ctx;
    if (!ctx || this.seBuffers) return;

    const sr = ctx.sampleRate;
    const makeBuffer = (durationSec, fillFn) => {
      const len = Math.max(1, Math.floor(sr * durationSec));
      const buf = ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      fillFn(data, sr);
      return buf;
    };

    const tap = makeBuffer(0.045, (data, rate) => {
      let phase = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / rate;
        const env = Math.exp(-t * 95);
        const freq = 1100 - 720 * Math.min(1, t / 0.02);
        phase += (2 * Math.PI * freq) / rate;
        const noise = (Math.random() * 2 - 1) * Math.exp(-t * 160);
        data[i] = (Math.sin(phase) * 0.65 + noise * 0.45) * env * 0.75;
      }
    });

    const drag = makeBuffer(0.028, (data, rate) => {
      let phase = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / rate;
        const env = Math.exp(-t * 140);
        phase += (2 * Math.PI * 1600) / rate;
        const noise = (Math.random() * 2 - 1) * 0.25;
        data[i] = (Math.sin(phase) * 0.75 + noise) * env * 0.45;
      }
    });

    const flick = makeBuffer(0.065, (data, rate) => {
      let phase = 0;
      let prevNoise = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / rate;
        const env = Math.exp(-t * 62);
        const freq = 900 + 1000 * Math.min(1, t / 0.04);
        phase += (2 * Math.PI * freq) / rate;
        const raw = Math.random() * 2 - 1;
        const hp = raw - prevNoise * 0.7;
        prevNoise = raw;
        data[i] = (Math.sin(phase) * 0.45 + hp * 0.55) * env * 0.65;
      }
    });

    const makeClick = (freq) =>
      makeBuffer(0.025, (data, rate) => {
        for (let i = 0; i < data.length; i++) {
          const t = i / rate;
          const env = Math.exp(-t * 160);
          data[i] = Math.sin(2 * Math.PI * freq * t) * env * 0.55;
        }
      });

    this.seBuffers = {
      tap,
      drag,
      flick,
      clickHigh: makeClick(1760),
      clickLow: makeClick(1175),
    };
    this.seGain = ctx.createGain();
    this.seGain.connect(ctx.destination);
  }

  playMetronome(isDownbeat = false, volume = 0.4) {
    if (volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(() => {});
    }
    if (!this.seBuffers) {
      this._initSeBuffers();
    }
    const buf = isDownbeat ? this.seBuffers?.clickHigh : this.seBuffers?.clickLow;
    if (!buf || !this.seGain) return;
    this.seGain.gain.value = Math.max(0, Math.min(1, volume));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.seGain);
    src.start(ctx.currentTime);
  }

  playSe(type = 'tap', { enabled = true, volume = 0.7 } = {}) {
    if (!enabled || volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(() => {});
    }
    if (!this.seBuffers) {
      this._initSeBuffers();
    }
    const key = type === 'drag' || type === 'flick' ? type : 'tap';
    const buf = this.seBuffers?.[key];
    if (!buf || !this.seGain) return;

    this.seGain.gain.value = Math.max(0, Math.min(1, volume));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.seGain);
    src.start(ctx.currentTime);
  }

  _clearHtmlAudio() {
    if (this.leadInTimer) {
      clearTimeout(this.leadInTimer);
      this.leadInTimer = null;
    }
    if (this.htmlAudio) {
      try {
        this.htmlAudio.pause();
      } catch {
        // Ignore pause error
      }
      this.htmlAudio.src = '';
      this.htmlAudio = null;
    }
    if (this.htmlAudioUrl) {
      URL.revokeObjectURL(this.htmlAudioUrl);
      this.htmlAudioUrl = null;
    }
  }

  async decodeAudio(bytesOrBuffer, name = '', mime = 'audio/mpeg') {
    this._clearHtmlAudio();
    this.buffer = null;

    const bytes = bytesOrBuffer instanceof ArrayBuffer
      ? new Uint8Array(bytesOrBuffer.slice(0))
      : ArrayBuffer.isView(bytesOrBuffer)
        ? new Uint8Array(
            bytesOrBuffer.buffer.slice(
              bytesOrBuffer.byteOffset,
              bytesOrBuffer.byteOffset + bytesOrBuffer.byteLength
            )
          )
        : new Uint8Array(bytesOrBuffer);

    const ctx = this.ensureContext();
    if (ctx) {
      try {
        const rawBuffer = bytes.buffer.slice(0);
        this.buffer = await new Promise((resolve, reject) => {
          try {
            const res = ctx.decodeAudioData(rawBuffer, resolve, reject);
            if (res && typeof res.then === 'function') {
              res.then(resolve, reject);
            }
          } catch (err) {
            reject(err);
          }
        });
        this.audioName = name;
        return this.buffer.duration;
      } catch {
        this.buffer = null;
      }
    }

    // Fallback to HTMLAudioElement (supports streaming/codecs decodeAudioData may reject)
    const blob = new Blob([bytes], { type: mime || 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    const el = new Audio(url);
    el.preload = 'auto';

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('音源の読み込みがタイムアウトしました。'));
      }, 5000);
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('この端末で再生できない音声形式です。'));
      };
      const cleanup = () => {
        clearTimeout(timer);
        el.removeEventListener('loadedmetadata', onLoaded);
        el.removeEventListener('error', onError);
      };
      el.addEventListener('loadedmetadata', onLoaded);
      el.addEventListener('error', onError);
      el.load();
    });

    this.htmlAudio = el;
    this.htmlAudioUrl = url;
    this.audioName = name;
    return Number.isFinite(el.duration) ? el.duration : 0;
  }

  clearAudio() {
    this.stop();
    this.buffer = null;
    this._clearHtmlAudio();
    this.audioName = '';
  }

  hasAudio() {
    return this.buffer !== null || this.htmlAudio !== null;
  }

  getDuration() {
    if (this.buffer) return this.buffer.duration;
    if (this.htmlAudio && Number.isFinite(this.htmlAudio.duration)) {
      return this.htmlAudio.duration;
    }
    return 0;
  }

  _stopSource() {
    if (this.leadInTimer) {
      clearTimeout(this.leadInTimer);
      this.leadInTimer = null;
    }
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        // Ignore already-stopped source
      }
      this.source.disconnect();
      this.source = null;
    }
    if (this.htmlAudio) {
      try {
        this.htmlAudio.pause();
      } catch {
        // Ignore pause error
      }
    }
  }

  _startFrom(timeSec) {
    this._stopSource();
    const rate = this.playbackRate || 1.0;
    this.startPerfTime = performance.now() / 1000 - timeSec / rate;

    if (this.buffer && this.ctx) {
      const wasRunning = this.ctx.state === 'running';
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;
      src.playbackRate.value = rate;
      src.connect(this.ctx.destination);

      if (timeSec < 0) {
        src.start(now - timeSec / rate, 0);
      } else if (timeSec < this.buffer.duration) {
        src.start(now, timeSec);
      }
      this.source = src;
      this.startCtxTime = now - timeSec / rate;

      if (!wasRunning) {
        this.ctx.resume().then(() => {
          if (!this.isPlaying || this.isPaused) return;
          const elapsed = (performance.now() / 1000 - this.startPerfTime) * rate;
          if (this.ctx.currentTime === 0 || Math.abs((this.ctx.currentTime - this.startCtxTime) * rate - elapsed) > 0.08) {
            this._startFrom(elapsed);
          }
        }).catch(() => {});
      }
      return;
    }

    if (this.htmlAudio) {
      this.htmlAudio.playbackRate = rate;
      if (timeSec < 0) {
        // Synchronously prime HTMLAudio inside user gesture for Android Chrome / Brave
        try {
          this.htmlAudio.muted = true;
          const p = this.htmlAudio.play();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              if (!this.isPlaying || this.getCurrentTime() < 0) {
                this.htmlAudio.pause();
                this.htmlAudio.currentTime = 0;
              }
              this.htmlAudio.muted = false;
            }).catch(() => {
              this.htmlAudio.muted = false;
            });
          } else {
            this.htmlAudio.pause();
            this.htmlAudio.currentTime = 0;
            this.htmlAudio.muted = false;
          }
        } catch {
          this.htmlAudio.muted = false;
        }
        const delayMs = Math.max(0, (-timeSec / rate) * 1000);
        this.leadInTimer = setTimeout(() => {
          if (!this.isPlaying || this.isPaused || !this.htmlAudio) return;
          this.htmlAudio.muted = false;
          this.htmlAudio.currentTime = 0;
          this.htmlAudio.play().catch(() => {});
        }, delayMs);
      } else {
        this.htmlAudio.muted = false;
        this.htmlAudio.currentTime = Math.min(timeSec, this.getDuration() || timeSec);
        this.htmlAudio.play().catch(() => {});
      }
    }
  }

  play(startTimeSec = -LEAD_IN_SEC, { playbackRate = 1.0 } = {}) {
    this.unlock();
    this.playbackRate = Math.max(0.25, Math.min(2.0, Number(playbackRate) || 1.0));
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
    const rate = this.playbackRate || 1.0;
    if (this.buffer && this.ctx) {
      if (this.ctx.state === 'running' && this.ctx.currentTime > 0) {
        return (this.ctx.currentTime - this.startCtxTime) * rate;
      }
      return (performance.now() / 1000 - this.startPerfTime) * rate;
    }
    if (this.htmlAudio && !this.htmlAudio.paused && this.htmlAudio.currentTime > 0) {
      return this.htmlAudio.currentTime;
    }
    return (performance.now() / 1000 - this.startPerfTime) * rate;
  }
}
