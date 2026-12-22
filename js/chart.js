import { DEFAULT_NOTE_SPEED } from './constants.js';

export const EASE_TYPES = [
  'linear',
  'sine',
  'quad',
  'cubic',
  'quart',
  'quint',
  'expo',
  'circ',
  'back',
  'elastic',
  'bounce',
];

export const EASE_DIRS = ['in', 'out', 'inOut'];

function bounceOut(t) {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
}

const easeInMap = {
  sine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  quad: (t) => t * t,
  cubic: (t) => t * t * t,
  quart: (t) => t * t * t * t,
  quint: (t) => t * t * t * t * t,
  expo: (t) => (t === 0 ? 0 : Math.pow(2, 10 * t - 10)),
  circ: (t) => 1 - Math.sqrt(Math.max(0, 1 - t * t)),
  back: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return c3 * t * t * t - c1 * t * t;
  },
  elastic: (t) => {
    if (t === 0 || t === 1) return t;
    const c4 = (2 * Math.PI) / 3;
    return -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * c4);
  },
  bounce: (t) => 1 - bounceOut(1 - t),
};

export const easings = {
  linear: (t) => t,
};

for (const [key, inFn] of Object.entries(easeInMap)) {
  const cap = key.charAt(0).toUpperCase() + key.slice(1);
  easings[`easeIn${cap}`] = inFn;
  easings[`easeOut${cap}`] = (t) => 1 - inFn(1 - t);
  easings[`easeInOut${cap}`] = (t) =>
    t < 0.5 ? inFn(t * 2) / 2 : 1 - inFn((1 - t) * 2) / 2;
}

export function formatEasingName(easeType = 'linear', easeDir = 'inOut') {
  if (!easeType || easeType === 'linear') return 'linear';
  const capType = easeType.charAt(0).toUpperCase() + easeType.slice(1);
  const dirCap = easeDir === 'in' ? 'In' : easeDir === 'out' ? 'Out' : 'InOut';
  const name = `ease${dirCap}${capType}`;
  return easings[name] ? name : 'linear';
}

export function parseEasingName(name) {
  if (!name || name === 'linear') {
    return { easeType: 'linear', easeDir: 'inOut' };
  }
  const m = String(name).match(/^ease(InOut|In|Out)([A-Za-z]+)$/);
  if (!m) return { easeType: 'linear', easeDir: 'inOut' };
  const dir = m[1] === 'In' ? 'in' : m[1] === 'Out' ? 'out' : 'inOut';
  const type = m[2].toLowerCase();
  if (!EASE_TYPES.includes(type)) return { easeType: 'linear', easeDir: 'inOut' };
  return { easeType: type, easeDir: dir };
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function sortByStartTime(arr) {
  return [...(arr || [])].sort((a, b) => (a.startTime ?? 0) - (b.startTime ?? 0));
}

function buildFloorSegments(speedEvents) {
  const sorted = sortByStartTime(speedEvents);
  if (sorted.length === 0) {
    return [{ startTime: -100, endTime: 1e6, value: 1.0, floorStart: -100 }];
  }
  const segments = [];
  let floorPos = 0;
  let prevTime = 0;

  if ((sorted[0].startTime ?? 0) > 0) {
    segments.push({
      startTime: -100,
      endTime: sorted[0].startTime,
      value: 1.0,
      floorStart: -100,
    });
    floorPos = sorted[0].startTime;
    prevTime = sorted[0].startTime;
  } else if ((sorted[0].startTime ?? 0) <= 0) {
    const firstVal = Number(sorted[0].value ?? 1.0);
    floorPos = (sorted[0].startTime ?? 0) * firstVal;
    prevTime = sorted[0].startTime ?? 0;
  }

  for (let i = 0; i < sorted.length; i++) {
    const ev = sorted[i];
    const start = Number(ev.startTime ?? prevTime);
    const nextStart = i + 1 < sorted.length ? Number(sorted[i + 1].startTime) : 1e6;
    const end = ev.endTime !== undefined ? Math.max(start, Number(ev.endTime)) : nextStart;
    const val = Number(ev.value ?? 1.0);

    if (start > prevTime) {
      segments.push({
        startTime: prevTime,
        endTime: start,
        value: 1.0,
        floorStart: floorPos,
      });
      floorPos += (start - prevTime) * 1.0;
    }

    segments.push({
      startTime: start,
      endTime: end,
      value: val,
      floorStart: floorPos,
    });
    floorPos += (end - start) * val;
    prevTime = end;
  }

  return segments;
}

export function getFloorPosition(line, time) {
  const segs = line.floorSegments;
  if (!segs || segs.length === 0) return time;

  // Binary search or linear scan (segments are usually few)
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (time <= s.endTime || i === segs.length - 1) {
      return s.floorStart + (time - s.startTime) * s.value;
    }
  }
  return time;
}

function evalScalarEvents(events, time, defaultValue) {
  if (!events || events.length === 0) return defaultValue;
  if (time <= events[0].startTime) return Number(events[0].start ?? defaultValue);

  let lastVal = Number(events[0].start ?? defaultValue);
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (time < ev.startTime) return lastVal;
    const end = ev.endTime ?? ev.startTime;
    if (time <= end && end > ev.startTime) {
      const progress = clamp01((time - ev.startTime) / (end - ev.startTime));
      const easeFn = easings[ev.easing] || easings.linear;
      const k = easeFn(progress);
      return Number(ev.start) + (Number(ev.end) - Number(ev.start)) * k;
    }
    lastVal = Number(ev.end ?? ev.start);
  }
  return lastVal;
}

function evalMoveEvents(events, time) {
  if (!events || events.length === 0) return { x: 0.5, y: 0.75 };
  if (time <= events[0].startTime) {
    return {
      x: Number(events[0].startX ?? 0.5),
      y: Number(events[0].startY ?? 0.75),
    };
  }

  let lastX = Number(events[0].startX ?? 0.5);
  let lastY = Number(events[0].startY ?? 0.75);
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (time < ev.startTime) return { x: lastX, y: lastY };
    const end = ev.endTime ?? ev.startTime;
    if (time <= end && end > ev.startTime) {
      const progress = clamp01((time - ev.startTime) / (end - ev.startTime));
      const easeFn = easings[ev.easing] || easings.linear;
      const k = easeFn(progress);
      return {
        x: Number(ev.startX) + (Number(ev.endX) - Number(ev.startX)) * k,
        y: Number(ev.startY) + (Number(ev.endY) - Number(ev.startY)) * k,
      };
    }
    lastX = Number(ev.endX ?? ev.startX);
    lastY = Number(ev.endY ?? ev.startY);
  }
  return { x: lastX, y: lastY };
}

export function evaluateLine(line, time) {
  const pos = evalMoveEvents(line.moveEvents, time);
  const angleDeg = evalScalarEvents(line.rotateEvents, time, 0);
  const alpha = clamp01(evalScalarEvents(line.alphaEvents, time, 1));
  const floorPos = getFloorPosition(line, time);
  return {
    x: pos.x,
    y: pos.y,
    angleDeg,
    angleRad: (angleDeg * Math.PI) / 180,
    alpha,
    floorPos,
  };
}

export function evaluateNoteEffects(line, time) {
  const effects = line.noteEffects;
  if (!effects || effects.length === 0) {
    return { noteAlpha: 1, shakeAmp: 0, waveAmp: 0, blinkFreq: 0 };
  }

  let noteAlpha = 1;
  let shakeAmp = 0;
  let waveAmp = 0;
  let blinkFreq = 0;

  for (let i = 0; i < effects.length; i++) {
    const ev = effects[i];
    const start = ev.startTime;
    const end = ev.endTime;
    const easeFn = easings[ev.easing] || easings.linear;

    if (ev.kind === 'fade') {
      if (time < start) continue;
      if (time >= end || end <= start) {
        noteAlpha = clamp01(ev.intensity);
      } else {
        const k = easeFn(clamp01((time - start) / (end - start)));
        noteAlpha = clamp01(noteAlpha + (ev.intensity - noteAlpha) * k);
      }
      continue;
    }

    if (time < start || time > end) continue;
    const env = end > start ? easeFn(clamp01((time - start) / (end - start))) : 1;

    if (ev.kind === 'shake') {
      shakeAmp = Math.max(shakeAmp, ev.intensity * (0.35 + 0.65 * Math.sin(env * Math.PI)));
    } else if (ev.kind === 'wave') {
      waveAmp = Math.max(waveAmp, ev.intensity * (0.35 + 0.65 * Math.sin(env * Math.PI)));
    } else if (ev.kind === 'blink') {
      blinkFreq = Math.max(blinkFreq, ev.intensity);
    }
  }

  return { noteAlpha, shakeAmp, waveAmp, blinkFreq };
}

export function normalizeChart(rawChart, meta = {}) {
  if (!rawChart || !Array.isArray(rawChart.judgeLines)) {
    throw new Error('譜面に judgeLines 配列がありません。');
  }

  const allNotes = [];
  let maxNoteEndTime = 0;

  const judgeLines = rawChart.judgeLines.map((rawLine, lineIndex) => {
    const line = {
      id: lineIndex,
      name: rawLine.name || `Line ${lineIndex + 1}`,
      moveEvents: sortByStartTime(rawLine.moveEvents),
      rotateEvents: sortByStartTime(rawLine.rotateEvents),
      alphaEvents: sortByStartTime(rawLine.alphaEvents),
      speedEvents: sortByStartTime(rawLine.speedEvents),
      noteEffects: sortByStartTime(rawLine.noteEffects).map((fx) => ({
        startTime: Number(fx.startTime || 0),
        endTime: Math.max(Number(fx.startTime || 0), Number(fx.endTime ?? fx.startTime ?? 0)),
        kind: ['shake', 'fade', 'blink', 'wave'].includes(fx.kind) ? fx.kind : 'shake',
        intensity: Number(fx.intensity ?? (fx.kind === 'fade' ? 0 : 8)),
        easing: fx.easing || 'linear',
      })),
      floorSegments: [],
      notes: [],
    };
    line.floorSegments = buildFloorSegments(line.speedEvents);

    const rawNotes = [...(rawLine.notes || [])].sort((a, b) => Number(a.time) - Number(b.time));
    line.notes = rawNotes.map((n, noteIndex) => {
      const type = String(n.type || 'tap').toLowerCase();
      const time = Number(n.time) || 0;
      const holdDuration = type === 'hold' ? Math.max(0.05, Number(n.holdDuration ?? n.duration ?? 0.4)) : 0;
      const endTime = time + holdDuration;
      if (endTime > maxNoteEndTime) maxNoteEndTime = endTime;

      let easing = null;
      if (n.easing && typeof n.easing === 'object' && n.easing.mode && n.easing.mode !== 'none') {
        easing = {
          mode: n.easing.mode === 'all' ? 'all' : 'xOnly',
          easing: n.easing.easing || 'linear',
          startX: n.easing.startX !== null && n.easing.startX !== undefined ? Number(n.easing.startX) : null,
        };
      }

      const noteObj = {
        uid: `${lineIndex}_${noteIndex}`,
        lineIndex,
        type,
        time,
        endTime,
        holdDuration,
        positionX: Number(n.positionX ?? 0),
        above: n.above !== false,
        speed: Math.max(0.05, Math.min(10, Number(n.speed ?? 1.0) || 1.0)),
        easing,
        hitFloorPos: getFloorPosition(line, time),
        endFloorPos: type === 'hold' ? getFloorPosition(line, endTime) : 0,
        isMulti: false,
      };
      allNotes.push(noteObj);
      return noteObj;
    });

    return line;
  });

  // Mark simultaneous notes across all lines
  allNotes.sort((a, b) => a.time - b.time);
  for (let i = 0; i < allNotes.length; i++) {
    if (i + 1 < allNotes.length && Math.abs(allNotes[i + 1].time - allNotes[i].time) < 0.005) {
      allNotes[i].isMulti = true;
      allNotes[i + 1].isMulti = true;
    }
  }

  const rawSpeed = Number(rawChart.noteSpeed ?? meta.noteSpeed ?? DEFAULT_NOTE_SPEED);
  const isLegacyMultiplier =
    rawChart.speedScale !== 10 &&
    meta.speedScale !== 10 &&
    Number.isFinite(rawSpeed) &&
    rawSpeed > 0 &&
    rawSpeed <= 3.5;
  const scaledSpeed = isLegacyMultiplier ? Math.round(rawSpeed * 100) / 10 : rawSpeed;
  const noteSpeed = Math.max(
    1,
    Math.min(100, Number.isFinite(scaledSpeed) ? scaledSpeed : DEFAULT_NOTE_SPEED)
  );

  return {
    bpm: Number(rawChart.bpm || meta.bpm || 120),
    offsetMs: Number(rawChart.offsetMs ?? meta.offsetMs ?? 0),
    noteSpeed,
    speedScale: 10,
    judgeLines,
    totalNotes: allNotes.length,
    durationSec: Math.max(maxNoteEndTime + 2.0, 4.0),
  };
}
