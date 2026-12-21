import { BASE_NOTE_SPEED, COLORS } from './constants.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 0;
    this.height = 0;
    this.playfield = { x: 0, y: 0, w: 800, h: 450 };
    this.jacketImg = null;
    this.resize();
  }

  setJacketImage(img) {
    this.jacketImg = img || null;
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.max(1, Math.floor(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.height * this.dpr));
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    // Keep playfield proportional across desktop 16:9 and mobile portrait/landscape
    const aspect = 16 / 9;
    let pw = this.width;
    let ph = pw / aspect;
    if (ph > this.height * 0.92) {
      ph = this.height * 0.92;
      pw = ph * aspect;
    }
    if (this.width < this.height) {
      // Portrait smartphone: use full width with comfortable height
      pw = this.width * 0.96;
      ph = Math.min(this.height * 0.78, pw * 1.15);
    }

    this.playfield = {
      x: (this.width - pw) * 0.5,
      y: (this.height - ph) * 0.5,
      w: pw,
      h: ph,
    };
  }

  screenToPlayfield(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    return {
      x: (cx - this.playfield.x) / this.playfield.w,
      y: (cy - this.playfield.y) / this.playfield.h,
    };
  }

  render({
    chart,
    lineStates,
    judgeState,
    chartTime,
    totalDuration,
    noteSpeed = 1.0,
    autoPlay = false,
    silentMode = false,
    meta = {},
    isPlaying = false,
  }) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Background
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, this.width, this.height);

    if (this.jacketImg) {
      ctx.save();
      ctx.globalAlpha = 0.14;
      const scale = Math.max(
        this.width / this.jacketImg.width,
        this.height / this.jacketImg.height
      );
      const iw = this.jacketImg.width * scale;
      const ih = this.jacketImg.height * scale;
      ctx.drawImage(
        this.jacketImg,
        (this.width - iw) * 0.5,
        (this.height - ih) * 0.5,
        iw,
        ih
      );
      ctx.restore();
    }

    // Subtle radial vignette
    const grad = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.5,
      Math.min(this.width, this.height) * 0.15,
      this.width * 0.5,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.75
    );
    grad.addColorStop(0, 'rgba(11, 13, 18, 0.1)');
    grad.addColorStop(1, 'rgba(7, 9, 13, 0.75)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Playfield subtle frame
    const pf = this.playfield;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pf.x, pf.y, pf.w, pf.h);

    const speedPx = pf.h * BASE_NOTE_SPEED * noteSpeed;
    const noteW = Math.max(36, pf.w * 0.088);
    const noteH = Math.max(7, noteW * 0.13);

    // 3. Judge lines & Notes
    const lineColor = judgeState.allPerfect
      ? COLORS.lineAP
      : judgeState.fullCombo
        ? COLORS.lineFC
        : COLORS.lineNormal;

    for (let lineIdx = 0; lineIdx < chart.judgeLines.length; lineIdx++) {
      const line = chart.judgeLines[lineIdx];
      const ls = lineStates[lineIdx];
      if (!ls) continue;

      const lx = pf.x + ls.x * pf.w;
      const ly = pf.y + ls.y * pf.h;

      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ls.angleRad);

      // Draw Judge Line
      if (ls.alpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = ls.alpha;
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 2.5;
        const lineLen = Math.max(this.width, this.height) * 2.2;
        ctx.beginPath();
        ctx.moveTo(-lineLen, 0);
        ctx.lineTo(lineLen, 0);
        ctx.stroke();
        ctx.restore();
      }

      // Draw Notes belonging to this line
      const states = judgeState.noteStates[lineIdx] || [];
      for (let i = 0; i < states.length; i++) {
        const st = states[i];
        if (st.status === 'judged') continue;

        const note = st.note;
        const dir = note.above ? -1 : 1; // above: approaches from -Y (top), false: from +Y (bottom)
        const nx = note.positionX * pf.w;

        if (note.type === 'hold') {
          const headDist = (note.hitFloorPos - ls.floorPos) * note.speed * speedPx;
          const tailDist = (note.endFloorPos - ls.floorPos) * note.speed * speedPx;
          const clippedHead = st.status === 'holding' ? 0 : headDist;
          if (tailDist < -20 && clippedHead < -20) continue;
          if (clippedHead > pf.h * 1.4) continue;

          const yHead = dir * Math.max(0, clippedHead);
          const yTail = dir * Math.max(0, tailDist);
          const topY = Math.min(yHead, yTail);
          const bodyH = Math.abs(yTail - yHead);

          if (bodyH > 0.5) {
            ctx.fillStyle = COLORS.holdBody;
            ctx.fillRect(nx - noteW * 0.42, topY, noteW * 0.84, bodyH);
          }

          if (st.status !== 'holding') {
            this._drawNoteCap(ctx, nx, yHead, noteW, noteH, COLORS.hold, note.isMulti, false);
          }
        } else {
          const dist = (note.hitFloorPos - ls.floorPos) * note.speed * speedPx;
          if (dist < -pf.h * 0.2 || dist > pf.h * 1.4) continue;
          const ny = dir * dist;
          const color =
            note.type === 'drag'
              ? COLORS.drag
              : note.type === 'flick'
                ? COLORS.flick
                : COLORS.tap;
          this._drawNoteCap(
            ctx,
            nx,
            ny,
            noteW,
            noteH,
            color,
            note.isMulti,
            note.type === 'flick'
          );
        }
      }

      ctx.restore();
    }

    // 4. Hit Effects (crisp geometric diamond/square + 4 sparks)
    for (let i = 0; i < judgeState.hitEffects.length; i++) {
      const fx = judgeState.hitEffects[i];
      const t = fx.age / fx.duration;
      const alpha = 1 - t;
      const color =
        fx.result === 'perfect'
          ? COLORS.perfect
          : fx.result === 'good'
            ? COLORS.good
            : COLORS.bad;

      const cx = pf.x + fx.x * pf.w;
      const cy = pf.y + fx.y * pf.h;
      const size = noteW * (0.42 + t * 0.55);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(fx.angleRad + t * 0.4);
      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(-size * 0.5, -size * 0.5, size, size);

      const sparkR = size * (0.65 + t * 0.5);
      ctx.fillStyle = color;
      for (let s = 0; s < 4; s++) {
        const a = (s * Math.PI) / 2 + Math.PI / 4;
        const sx = Math.cos(a) * sparkR;
        const sy = Math.sin(a) * sparkR;
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      }
      ctx.restore();
    }

    // 5. In-game HUD
    if (isPlaying) {
      this._drawHUD(ctx, {
        judgeState,
        chartTime,
        totalDuration,
        autoPlay,
        silentMode,
        meta,
      });
    }
  }

  _drawNoteCap(ctx, x, y, w, h, color, isMulti, isFlick) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.fillRect(x - w * 0.5, y - h * 0.5, w, h);

    if (isFlick) {
      // Crisp center chevron bar for Flick
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - w * 0.25, y - h * 0.25, w * 0.5, h * 0.5);
    }

    if (isMulti) {
      ctx.strokeStyle = COLORS.multiBorder;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - w * 0.5 - 1, y - h * 0.5 - 1, w + 2, h + 2);
    }
    ctx.restore();
  }

  _drawHUD(ctx, { judgeState, chartTime, totalDuration, autoPlay, silentMode, meta }) {
    const progress = totalDuration > 0 ? Math.max(0, Math.min(1, chartTime / totalDuration)) : 0;

    // Top progress bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(0, 0, this.width, 3);
    ctx.fillStyle = COLORS.lineFC;
    ctx.fillRect(0, 0, this.width * progress, 3);

    // Score top-right
    const scoreStr = String(judgeState.score).padStart(7, '0');
    ctx.fillStyle = COLORS.text;
    ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(scoreStr, this.width - 20, 16);

    // Badges under score
    const badges = [];
    if (autoPlay) badges.push('AUTO');
    if (silentMode) badges.push('SILENT TEST');
    if (badges.length > 0) {
      ctx.fillStyle = COLORS.textMuted;
      ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(badges.join(' / '), this.width - 20, 44);
    }

    // Center Combo
    if (judgeState.combo >= 3) {
      ctx.textAlign = 'center';
      ctx.fillStyle = COLORS.text;
      ctx.font = '700 32px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(String(judgeState.combo), this.width * 0.5, 16);

      ctx.fillStyle = COLORS.textMuted;
      ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('COMBO', this.width * 0.5, 52);
    }

    // Bottom info
    ctx.textBaseline = 'bottom';
    ctx.font = '500 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(238, 241, 246, 0.65)';
    ctx.textAlign = 'left';
    ctx.fillText(meta.title || 'Untitled', 18, this.height - 14);
    ctx.textAlign = 'right';
    ctx.fillText(meta.difficulty || 'IN', this.width - 18, this.height - 14);
  }
}
