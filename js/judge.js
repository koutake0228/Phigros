import { HIT_HALF_WIDTH, JUDGE_WINDOWS, RANKS, SCORE } from './constants.js';

export class JudgeEngine {
  constructor(chart) {
    this.chart = chart;
    this.reset();
  }

  reset() {
    this.perfect = 0;
    this.good = 0;
    this.bad = 0;
    this.miss = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.score = 0;
    this.accuracy = 1.0;
    this.allPerfect = true;
    this.fullCombo = true;
    this.hitEffects = [];
    this.lastJudgement = null;

    this.noteStates = this.chart.judgeLines.map((line) =>
      line.notes.map((note) => ({
        note,
        status: 'pending', // 'pending' | 'holding' | 'judged'
        headResult: null,
        lastSparkTime: -10,
        dragCaught: false,
        flickCaught: false,
        releaseTime: null,
      }))
    );
  }

  _projectPointer(pointer, lineState) {
    const dx = pointer.x - lineState.x;
    const dy = pointer.y - lineState.y;
    const cos = Math.cos(lineState.angleRad);
    const sin = Math.sin(lineState.angleRad);
    return {
      localX: dx * cos + dy * sin,
      localY: -dx * sin + dy * cos,
    };
  }

  _spawnEffect(lineState, localX, result) {
    const cos = Math.cos(lineState.angleRad);
    const sin = Math.sin(lineState.angleRad);
    this.hitEffects.push({
      x: lineState.x + localX * cos,
      y: lineState.y + localX * sin,
      angleRad: lineState.angleRad,
      result,
      age: 0,
      duration: 0.42,
    });
  }

  _setFeedback(result, timing = '') {
    this.lastJudgement = {
      text: result.toUpperCase(),
      result,
      timing,
      age: 0,
      duration: 0.45,
    };
  }

  _recordResult(state, result, lineState, spawnSpark = true, timing = '') {
    state.status = 'judged';
    if (result === 'perfect') {
      this.perfect++;
      this.combo++;
    } else if (result === 'good') {
      this.good++;
      this.combo++;
      this.allPerfect = false;
    } else if (result === 'bad') {
      this.bad++;
      this.combo = 0;
      this.allPerfect = false;
      this.fullCombo = false;
    } else {
      this.miss++;
      this.combo = 0;
      this.allPerfect = false;
      this.fullCombo = false;
    }

    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }
    if (spawnSpark && result !== 'miss') {
      this._spawnEffect(lineState, state.note.positionX, result);
    }
    this._setFeedback(result, timing);
    this._recomputeScore();
  }

  _recomputeScore() {
    const total = this.chart.totalNotes;
    if (total <= 0) {
      this.score = 0;
      this.accuracy = 1.0;
      return;
    }
    const weightedHits = this.perfect + this.good * SCORE.GOOD_WEIGHT;
    const accRatio = weightedHits / total;
    const comboRatio = this.maxCombo / total;
    this.score = Math.round(SCORE.ACC_MAX * accRatio + SCORE.COMBO_MAX * comboRatio);

    const judgedCount = this.perfect + this.good + this.bad + this.miss;
    this.accuracy = judgedCount > 0 ? weightedHits / judgedCount : 1.0;
  }

  update(chartTime, lineStates, pointers, { autoPlay = false, dt = 0.016, onHit = null } = {}) {
    for (let i = this.hitEffects.length - 1; i >= 0; i--) {
      this.hitEffects[i].age += dt;
      if (this.hitEffects[i].age >= this.hitEffects[i].duration) {
        this.hitEffects.splice(i, 1);
      }
    }

    if (this.lastJudgement) {
      this.lastJudgement.age += dt;
      if (this.lastJudgement.age >= this.lastJudgement.duration) {
        this.lastJudgement = null;
      }
    }

    const projectedByLine = this.chart.judgeLines.map((_, lineIdx) => {
      const ls = lineStates[lineIdx];
      return pointers.map((p) => ({
        pointer: p,
        ...this._projectPointer(p, ls),
      }));
    });

    // Pointer-first best-match for Tap & Hold heads (prevents note stealing)
    if (!autoPlay) {
      for (let pIdx = 0; pIdx < pointers.length; pIdx++) {
        const ptr = pointers[pIdx];
        if (!ptr.isNew || ptr.consumedTap) continue;

        let best = null;
        for (let lineIdx = 0; lineIdx < this.noteStates.length; lineIdx++) {
          const lp = projectedByLine[lineIdx][pIdx];
          const states = this.noteStates[lineIdx];

          for (let i = 0; i < states.length; i++) {
            const st = states[i];
            if (st.status !== 'pending') continue;
            const note = st.note;
            if (note.type !== 'tap' && note.type !== 'hold') continue;

            const distX = Math.abs(lp.localX - note.positionX);
            if (distX > HIT_HALF_WIDTH) continue;

            const delta = chartTime - note.time; // <0 early, >0 late
            const limit = note.type === 'tap' ? JUDGE_WINDOWS.BAD : JUDGE_WINDOWS.GOOD;
            if (delta < -limit || delta > limit) continue;

            if (!best) {
              best = { lineIdx, st, distX, delta };
            } else {
              const timeDiff = note.time - best.st.note.time;
              if (timeDiff < -0.02 || (Math.abs(timeDiff) <= 0.02 && distX < best.distX)) {
                best = { lineIdx, st, distX, delta };
              }
            }
          }
        }

        if (best) {
          ptr.consumedTap = true;
          const { lineIdx, st, delta } = best;
          const ls = lineStates[lineIdx];
          const absDelta = Math.abs(delta);
          const timing = delta < 0 ? 'EARLY' : 'LATE';
          const result =
            absDelta <= JUDGE_WINDOWS.PERFECT
              ? 'perfect'
              : absDelta <= JUDGE_WINDOWS.GOOD
                ? 'good'
                : 'bad';

          if (st.note.type === 'hold') {
            st.status = 'holding';
            st.headResult = result;
            st.lastSparkTime = chartTime;
            st.releaseTime = null;
            this._spawnEffect(ls, st.note.positionX, result);
            this._setFeedback(result, result === 'perfect' ? '' : timing);
            if (onHit && (result === 'perfect' || result === 'good')) {
              onHit(st.note.type, result);
            }
          } else {
            this._recordResult(st, result, ls, true, result === 'perfect' ? '' : timing);
            if (onHit && (result === 'perfect' || result === 'good')) {
              onHit(st.note.type, result);
            }
          }
        }
      }

      // Pointer-first best-match for Flick (strictly 1 flick gesture = 1 note)
      for (let pIdx = 0; pIdx < pointers.length; pIdx++) {
        const ptr = pointers[pIdx];
        if (!ptr.flickActive || ptr.consumedFlick) continue;

        let best = null;
        for (let lineIdx = 0; lineIdx < this.noteStates.length; lineIdx++) {
          const lp = projectedByLine[lineIdx][pIdx];
          const states = this.noteStates[lineIdx];

          for (let i = 0; i < states.length; i++) {
            const st = states[i];
            if (st.status !== 'pending' || st.flickCaught) continue;
            const note = st.note;
            if (note.type !== 'flick') continue;

            const distX = Math.abs(lp.localX - note.positionX);
            if (distX > HIT_HALF_WIDTH * 1.05) continue;

            const absDelta = Math.abs(chartTime - note.time);
            if (absDelta > JUDGE_WINDOWS.GOOD) continue;

            if (!best) {
              best = { lineIdx, st, distX };
            } else {
              const timeDiff = note.time - best.st.note.time;
              if (timeDiff < -0.02 || (Math.abs(timeDiff) <= 0.02 && distX < best.distX)) {
                best = { lineIdx, st, distX };
              }
            }
          }
        }

        if (best) {
          ptr.consumedFlick = true;
          ptr.flickActive = false;
          best.st.flickCaught = true;
          if (chartTime >= best.st.note.time) {
            this._recordResult(best.st, 'perfect', lineStates[best.lineIdx], true);
            if (onHit) onHit('flick', 'perfect');
          }
        }
      }
    }

    for (let lineIdx = 0; lineIdx < this.noteStates.length; lineIdx++) {
      const ls = lineStates[lineIdx];
      const states = this.noteStates[lineIdx];
      const linePointers = projectedByLine[lineIdx];

      for (let i = 0; i < states.length; i++) {
        const st = states[i];
        if (st.status === 'judged') continue;

        const note = st.note;
        const delta = chartTime - note.time;

        if (autoPlay) {
          if (st.status === 'pending' && chartTime >= note.time) {
            if (note.type === 'hold') {
              st.status = 'holding';
              st.headResult = 'perfect';
              st.lastSparkTime = chartTime;
              this._spawnEffect(ls, note.positionX, 'perfect');
              this._setFeedback('perfect');
              if (onHit) onHit(note.type, 'perfect');
            } else {
              this._recordResult(st, 'perfect', ls, true);
              if (onHit) onHit(note.type, 'perfect');
            }
          } else if (st.status === 'holding') {
            if (chartTime - st.lastSparkTime >= 0.14) {
              st.lastSparkTime = chartTime;
              this._spawnEffect(ls, note.positionX, 'perfect');
            }
            if (chartTime >= note.endTime) {
              this._recordResult(st, 'perfect', ls, true);
            }
          }
          continue;
        }

        // Hold sustain check with brief regrab grace
        if (st.status === 'holding') {
          if (chartTime >= note.endTime - JUDGE_WINDOWS.HOLD_TAIL_GRACE) {
            this._recordResult(st, st.headResult || 'perfect', ls, true);
            continue;
          }
          const stillHeld = linePointers.some(
            (lp) => Math.abs(lp.localX - note.positionX) <= HIT_HALF_WIDTH * 1.3
          );
          if (stillHeld) {
            st.releaseTime = null;
            if (chartTime - st.lastSparkTime >= 0.15) {
              st.lastSparkTime = chartTime;
              this._spawnEffect(ls, note.positionX, st.headResult || 'perfect');
            }
          } else {
            if (st.releaseTime === null) {
              st.releaseTime = chartTime;
            }
            if (chartTime - st.releaseTime > JUDGE_WINDOWS.HOLD_REGRAB_GRACE) {
              this._recordResult(st, 'miss', ls, false);
            }
          }
          continue;
        }

        // Drag pre-catch (±160ms) & completion
        if (note.type === 'drag') {
          if (Math.abs(delta) <= JUDGE_WINDOWS.GOOD) {
            const caught = linePointers.some(
              (lp) => Math.abs(lp.localX - note.positionX) <= HIT_HALF_WIDTH * 1.15
            );
            if (caught) st.dragCaught = true;
          }
          if (st.dragCaught && chartTime >= note.time) {
            this._recordResult(st, 'perfect', ls, true);
            if (onHit) onHit(note.type, 'perfect');
            continue;
          }
          if (!st.dragCaught && delta > JUDGE_WINDOWS.GOOD) {
            this._recordResult(st, 'miss', ls, false);
          }
          continue;
        }

        // Flick pre-catch completion & miss (matching is handled strictly 1:1 above)
        if (note.type === 'flick') {
          if (st.flickCaught && chartTime >= note.time) {
            this._recordResult(st, 'perfect', ls, true);
            if (onHit) onHit(note.type, 'perfect');
            continue;
          }
          if (!st.flickCaught && delta > JUDGE_WINDOWS.GOOD) {
            this._recordResult(st, 'miss', ls, false);
          }
          continue;
        }

        // Pending Tap / Hold late miss
        const missLimit = note.type === 'tap' ? JUDGE_WINDOWS.BAD : JUDGE_WINDOWS.GOOD;
        if (delta > missLimit) {
          this._recordResult(st, 'miss', ls, false);
        }
      }
    }
  }

  isFinished(chartTime, totalDuration) {
    if (chartTime < totalDuration) return false;
    return this.noteStates.every((line) => line.every((st) => st.status === 'judged'));
  }

  getRank() {
    if (this.chart.totalNotes > 0 && this.perfect === this.chart.totalNotes) {
      return 'φ';
    }
    for (const r of RANKS) {
      if (r.requireAllPerfect) continue;
      if (this.score >= r.minScore) return r.id;
    }
    return 'F';
  }

  getSummary() {
    return {
      score: this.score,
      accuracy: this.accuracy,
      rank: this.getRank(),
      perfect: this.perfect,
      good: this.good,
      bad: this.bad,
      miss: this.miss,
      combo: this.combo,
      maxCombo: this.maxCombo,
      allPerfect: this.allPerfect,
      fullCombo: this.fullCombo,
      totalNotes: this.chart.totalNotes,
    };
  }
}
