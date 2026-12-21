export const easings = {
  linear: (t) => t,
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => t * (2 - t),
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  easeInCubic: (t) => t * t * t,
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeInOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
};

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

export function normalizeChart(rawChart, meta = {}) {
  if (!rawChart || !Array.isArray(rawChart.judgeLines)) {
    throw new Error('譜面に judgeLines 配列がありません。');
  }

  const allNotes = [];
  let maxNoteEndTime = 0;

  const judgeLines = rawChart.judgeLines.map((rawLine, lineIndex) => {
    const line = {
      id: lineIndex,
      moveEvents: sortByStartTime(rawLine.moveEvents),
      rotateEvents: sortByStartTime(rawLine.rotateEvents),
      alphaEvents: sortByStartTime(rawLine.alphaEvents),
      speedEvents: sortByStartTime(rawLine.speedEvents),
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

      const noteObj = {
        uid: `${lineIndex}_${noteIndex}`,
        lineIndex,
        type,
        time,
        endTime,
        holdDuration,
        positionX: Number(n.positionX ?? 0),
        above: n.above !== false,
        speed: Number(n.speed ?? 1.0),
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

  const noteSpeed = Math.max(
    0.2,
    Math.min(4.0, Number(rawChart.noteSpeed ?? meta.noteSpeed ?? 1.0) || 1.0)
  );

  return {
    bpm: Number(rawChart.bpm || meta.bpm || 120),
    offsetMs: Number(rawChart.offsetMs ?? meta.offsetMs ?? 0),
    noteSpeed,
    judgeLines,
    totalNotes: allNotes.length,
    durationSec: Math.max(maxNoteEndTime + 2.0, 4.0),
  };
}
