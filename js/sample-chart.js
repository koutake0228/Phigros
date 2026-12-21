export const SAMPLE_META = {
  title: 'Prototype Demo (Silent)',
  composer: 'No Audio (Test Chart)',
  charter: 'Phigros Web Prototype',
  difficulty: 'IN Lv.11',
  offsetMs: 0,
};

// 128 BPM -> 1 beat = 0.46875s
const B = 60 / 128;

export const SAMPLE_CHART = {
  bpm: 128,
  offsetMs: 0,
  judgeLines: [
    // Line 0: Main line with movement, tilt, Tap / Drag / Hold / Flick & chords
    {
      moveEvents: [
        { startTime: 0, endTime: 4 * B, startX: 0.5, endX: 0.5, startY: 0.78, endY: 0.78, easing: 'linear' },
        { startTime: 8 * B, endTime: 12 * B, startX: 0.5, endX: 0.5, startY: 0.78, endY: 0.68, easing: 'easeInOutQuad' },
        { startTime: 16 * B, endTime: 20 * B, startX: 0.5, endX: 0.5, startY: 0.68, endY: 0.52, easing: 'easeInOutCubic' },
        { startTime: 32 * B, endTime: 36 * B, startX: 0.5, endX: 0.5, startY: 0.52, endY: 0.78, easing: 'easeOutCubic' },
      ],
      rotateEvents: [
        { startTime: 0, endTime: 8 * B, start: 0, end: 0, easing: 'linear' },
        { startTime: 12 * B, endTime: 16 * B, start: 0, end: -10, easing: 'easeInOutSine' },
        { startTime: 20 * B, endTime: 24 * B, start: -10, end: 12, easing: 'easeInOutSine' },
        { startTime: 28 * B, endTime: 32 * B, start: 12, end: 0, easing: 'easeOutQuad' },
      ],
      alphaEvents: [
        { startTime: 0, endTime: 1, start: 1, end: 1, easing: 'linear' },
      ],
      speedEvents: [
        { startTime: 0, endTime: 16 * B, value: 1.0 },
        { startTime: 16 * B, endTime: 24 * B, value: 1.25 },
        { startTime: 24 * B, endTime: 60 * B, value: 1.0 },
      ],
      notes: [
        { type: 'tap', time: 2 * B, positionX: -0.25, above: true },
        { type: 'tap', time: 3 * B, positionX: 0.25, above: true },
        { type: 'tap', time: 4 * B, positionX: -0.12, above: true },
        { type: 'tap', time: 4 * B, positionX: 0.12, above: true },
        { type: 'flick', time: 5.5 * B, positionX: 0.0, above: true },

        { type: 'hold', time: 7 * B, holdDuration: 2 * B, positionX: -0.28, above: true },
        { type: 'drag', time: 8 * B, positionX: 0.18, above: true },
        { type: 'drag', time: 8.5 * B, positionX: 0.26, above: true },
        { type: 'drag', time: 9 * B, positionX: 0.18, above: true },

        { type: 'tap', time: 11 * B, positionX: -0.2, above: true },
        { type: 'tap', time: 12 * B, positionX: 0.2, above: true },
        { type: 'flick', time: 13.5 * B, positionX: 0.0, above: true },

        // Reverse notes (from below) while line is raised
        { type: 'tap', time: 18 * B, positionX: -0.22, above: false },
        { type: 'tap', time: 19 * B, positionX: 0.22, above: false },
        { type: 'hold', time: 20 * B, holdDuration: 2 * B, positionX: 0.0, above: false },
        { type: 'flick', time: 23 * B, positionX: -0.25, above: true },
        { type: 'flick', time: 23 * B, positionX: 0.25, above: true },

        // Finale chord sequence
        { type: 'tap', time: 34 * B, positionX: -0.3, above: true },
        { type: 'tap', time: 35 * B, positionX: 0.0, above: true },
        { type: 'tap', time: 36 * B, positionX: 0.3, above: true },
        { type: 'hold', time: 38 * B, holdDuration: 3 * B, positionX: -0.18, above: true },
        { type: 'hold', time: 38 * B, holdDuration: 3 * B, positionX: 0.18, above: true },
        { type: 'flick', time: 42 * B, positionX: 0.0, above: true },
      ],
    },

    // Line 1: Upper reverse line descending and rotating
    {
      moveEvents: [
        { startTime: 0, endTime: 24 * B, startX: 0.5, endX: 0.5, startY: 0.22, endY: 0.22, easing: 'linear' },
        { startTime: 24 * B, endTime: 28 * B, startX: 0.5, endX: 0.5, startY: 0.22, endY: 0.42, easing: 'easeInOutCubic' },
        { startTime: 32 * B, endTime: 36 * B, startX: 0.5, endX: 0.5, startY: 0.42, endY: 0.22, easing: 'easeOutQuad' },
      ],
      rotateEvents: [
        { startTime: 24 * B, endTime: 32 * B, start: 0, end: 180, easing: 'easeInOutQuad' },
      ],
      alphaEvents: [
        { startTime: 0, endTime: 22 * B, start: 0, end: 0, easing: 'linear' },
        { startTime: 22 * B, endTime: 24 * B, start: 0, end: 0.9, easing: 'easeOutQuad' },
        { startTime: 33 * B, endTime: 35 * B, start: 0.9, end: 0, easing: 'easeInQuad' },
      ],
      speedEvents: [{ startTime: 0, endTime: 60 * B, value: 1.0 }],
      notes: [
        { type: 'tap', time: 25 * B, positionX: -0.2, above: false },
        { type: 'tap', time: 26 * B, positionX: 0.2, above: false },
        { type: 'drag', time: 27 * B, positionX: -0.1, above: false },
        { type: 'drag', time: 27.5 * B, positionX: 0.0, above: false },
        { type: 'drag', time: 28 * B, positionX: 0.1, above: false },
        { type: 'flick', time: 30 * B, positionX: 0.0, above: false },
      ],
    },

    // Line 2: Diagonal drag/flick sweep
    {
      moveEvents: [
        { startTime: 0, endTime: 60 * B, startX: 0.5, endX: 0.5, startY: 0.55, endY: 0.55, easing: 'linear' },
      ],
      rotateEvents: [
        { startTime: 14 * B, endTime: 18 * B, start: -25, end: 25, easing: 'easeInOutSine' },
      ],
      alphaEvents: [
        { startTime: 0, endTime: 13 * B, start: 0, end: 0, easing: 'linear' },
        { startTime: 13 * B, endTime: 14 * B, start: 0, end: 0.85, easing: 'linear' },
        { startTime: 18 * B, endTime: 19 * B, start: 0.85, end: 0, easing: 'linear' },
      ],
      speedEvents: [{ startTime: 0, endTime: 60 * B, value: 1.1 }],
      notes: [
        { type: 'drag', time: 15 * B, positionX: -0.24, above: true },
        { type: 'drag', time: 15.5 * B, positionX: -0.08, above: true },
        { type: 'drag', time: 16 * B, positionX: 0.08, above: true },
        { type: 'drag', time: 16.5 * B, positionX: 0.24, above: true },
        { type: 'flick', time: 17.5 * B, positionX: 0.0, above: true },
      ],
    },
  ],
};
