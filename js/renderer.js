import { easings, evaluateNoteEffects } from './chart.js';
import { BASE_NOTE_SPEED, COLORS, DEFAULT_NOTE_SPEED, LEAD_IN_SEC, NOTE_SPEED_DIVISOR } from './constants.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 0;
    this.height = 0;
    this.logicalW = 800;
    this.logicalH = 450;
    this.forceLandscape = true;
    this.rotated = false;
    this.playfield = { x: 0, y: 0, w: 800, h: 450 };
    this.jacketImg = null;
    this.resize();
  }

  setForceLandscape(enabled) {
    this.forceLandscape = Boolean(enabled);
    this.resize();
  }

  isRotated() {
    return this.rotated;
  }

  setJacketImage(img) {
    this.jacketImg = img || null;
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vv = window.visualViewport;
    this.width = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
    this.height = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
    this.canvas.width = Math.max(1, Math.floor(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.height * this.dpr));
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    this.rotated = this.forceLandscape && this.width < this.height;
    this.logicalW = this.rotated ? this.height : this.width;
    this.logicalH = this.rotated ? this.width : this.height;

    const aspect = 16 / 9;
    let pw = this.logicalW;
    let ph = pw / aspect;
    if (ph > this.logicalH) {
      ph = this.logicalH;
      pw = ph * aspect;
    }

    this.playfield = {
      x: (this.logicalW - pw) * 0.5,
      y: (this.logicalH - ph) * 0.5,
      w: pw,
      h: ph,
    };
  }

  screenToPlayfield(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const lx = this.rotated ? cy : cx;
    const ly = this.rotated ? this.width - cx : cy;
    return {
      x: (lx - this.playfield.x) / this.playfield.w,
      y: (ly - this.playfield.y) / this.playfield.h,
    };
  }

  render({
    chart,
    lineStates,
    judgeState,
    chartTime,
    totalDuration,
    noteSpeed = DEFAULT_NOTE_SPEED,
    noteSize = 1.0,
    autoPlay = false,
    silentMode = false,
    meta = {},
    isPlaying = false,
  }) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.rotated) {
      ctx.translate(this.width, 0);
      ctx.rotate(Math.PI / 2);
    }

    const lw = this.logicalW;
    const lh = this.logicalH;

    // 1. Background
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, lw, lh);

    if (this.jacketImg) {
      ctx.save();
      ctx.globalAlpha = 0.14;
      const scale = Math.max(
        lw / this.jacketImg.width,
        lh / this.jacketImg.height
      );
      const iw = this.jacketImg.width * scale;
      const ih = this.jacketImg.height * scale;
      ctx.drawImage(
        this.jacketImg,
        (lw - iw) * 0.5,
        (lh - ih) * 0.5,
        iw,
        ih
      );
      ctx.restore();
    }

    // Subtle radial vignette
    const grad = ctx.createRadialGradient(
      lw * 0.5,
      lh * 0.5,
      Math.min(lw, lh) * 0.15,
      lw * 0.5,
      lh * 0.5,
      Math.max(lw, lh) * 0.75
    );
    grad.addColorStop(0, 'rgba(11, 13, 18, 0.1)');
    grad.addColorStop(1, 'rgba(7, 9, 13, 0.75)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, lw, lh);

    // 2. Playfield subtle frame
    const pf = this.playfield;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pf.x, pf.y, pf.w, pf.h);

    const speedPx = pf.h * BASE_NOTE_SPEED * (noteSpeed / NOTE_SPEED_DIVISOR);
    const sizeScale = Math.max(0.5, Math.min(2.0, Number(noteSize) || 1.0));
    const noteW = Math.max(28, pf.w * 0.118 * sizeScale);
    const noteH = Math.max(6, noteW * 0.115);
    const maxVisibleDist = Math.max(lw, lh) * 1.8;
    const introAlpha =
      isPlaying && chartTime < -LEAD_IN_SEC + 0.45
        ? Math.max(0, Math.min(1, (chartTime + LEAD_IN_SEC) / 0.45))
        : 1;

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
        const lineLen = Math.max(lw, lh) * 2.2;
        ctx.beginPath();
        ctx.moveTo(-lineLen, 0);
        ctx.lineTo(lineLen, 0);
        ctx.stroke();
        ctx.restore();
      }

      // Draw Notes belonging to this line (Note-Only Effects apply here, never to the judge line)
      const nfx = evaluateNoteEffects(line, chartTime);
      const blinkAlpha =
        nfx.blinkFreq > 0
          ? 0.12 + 0.88 * (0.5 + 0.5 * Math.sin(chartTime * nfx.blinkFreq * Math.PI * 2))
          : 1;
      const finalNoteAlpha = introAlpha * nfx.noteAlpha * blinkAlpha;

      if (finalNoteAlpha > 0.01) {
        const approachDist = pf.h * 1.15;
        ctx.save();
        ctx.globalAlpha = finalNoteAlpha;
        const states = judgeState.noteStates[lineIdx] || [];
        for (let i = 0; i < states.length; i++) {
          const st = states[i];
          if (st.status === 'judged') continue;

          const note = st.note;
          const dir = note.above ? -1 : 1; // above: approaches from -Y (top), false: from +Y (bottom)
          let nx = note.positionX * pf.w;

          const applyNoteEasing = (rawDist) => {
            if (!note.easing || rawDist < 0 || rawDist > approachDist) {
              return { dist: rawDist, xPx: note.positionX * pf.w };
            }
            const progress = 1 - rawDist / approachDist;
            const k = (easings[note.easing.easing] || easings.linear)(progress);
            const xPx =
              note.easing.startX !== null
                ? (note.easing.startX + (note.positionX - note.easing.startX) * k) * pf.w
                : note.positionX * pf.w;
            const dist = note.easing.mode === 'all' ? (1 - k) * approachDist : rawDist;
            return { dist, xPx };
          };

          const computeFxOffset = (nyVal) => {
            let dx = 0;
            let dy = 0;
            if (nfx.shakeAmp > 0) {
              dx += Math.sin(chartTime * 55 + i * 2.1) * nfx.shakeAmp;
              dy += Math.cos(chartTime * 47 + i * 1.7) * nfx.shakeAmp * 0.35;
            }
            if (nfx.waveAmp > 0) {
              const atten = Math.min(1, Math.abs(nyVal) / (pf.h * 0.25));
              dx += Math.sin(Math.abs(nyVal) * 0.03 + chartTime * 8) * nfx.waveAmp * atten;
            }
            return { dx, dy };
          };

          if (note.type === 'hold') {
            const rawHeadDist = (note.hitFloorPos - ls.floorPos) * note.speed * speedPx;
            const rawTailDist = (note.endFloorPos - ls.floorPos) * note.speed * speedPx;
            const clippedRawHead = st.status === 'holding' ? 0 : rawHeadDist;
            if (rawTailDist < -40 && clippedRawHead < -40) continue;
            if (clippedRawHead > maxVisibleDist) continue;

            const easedHead = applyNoteEasing(Math.max(0, clippedRawHead));
            const easedTail = applyNoteEasing(Math.max(0, rawTailDist));
            nx = st.status === 'holding' ? note.positionX * pf.w : easedHead.xPx;

            const yHead = dir * easedHead.dist;
            const yTail = dir * easedTail.dist;
            const fxOff = computeFxOffset(yHead);
            const topY = Math.min(yHead, yTail) + fxOff.dy;
            const bodyH = Math.abs(yTail - yHead);

            if (bodyH > 0.5) {
              const bw = noteW * 0.86;
              const bx = nx + fxOff.dx - bw * 0.5;
              const bodyGrad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
              bodyGrad.addColorStop(0, 'rgba(92, 224, 255, 0.72)');
              bodyGrad.addColorStop(0.2, 'rgba(66, 212, 255, 0.42)');
              bodyGrad.addColorStop(0.8, 'rgba(66, 212, 255, 0.42)');
              bodyGrad.addColorStop(1, 'rgba(92, 224, 255, 0.72)');
              ctx.fillStyle = bodyGrad;
              ctx.fillRect(bx, topY, bw, bodyH);

              // Crisp Phigros-style side edge rails & chamfered tail cap
              ctx.fillStyle = 'rgba(205, 246, 255, 0.92)';
              ctx.fillRect(bx, topY, 2, bodyH);
              ctx.fillRect(bx + bw - 2, topY, 2, bodyH);
              this._traceChamferBar(ctx, nx + fxOff.dx, yTail + fxOff.dy, bw + 2, 4, 2);
              ctx.fillStyle = '#9be8ff';
              ctx.fill();
            }

            if (st.status !== 'holding') {
              this._drawNoteCap(ctx, nx + fxOff.dx, yHead + fxOff.dy, noteW, noteH, 'hold', note.isMulti);
            }
          } else {
            const rawDist = (note.hitFloorPos - ls.floorPos) * note.speed * speedPx;
            if (rawDist < -maxVisibleDist * 0.25 || rawDist > maxVisibleDist) continue;
            const eased = applyNoteEasing(rawDist);
            nx = eased.xPx;
            const ny = dir * eased.dist;
            const fxOff = computeFxOffset(ny);
            this._drawNoteCap(ctx, nx + fxOff.dx, ny + fxOff.dy, noteW, noteH, note.type, note.isMulti);
          }
        }
        ctx.restore();
      }

      ctx.restore();
    }

    // 4. Hit Effects (crisp geometric diamond/square + 6 sparks)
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

      const cx = pf.x + fx.lineX * pf.w + fx.localX * pf.w * Math.cos(fx.angleRad);
      const cy = pf.y + fx.lineY * pf.h + fx.localX * pf.w * Math.sin(fx.angleRad);
      const size = noteW * (0.42 + t * 0.55);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(fx.angleRad + t * 0.4);
      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(-size * 0.5, -size * 0.5, size, size);

      const sparkR = size * (0.65 + t * 0.58);
      ctx.fillStyle = color;
      for (let s = 0; s < 6; s++) {
        const a = (s * Math.PI) / 3 + t * 0.25;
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

  _traceChamferBar(ctx, x, y, w, h, bevel) {
    const hw = w * 0.5;
    const hh = h * 0.5;
    const b = Math.min(hw * 0.45, Math.max(1, bevel));
    ctx.beginPath();
    ctx.moveTo(x - hw + b, y - hh);
    ctx.lineTo(x + hw - b, y - hh);
    ctx.lineTo(x + hw, y);
    ctx.lineTo(x + hw - b, y + hh);
    ctx.lineTo(x - hw + b, y + hh);
    ctx.lineTo(x - hw, y);
    ctx.closePath();
  }

  _drawNoteCap(ctx, x, y, w, h, type, isMulti) {
    const isDrag = type === 'drag';
    const isFlick = type === 'flick';
    const drawW = isDrag ? w * 0.94 : w;
    const drawH = isDrag ? h * 0.72 : h;
    const bevel = isDrag ? drawH * 0.65 : drawH * 0.48;

    const baseColor = isDrag
      ? '#ffe44d'
      : isFlick
        ? '#ff4f76'
        : '#3dd8ff';
    const coreColor = isDrag
      ? '#fffbe0'
      : isFlick
        ? '#ffe8ee'
        : '#ebfbff';

    ctx.save();

    // High-visibility Phigros gold double-highlight for simultaneous notes
    if (isMulti) {
      this._traceChamferBar(ctx, x, y, drawW + 9, drawH + 8, bevel + 2.5);
      ctx.fillStyle = '#06080d';
      ctx.fill();

      this._traceChamferBar(ctx, x, y, drawW + 7, drawH + 6, bevel + 2);
      ctx.fillStyle = '#ffe45e';
      ctx.fill();

      this._traceChamferBar(ctx, x, y, drawW + 2.5, drawH + 2.5, bevel + 0.8);
      ctx.fillStyle = '#090b10';
      ctx.fill();
    } else {
      this._traceChamferBar(ctx, x, y, drawW + 2, drawH + 2, bevel + 0.5);
      ctx.fillStyle = '#090b10';
      ctx.fill();
    }

    // Main chamfered Phigros bar
    this._traceChamferBar(ctx, x, y, drawW, drawH, bevel);
    ctx.fillStyle = baseColor;
    ctx.fill();

    // Crisp inner core highlight stripe
    const coreW = drawW * 0.82;
    const coreH = Math.max(1.8, drawH * 0.34);
    this._traceChamferBar(ctx, x, y, coreW, coreH, coreH * 0.45);
    ctx.fillStyle = coreColor;
    ctx.fill();

    if (isFlick) {
      // Flanking wing accents + sharp center diamond notch
      ctx.fillStyle = '#ffd0db';
      ctx.fillRect(x - drawW * 0.32, y - drawH * 0.14, drawW * 0.12, drawH * 0.28);
      ctx.fillRect(x + drawW * 0.20, y - drawH * 0.14, drawW * 0.12, drawH * 0.28);

      const ds = drawH * 0.62;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(x, y - ds);
      ctx.lineTo(x + ds * 1.45, y);
      ctx.lineTo(x, y + ds);
      ctx.lineTo(x - ds * 1.45, y);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  _drawHUD(ctx, { judgeState, chartTime, totalDuration, autoPlay, silentMode, meta }) {
    const lw = this.logicalW;
    const lh = this.logicalH;
    const progress = totalDuration > 0 ? Math.max(0, Math.min(1, chartTime / totalDuration)) : 0;

    // Top progress bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(0, 0, lw, 3);
    ctx.fillStyle = COLORS.lineFC;
    ctx.fillRect(0, 0, lw * progress, 3);

    // Score top-right
    const scoreStr = String(judgeState.score).padStart(7, '0');
    ctx.fillStyle = COLORS.text;
    ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(scoreStr, lw - 20, 16);

    // Badges under score
    const badges = [];
    if (autoPlay) badges.push('AUTO');
    if (silentMode) badges.push('SILENT TEST');
    if (badges.length > 0) {
      ctx.fillStyle = COLORS.textMuted;
      ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(badges.join(' / '), lw - 20, 44);
    }

    // Center Combo
    if (judgeState.combo >= 3) {
      ctx.textAlign = 'center';
      ctx.fillStyle = COLORS.text;
      ctx.font = '700 32px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(String(judgeState.combo), lw * 0.5, 16);

      ctx.fillStyle = COLORS.textMuted;
      ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('COMBO', lw * 0.5, 52);
    }

    // Judgement text feedback below combo
    if (judgeState.lastJudgement) {
      const fb = judgeState.lastJudgement;
      const alpha = Math.max(0, 1 - fb.age / fb.duration);
      const fbColor =
        fb.result === 'perfect'
          ? COLORS.perfect
          : fb.result === 'good'
            ? COLORS.good
            : COLORS.bad;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.fillStyle = fbColor;
      ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(fb.text, lw * 0.5, 70);
      if (fb.timing) {
        ctx.fillStyle = COLORS.textMuted;
        ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(fb.timing, lw * 0.5, 86);
      }
      ctx.restore();
    }

    // Bottom info
    ctx.textBaseline = 'bottom';
    ctx.font = '500 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(238, 241, 246, 0.65)';
    ctx.textAlign = 'left';
    ctx.fillText(meta.title || 'Untitled', 18, lh - 14);
    ctx.textAlign = 'right';
    ctx.fillText(meta.difficulty || 'IN', lw - 18, lh - 14);
  }
}
