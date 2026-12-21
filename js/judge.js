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

    this.noteStates = this.chart.judgeLines.map((line) =>
      line.notes.map((note) => ({
        note,
        status: 'pending', // 'pending' | 'holding' | 'judged'
        headResult: null,
        lastSparkTime: -10,
      }))
    );
  }

  _projectPointer(pointer, lineState) {
    if (pointer.isKeyboard) {
      return { localX: pointer.laneX, localY: 0 };
    }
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

  _recordResult(state, result, lineState, spawnSpark = true) {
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

  update(chartTime, lineStates, pointers, { autoPlay = false, dt = 0.016 } = {}) {
    // Advance hit effects
    for (let i = this.hitEffects.length - 1; i >= 0; i--) {
      this.hitEffects[i].age += dt;
      if (this.hitEffects[i].age >= this.hitEffects[i].duration) {
        this.hitEffects.splice(i, 1);
      }
    }

    // Pre-project pointers per line
    const projectedByLine = this.chart.judgeLines.map((_, lineIdx) => {
      const ls = lineStates[lineIdx];
      return pointers.map((p) => ({
        pointer: p,
        ...this._projectPointer(p, ls),
      }));
    });

    for (let lineIdx = 0; lineIdx < this.noteStates.length; lineIdx++) {
      const ls = lineStates[lineIdx];
      const states = this.noteStates[lineIdx];
      const linePointers = projectedByLine[lineIdx];

      for (let i = 0; i < states.length; i++) {
        const st = states[i];
        if (st.status === 'judged') continue;

        const note = st.note;
        const delta = chartTime - note.time; // >0 means late

        if (autoPlay) {
          if (st.status === 'pending' && chartTime >= note.time) {
            if (note.type === 'hold') {
              st.status = 'holding';
              st.headResult = 'perfect';
              st.lastSparkTime = chartTime;
              this._spawnEffect(ls, note.positionX, 'perfect');
            } else {
              this._recordResult(st, 'perfect', ls, true);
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

        // Manual judgment
        if (st.status === 'holding') {
          if (chartTime >= note.endTime - JUDGE_WINDOWS.HOLD_TAIL_GRACE) {
            this._recordResult(st, st.headResult || 'perfect', ls, true);
            continue;
          }
          const stillHeld = linePointers.some(
            (lp) => Math.abs(lp.localX - note.positionX) <= HIT_HALF_WIDTH * 1.25
          );
          if (!stillHeld) {
            this._recordResult(st, 'miss', ls, false);
          } else if (chartTime - st.lastSparkTime >= 0.15) {
            st.lastSparkTime = chartTime;
            this._spawnEffect(ls, note.positionX, st.headResult || 'perfect');
          }
          continue;
        }

        // Pending notes: check miss timeout
        const missThreshold = note.type === 'tap' ? JUDGE_WINDOWS.BAD : JUDGE_WINDOWS.GOOD;
        if (delta > missThreshold) {
          this._recordResult(st, 'miss', ls, false);
          continue;
        }

        const absDelta = Math.abs(delta);

        if (note.type === 'tap' || note.type === 'hold') {
          if (absDelta <= (note.type === 'tap' ? JUDGE_WINDOWS.BAD : JUDGE_WINDOWS.GOOD)) {
            const match = linePointers.find(
              (lp) =>
                lp.pointer.isNew &&
                !lp.pointer.consumedTap &&
                Math.abs(lp.localX - note.positionX) <= HIT_HALF_WIDTH
            );
            if (match) {
              match.pointer.consumedTap = true;
              const result =
                absDelta <= JUDGE_WINDOWS.PERFECT
                  ? 'perfect'
                  : absDelta <= JUDGE_WINDOWS.GOOD
                    ? 'good'
                    : 'bad';

              if (note.type === 'hold') {
                st.status = 'holding';
                st.headResult = result;
                st.lastSparkTime = chartTime;
                this._spawnEffect(ls, note.positionX, result);
              } else {
                this._recordResult(st, result, ls, true);
              }
            }
          }
        } else if (note.type === 'drag') {
          // Drag auto-collects at note time if any active pointer is within hit width
          if (absDelta <= JUDGE_WINDOWS.PERFECT && chartTime >= note.time - 0.025) {
            const match = linePointers.some(
              (lp) => Math.abs(lp.localX - note.positionX) <= HIT_HALF_WIDTH * 1.15
            );
            if (match) {
              this._recordResult(st, 'perfect', ls, true);
            }
          }
        } else if (note.type === 'flick') {
          if (absDelta <= JUDGE_WINDOWS.GOOD) {
            const match = linePointers.some(
              (lp) =>
                lp.pointer.flickActive &&
                Math.abs(lp.localX - note.positionX) <= HIT_HALF_WIDTH * 1.2
            );
            if (match) {
              this._recordResult(st, 'perfect', ls, true);
            }
          }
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
