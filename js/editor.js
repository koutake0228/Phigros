import { AudioEngine } from './audio.js';
import { COLORS, FIXED_LANES } from './constants.js';
import { loadEditorSession, saveEditorSession } from './draft-store.js';
import { detectAndParseFile, packPhi } from './phi-format.js';

const DRAFT_KEY = 'phigros_proto_editor_draft_v1';
const FIXED_LINE_Y = 0.78;
const PLAYHEAD_RATIO = 0.82;
const LANES = FIXED_LANES; // 6 lanes fixed

const canvas = document.getElementById('editor-canvas');
const ctx = canvas.getContext('2d');
const minimap = document.getElementById('ed-minimap');
const mctx = minimap.getContext('2d');
const audio = new AudioEngine();

const el = {
  fileInput: document.getElementById('ed-file-input'),
  btnLoad: document.getElementById('ed-btn-load'),
  btnTest: document.getElementById('ed-btn-test'),
  btnSidebar: document.getElementById('ed-btn-sidebar'),
  sidebar: document.querySelector('.ed-sidebar'),
  btnUndo: document.getElementById('ed-btn-undo'),
  btnRedo: document.getElementById('ed-btn-redo'),
  btnStop: document.getElementById('ed-btn-stop'),
  btnPlay: document.getElementById('ed-btn-play'),
  btnExportPhi: document.getElementById('ed-btn-export-phi'),
  btnExportJson: document.getElementById('ed-btn-export-json'),
  tools: document.getElementById('ed-tools'),
  laneSnap: document.getElementById('ed-lane-snap'),
  snap: document.getElementById('ed-snap'),
  rate: document.getElementById('ed-rate'),
  btnMetro: document.getElementById('ed-btn-metro'),
  zoom: document.getElementById('ed-zoom'),
  zoomVal: document.getElementById('ed-zoom-val'),
  title: document.getElementById('ed-title'),
  composer: document.getElementById('ed-composer'),
  difficulty: document.getElementById('ed-difficulty'),
  bpm: document.getElementById('ed-bpm'),
  offset: document.getElementById('ed-offset'),
  noteSpeed: document.getElementById('ed-note-speed'),
  noteSpeedVal: document.getElementById('ed-note-speed-val'),
  measures: document.getElementById('ed-measures'),
  jacketBox: document.getElementById('ed-jacket-box'),
  jacketStatus: document.getElementById('ed-jacket-status'),
  btnClearJacket: document.getElementById('ed-btn-clear-jacket'),
  audioStatus: document.getElementById('ed-audio-status'),
  btnClearAudio: document.getElementById('ed-btn-clear-audio'),
  noteCount: document.getElementById('ed-note-count'),
  timePos: document.getElementById('ed-time-pos'),
  msg: document.getElementById('ed-msg'),
  btnClear: document.getElementById('ed-btn-clear'),
};

const state = {
  tool: 'tap',
  laneSnap: 0.5,
  snapDiv: 16,
  playbackRate: 1.0,
  metronome: false,
  pxPerBeat: 104,
  currentBeat: 0,
  bpm: 128,
  offsetMs: 0,
  noteSpeed: 1.0,
  manualMeasures: 16,
  meta: {
    title: 'New Chart',
    composer: 'Unknown',
    charter: 'Editor',
    difficulty: 'IN Lv.12',
  },
  notes: [], // { id, type, lane, beat, endBeat }
  nextId: 1,
  undoStack: [],
  redoStack: [],
  audioAsset: null,
  jacketAsset: null,
  jacketUrl: null,
  hoverCell: null,
  holdDraft: null, // { lane, startBeat, endBeat, existingId }
  scrollDrag: null, // { startY, startBeat }
  minimapDragging: false,
  isPlaying: false,
  lastPlayedBeat: 0,
  width: 800,
  height: 600,
  miniW: 28,
  miniH: 600,
  dpr: 1,
};

function beatToSec(beat) {
  return beat * (60 / state.bpm);
}

function secToBeat(sec) {
  return sec * (state.bpm / 60);
}

function snapBeat(beat) {
  const step = 4 / state.snapDiv;
  return Math.max(0, Math.round(beat / step) * step);
}

function getSongEndBeat() {
  if (audio.hasAudio()) {
    return secToBeat(audio.getDuration());
  }
  return state.manualMeasures * 4;
}

function getTotalBeats() {
  const endBeat = getSongEndBeat();
  return Math.max(16, Math.ceil(endBeat / 4) * 4);
}

function clampBeat(beat) {
  const maxB = audio.hasAudio() ? getSongEndBeat() : getTotalBeats();
  return Math.max(0, Math.min(maxB, beat));
}

function laneToPosX(lane) {
  return -0.42 + ((lane + 0.5) / LANES) * 0.84;
}

function posXToLane(posX) {
  const norm = (posX + 0.42) / 0.84;
  const raw = Math.max(0, Math.min(LANES - 1, norm * LANES - 0.5));
  return Math.round(Math.round(raw * 4) / 4 * 100) / 100;
}

function showMsg(text, isError = false) {
  el.msg.textContent = text;
  el.msg.classList.remove('hidden', 'error');
  if (isError) el.msg.classList.add('error');
}

function pushHistory() {
  state.undoStack.push(JSON.stringify(state.notes));
  if (state.undoStack.length > 80) state.undoStack.shift();
  state.redoStack = [];
  saveDraft();
}

function undo() {
  if (state.undoStack.length === 0) return;
  state.redoStack.push(JSON.stringify(state.notes));
  state.notes = JSON.parse(state.undoStack.pop());
  updateStatusUI();
  saveDraft();
}

function redo() {
  if (state.redoStack.length === 0) return;
  state.undoStack.push(JSON.stringify(state.notes));
  state.notes = JSON.parse(state.redoStack.pop());
  updateStatusUI();
  saveDraft();
}

function persistEditorAssets() {
  saveEditorSession({
    meta: { ...state.meta, offsetMs: state.offsetMs, noteSpeed: state.noteSpeed },
    chart: buildExportChart(),
    audioAsset: state.audioAsset,
    jacketAsset: state.jacketAsset,
  });
}

async function restoreEditorAssets() {
  const session = await loadEditorSession();
  if (!session) return;
  if (session.jacketAsset?.bytes) {
    applyJacketAsset(session.jacketAsset);
  }
  if (session.audioAsset?.bytes) {
    try {
      await audio.decodeAudio(
        session.audioAsset.bytes,
        session.audioAsset.name || 'audio',
        session.audioAsset.mime
      );
      state.audioAsset = session.audioAsset;
    } catch {
      state.audioAsset = null;
      audio.clearAudio();
    }
  }
  updateStatusUI();
}

function saveDraft() {
  try {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        bpm: state.bpm,
        offsetMs: state.offsetMs,
        noteSpeed: state.noteSpeed,
        manualMeasures: state.manualMeasures,
        meta: state.meta,
        notes: state.notes,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return;
    const d = JSON.parse(raw);
    if (d.bpm) state.bpm = Number(d.bpm) || 128;
    if (d.offsetMs !== undefined) state.offsetMs = Number(d.offsetMs) || 0;
    if (d.noteSpeed) state.noteSpeed = Number(d.noteSpeed) || 1.0;
    if (d.manualMeasures) state.manualMeasures = Math.max(4, Number(d.manualMeasures) || 16);
    if (d.meta) state.meta = { ...state.meta, ...d.meta };
    if (Array.isArray(d.notes)) {
      state.notes = d.notes.map((n) => ({
        ...n,
        lane: Math.max(0, Math.min(LANES - 1, Number(n.lane) || 0)),
        id: state.nextId++,
      }));
    }
  } catch {
    // Ignore parse errors
  }
}

function sortNotes() {
  state.notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
}

function applyJacketAsset(jacketAsset) {
  if (state.jacketUrl) {
    URL.revokeObjectURL(state.jacketUrl);
    state.jacketUrl = null;
  }
  state.jacketAsset = jacketAsset || null;

  if (!jacketAsset) {
    el.jacketBox.innerHTML = '<span>NO JACKET</span>';
    el.jacketStatus.textContent = '未読込';
    el.jacketStatus.className = 'warn';
    el.btnClearJacket.classList.add('hidden');
    return;
  }

  const blob = new Blob([jacketAsset.bytes], { type: jacketAsset.mime || 'image/png' });
  const url = URL.createObjectURL(blob);
  state.jacketUrl = url;

  el.jacketBox.innerHTML = '';
  const img = document.createElement('img');
  img.src = url;
  img.alt = 'Jacket';
  el.jacketBox.appendChild(img);

  const sizeKb = Math.round(jacketAsset.bytes.byteLength / 1024);
  el.jacketStatus.textContent = `${jacketAsset.name || '画像'} (${sizeKb}KB)`;
  el.jacketStatus.className = 'ok';
  el.btnClearJacket.classList.remove('hidden');
}

function updateStatusUI() {
  el.title.value = state.meta.title || 'New Chart';
  el.composer.value = state.meta.composer || 'Unknown';
  el.difficulty.value = state.meta.difficulty || 'IN Lv.12';
  el.bpm.value = String(state.bpm);
  el.offset.value = String(state.offsetMs);
  el.noteSpeed.value = String(state.noteSpeed);
  el.noteSpeedVal.textContent = state.noteSpeed.toFixed(1);
  el.noteCount.textContent = String(state.notes.length);

  if (audio.hasAudio()) {
    const dur = audio.getDuration();
    const measures = Math.ceil(secToBeat(dur) / 4);
    el.audioStatus.textContent = `${audio.audioName || '読込済'} (${dur.toFixed(1)}s / ${measures}小節)`;
    el.audioStatus.className = 'ok';
    el.btnClearAudio.classList.remove('hidden');
    el.measures.value = String(measures);
    el.measures.disabled = true;
  } else {
    el.audioStatus.textContent = `未読込 (${state.manualMeasures}小節)`;
    el.audioStatus.className = 'warn';
    el.btnClearAudio.classList.add('hidden');
    el.measures.value = String(state.manualMeasures);
    el.measures.disabled = false;
  }

  el.btnPlay.textContent = state.isPlaying ? '停止' : '再生';
  el.btnMetro.textContent = `クリック: ${state.metronome ? 'ON' : 'OFF'}`;
  el.btnMetro.classList.toggle('active', state.metronome);
  el.btnUndo.disabled = state.undoStack.length === 0;
  el.btnRedo.disabled = state.redoStack.length === 0;
}

function buildExportChart() {
  sortNotes();
  return {
    bpm: state.bpm,
    offsetMs: state.offsetMs,
    noteSpeed: state.noteSpeed,
    judgeLines: [
      {
        moveEvents: [
          { startTime: 0, endTime: 1, startX: 0.5, endX: 0.5, startY: FIXED_LINE_Y, endY: FIXED_LINE_Y, easing: 'linear' },
        ],
        rotateEvents: [
          { startTime: 0, endTime: 1, start: 0, end: 0, easing: 'linear' },
        ],
        alphaEvents: [
          { startTime: 0, endTime: 1, start: 1, end: 1, easing: 'linear' },
        ],
        speedEvents: [{ startTime: 0, endTime: 9999, value: 1.0 }],
        notes: state.notes.map((n) => {
          const base = {
            type: n.type,
            time: Number(beatToSec(n.beat).toFixed(4)),
            positionX: Number(laneToPosX(n.lane).toFixed(4)),
            above: true,
          };
          if (n.type === 'hold') {
            base.holdDuration = Number(Math.max(0.05, beatToSec(n.endBeat - n.beat)).toFixed(4));
          }
          return base;
        }),
      },
    ],
  };
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function exportPhi() {
  try {
    const chart = buildExportChart();
    const { blob, bytes } = packPhi({
      meta: { ...state.meta, offsetMs: state.offsetMs, noteSpeed: state.noteSpeed },
      chart,
      audioBytes: state.audioAsset?.bytes || null,
      audioMime: state.audioAsset?.mime || 'audio/mpeg',
      audioName: state.audioAsset?.name || 'audio.mp3',
      jacketBytes: state.jacketAsset?.bytes || null,
      jacketMime: state.jacketAsset?.mime || 'image/png',
      jacketName: state.jacketAsset?.name || 'jacket.png',
    });
    const safe = (state.meta.title || 'chart').replace(/[\\/:*?"<>|]/g, '_').trim() || 'chart';
    downloadBlob(blob, `${safe}.phi`);
    const sizeMb = (bytes.byteLength / (1024 * 1024)).toFixed(2);
    const audioInfo = state.audioAsset?.bytes ? '音源あり' : '音源なし';
    const jacketInfo = state.jacketAsset?.bytes ? 'ジャケットあり' : 'ジャケットなし';
    showMsg(`「${safe}.phi」を保存しました（${state.notes.length} notes / ${audioInfo} / ${jacketInfo} / ${sizeMb}MB）。`);
  } catch (err) {
    showMsg(err.message || '.phi の保存に失敗しました。', true);
  }
}

function exportJson() {
  const chart = buildExportChart();
  const payload = { meta: { ...state.meta, offsetMs: state.offsetMs, noteSpeed: state.noteSpeed }, ...chart };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const safe = (state.meta.title || 'chart').replace(/[\\/:*?"<>|]/g, '_').trim() || 'chart';
  downloadBlob(blob, `${safe}.json`);
  showMsg(`「${safe}.json」を保存しました。`);
}

function importChartObject(chartObj, metaObj = {}) {
  if (metaObj.title) state.meta.title = metaObj.title;
  if (metaObj.composer) state.meta.composer = metaObj.composer;
  if (metaObj.difficulty) state.meta.difficulty = metaObj.difficulty;
  if (chartObj.bpm) state.bpm = Number(chartObj.bpm) || state.bpm;
  if (chartObj.noteSpeed) state.noteSpeed = Number(chartObj.noteSpeed) || state.noteSpeed;
  else if (metaObj.noteSpeed) state.noteSpeed = Number(metaObj.noteSpeed) || state.noteSpeed;
  if (chartObj.offsetMs !== undefined) state.offsetMs = Number(chartObj.offsetMs) || 0;
  else if (metaObj.offsetMs !== undefined) state.offsetMs = Number(metaObj.offsetMs) || 0;

  pushHistory();
  const imported = [];
  for (const line of chartObj.judgeLines || []) {
    for (const n of line.notes || []) {
      const beat = snapBeat(secToBeat(Number(n.time) || 0));
      const lane = posXToLane(Number(n.positionX ?? 0));
      const type = ['tap', 'drag', 'flick', 'hold'].includes(n.type) ? n.type : 'tap';
      const durBeats = type === 'hold'
        ? Math.max(4 / state.snapDiv, snapBeat(secToBeat(Number(n.holdDuration ?? n.duration ?? 0.4))))
        : 0;
      imported.push({
        id: state.nextId++,
        type,
        lane,
        beat,
        endBeat: type === 'hold' ? beat + durBeats : beat,
      });
    }
  }
  state.notes = imported;
  sortNotes();
  saveDraft();
}

async function handleFiles(files) {
  if (!files || files.length === 0) return;
  audio.unlock();
  const okMsgs = [];
  const errMsgs = [];

  for (const file of files) {
    try {
      const parsed = await detectAndParseFile(file);
      if (parsed.kind === 'phi') {
        importChartObject(parsed.chart, parsed.meta);
        if (parsed.audio?.bytes) {
          try {
            await audio.decodeAudio(parsed.audio.bytes, parsed.audio.name || file.name, parsed.audio.mime);
            state.audioAsset = parsed.audio;
            okMsgs.push(`.phi「${state.meta.title}」読込 (音源あり)`);
          } catch (decodeErr) {
            state.audioAsset = null;
            audio.clearAudio();
            okMsgs.push(`.phi「${state.meta.title}」読込 (音源デコード失敗: ${decodeErr?.message || '非対応'})`);
          }
        } else {
          state.audioAsset = null;
          audio.clearAudio();
          okMsgs.push(`.phi「${state.meta.title}」読込 (音源なし)`);
        }
        applyJacketAsset(parsed.jacket || null);
      } else if (parsed.kind === 'chart') {
        importChartObject(parsed.chart, parsed.meta);
        okMsgs.push(`譜面「${file.name}」読込`);
      } else if (parsed.kind === 'audio') {
        await audio.decodeAudio(parsed.bytes, file.name, parsed.mime);
        state.audioAsset = { bytes: parsed.bytes, mime: parsed.mime, name: parsed.name || file.name };
        if (state.meta.title === 'New Chart') {
          state.meta.title = file.name.replace(/\.[^.]+$/, '');
        }
        okMsgs.push(`音源「${file.name}」読込`);
      } else if (parsed.kind === 'jacket') {
        applyJacketAsset({ bytes: parsed.bytes, mime: parsed.mime, name: parsed.name || file.name });
        okMsgs.push(`画像「${file.name}」読込`);
      }
    } catch (err) {
      errMsgs.push(err.message || `読込失敗: ${file.name}`);
    }
  }

  el.fileInput.value = '';
  if (errMsgs.length > 0) {
    showMsg([...okMsgs, ...errMsgs].join(' / '), true);
  } else if (okMsgs.length > 0) {
    showMsg(okMsgs.join(' / '), false);
  }
  persistEditorAssets();
  updateStatusUI();
}

function getGridRect() {
  const padX = Math.max(46, Math.min(90, state.width * 0.08));
  const gridW = Math.min(520, state.width - padX * 2);
  const left = (state.width - gridW) * 0.5;
  return {
    left,
    width: gridW,
    laneW: gridW / LANES,
    playheadY: state.height * PLAYHEAD_RATIO,
  };
}

function clientToCell(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const g = getGridRect();
  if (x < g.left || x > g.left + g.width) return null;
  const rawLane = (x - g.left) / g.laneW - 0.5;
  const snappedLane = Math.round(rawLane / state.laneSnap) * state.laneSnap;
  const lane = Math.round(Math.max(0, Math.min(LANES - 1, snappedLane)) * 100) / 100;
  const rawBeat = state.currentBeat + (g.playheadY - y) / state.pxPerBeat;
  const beat = clampBeat(snapBeat(rawBeat));
  return { lane, beat, rawBeat, rawLane };
}

function findNoteAt(rawLane, beat) {
  const tol = (4 / state.snapDiv) * 0.45;
  return state.notes.findIndex(
    (n) =>
      Math.abs(n.lane - rawLane) <= 0.45 &&
      (Math.abs(n.beat - beat) <= tol ||
        (n.type === 'hold' && beat >= n.beat - tol && beat <= n.endBeat + tol))
  );
}

function findHoldTailAt(rawLane, rawBeat) {
  const beatTol = 12 / state.pxPerBeat;
  return state.notes.find(
    (n) => n.type === 'hold' && Math.abs(n.lane - rawLane) <= 0.45 && Math.abs(n.endBeat - rawBeat) <= beatTol
  );
}

function togglePlay() {
  audio.unlock();
  if (state.isPlaying) {
    audio.pause();
    state.isPlaying = false;
  } else {
    const startSec = beatToSec(state.currentBeat) + state.offsetMs / 1000;
    state.lastPlayedBeat = state.currentBeat;
    audio.play(startSec, { playbackRate: state.playbackRate });
    state.isPlaying = true;
  }
  updateStatusUI();
}

function stopToStart() {
  audio.stop();
  state.isPlaying = false;
  state.currentBeat = 0;
  updateStatusUI();
}

function resizeCanvas() {
  state.dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  state.width = Math.max(1, rect.width);
  state.height = Math.max(1, rect.height);
  canvas.width = Math.floor(state.width * state.dpr);
  canvas.height = Math.floor(state.height * state.dpr);

  const mRect = minimap.getBoundingClientRect();
  state.miniW = Math.max(1, mRect.width);
  state.miniH = Math.max(1, mRect.height);
  minimap.width = Math.floor(state.miniW * state.dpr);
  minimap.height = Math.floor(state.miniH * state.dpr);
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  const cell = clientToCell(e.clientX, e.clientY);
  if (!cell) {
    // Touch/drag outside lanes scrolls timeline
    state.scrollDrag = { startY: e.clientY, startBeat: state.currentBeat };
    return;
  }

  if (e.button === 2 || state.tool === 'erase') {
    const idx = findNoteAt(cell.rawLane, cell.beat);
    if (idx !== -1) {
      pushHistory();
      state.notes.splice(idx, 1);
      updateStatusUI();
    }
    return;
  }

  // Allow resizing an existing Hold's tail directly
  const tailHold = findHoldTailAt(cell.rawLane, cell.rawBeat);
  if (tailHold) {
    state.holdDraft = {
      lane: tailHold.lane,
      startBeat: tailHold.beat,
      endBeat: tailHold.endBeat,
      existingId: tailHold.id,
    };
    return;
  }

  if (state.tool === 'hold') {
    const step = 4 / state.snapDiv;
    state.holdDraft = {
      lane: cell.lane,
      startBeat: cell.beat,
      endBeat: clampBeat(cell.beat + step),
      existingId: null,
    };
    return;
  }

  const exactIdx = state.notes.findIndex(
    (n) => Math.abs(n.lane - cell.lane) < 0.01 && Math.abs(n.beat - cell.beat) < 0.001
  );
  pushHistory();
  if (exactIdx !== -1) {
    if (state.notes[exactIdx].type === state.tool) {
      state.notes.splice(exactIdx, 1);
    } else {
      state.notes[exactIdx].type = state.tool;
      state.notes[exactIdx].endBeat = state.notes[exactIdx].beat;
      audio.unlock();
      audio.playSe(state.tool, { enabled: true, volume: 0.6 });
    }
  } else {
    state.notes.push({
      id: state.nextId++,
      type: state.tool,
      lane: cell.lane,
      beat: cell.beat,
      endBeat: cell.beat,
    });
    sortNotes();
    audio.unlock();
    audio.playSe(state.tool, { enabled: true, volume: 0.6 });
  }
  updateStatusUI();
});

canvas.addEventListener('pointermove', (e) => {
  if (state.scrollDrag) {
    const dy = e.clientY - state.scrollDrag.startY;
    state.currentBeat = clampBeat(state.scrollDrag.startBeat + dy / state.pxPerBeat);
    return;
  }
  const cell = clientToCell(e.clientX, e.clientY);
  state.hoverCell = cell;
  if (state.holdDraft && cell) {
    const step = 4 / state.snapDiv;
    state.holdDraft.endBeat = clampBeat(Math.max(state.holdDraft.startBeat + step, cell.beat));
  }
});

window.addEventListener('pointerup', () => {
  state.scrollDrag = null;
  state.minimapDragging = false;
  if (!state.holdDraft) return;
  const d = state.holdDraft;
  state.holdDraft = null;
  if (d.endBeat <= d.startBeat) return;

  pushHistory();
  if (d.existingId !== null) {
    const target = state.notes.find((n) => n.id === d.existingId);
    if (target) target.endBeat = d.endBeat;
  } else {
    state.notes.push({
      id: state.nextId++,
      type: 'hold',
      lane: d.lane,
      beat: d.startBeat,
      endBeat: d.endBeat,
    });
    sortNotes();
    audio.unlock();
    audio.playSe('tap', { enabled: true, volume: 0.6 });
  }
  updateStatusUI();
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (e.shiftKey) {
      const nextZoom = Math.max(48, Math.min(220, state.pxPerBeat + (e.deltaY < 0 ? 8 : -8)));
      state.pxPerBeat = nextZoom;
      el.zoom.value = String(nextZoom);
      el.zoomVal.textContent = String(nextZoom);
      return;
    }
    if (state.isPlaying) {
      audio.pause();
      state.isPlaying = false;
      updateStatusUI();
    }
    const deltaBeats = (-e.deltaY / state.pxPerBeat) * 0.8;
    state.currentBeat = clampBeat(state.currentBeat + deltaBeats);
  },
  { passive: false }
);

// Minimap interactions
function jumpFromMinimap(clientY) {
  const rect = minimap.getBoundingClientRect();
  const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  if (state.isPlaying) {
    audio.pause();
    state.isPlaying = false;
    updateStatusUI();
  }
  state.currentBeat = clampBeat(ratio * getTotalBeats());
}

minimap.addEventListener('pointerdown', (e) => {
  state.minimapDragging = true;
  jumpFromMinimap(e.clientY);
});

window.addEventListener('pointermove', (e) => {
  if (state.minimapDragging) {
    jumpFromMinimap(e.clientY);
  }
});

// UI controls
el.btnLoad.addEventListener('click', () => {
  audio.unlock();
});
el.fileInput.addEventListener('change', (e) => handleFiles(e.target.files));

window.addEventListener('dragover', (e) => {
  e.preventDefault();
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.dataTransfer?.files?.length) {
    handleFiles(e.dataTransfer.files);
  }
});

el.btnClearAudio.addEventListener('click', () => {
  state.audioAsset = null;
  audio.clearAudio();
  persistEditorAssets();
  updateStatusUI();
  showMsg('音源を解除しました。');
});
el.btnClearJacket.addEventListener('click', () => {
  applyJacketAsset(null);
  persistEditorAssets();
  showMsg('ジャケット画像を解除しました。');
});

window.addEventListener('pagehide', () => {
  saveDraft();
  persistEditorAssets();
});

el.btnSidebar.addEventListener('click', () => {
  const collapsed = el.sidebar.classList.toggle('collapsed');
  el.btnSidebar.textContent = collapsed ? '設定を開く' : '設定を閉じる';
  resizeCanvas();
});

el.btnTest.addEventListener('click', async () => {
  el.btnTest.disabled = true;
  el.btnTest.textContent = '移動中...';
  saveDraft();
  try {
    const chart = buildExportChart();
    await saveEditorSession({
      meta: { ...state.meta, offsetMs: state.offsetMs, noteSpeed: state.noteSpeed },
      chart,
      audioAsset: state.audioAsset,
      jacketAsset: state.jacketAsset,
    });
  } catch {
    // Fallback to localStorage draft
  } finally {
    window.location.href = './index.html?from=editor&auto=1';
  }
});
el.btnUndo.addEventListener('click', undo);
el.btnRedo.addEventListener('click', redo);
el.btnPlay.addEventListener('click', togglePlay);
el.btnStop.addEventListener('click', stopToStart);
el.btnExportPhi.addEventListener('click', exportPhi);
el.btnExportJson.addEventListener('click', exportJson);

el.tools.addEventListener('click', (e) => {
  const btn = e.target.closest('.ed-tool');
  if (!btn) return;
  state.tool = btn.dataset.tool;
  for (const b of el.tools.querySelectorAll('.ed-tool')) {
    b.classList.toggle('active', b === btn);
  }
});

el.laneSnap.addEventListener('change', () => {
  state.laneSnap = Number(el.laneSnap.value) || 0.5;
});
el.snap.addEventListener('change', () => {
  state.snapDiv = Number(el.snap.value) || 16;
});
el.rate.addEventListener('change', () => {
  state.playbackRate = Number(el.rate.value) || 1.0;
  if (state.isPlaying) {
    togglePlay();
    togglePlay();
  }
});
el.btnMetro.addEventListener('click', () => {
  state.metronome = !state.metronome;
  updateStatusUI();
});
el.zoom.addEventListener('input', () => {
  state.pxPerBeat = Number(el.zoom.value) || 104;
  el.zoomVal.textContent = String(state.pxPerBeat);
});

el.title.addEventListener('input', () => {
  state.meta.title = el.title.value;
  saveDraft();
});
el.composer.addEventListener('input', () => {
  state.meta.composer = el.composer.value;
  saveDraft();
});
el.difficulty.addEventListener('input', () => {
  state.meta.difficulty = el.difficulty.value;
  saveDraft();
});
el.bpm.addEventListener('change', () => {
  state.bpm = Math.max(20, Math.min(400, Number(el.bpm.value) || 128));
  updateStatusUI();
  saveDraft();
});
el.offset.addEventListener('change', () => {
  state.offsetMs = Number(el.offset.value) || 0;
  saveDraft();
});
el.noteSpeed.addEventListener('input', () => {
  state.noteSpeed = Number(el.noteSpeed.value) || 1.0;
  el.noteSpeedVal.textContent = state.noteSpeed.toFixed(1);
  saveDraft();
});
el.measures.addEventListener('change', () => {
  if (audio.hasAudio()) return;
  state.manualMeasures = Math.max(4, Math.min(300, Math.round(Number(el.measures.value) || 16)));
  updateStatusUI();
  saveDraft();
});

el.btnClear.addEventListener('click', () => {
  if (state.notes.length === 0) return;
  pushHistory();
  state.notes = [];
  updateStatusUI();
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
    e.preventDefault();
    undo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
    e.preventDefault();
    redo();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
    return;
  }
  const toolMap = { Digit1: 'tap', Digit2: 'drag', Digit3: 'flick', Digit4: 'hold', Digit5: 'erase' };
  if (toolMap[e.code]) {
    state.tool = toolMap[e.code];
    for (const b of el.tools.querySelectorAll('.ed-tool')) {
      b.classList.toggle('active', b.dataset.tool === state.tool);
    }
  } else if (e.code === 'ArrowUp' && !state.isPlaying) {
    e.preventDefault();
    state.currentBeat = clampBeat(state.currentBeat + 4 / state.snapDiv);
  } else if (e.code === 'ArrowDown' && !state.isPlaying) {
    e.preventDefault();
    state.currentBeat = clampBeat(state.currentBeat - 4 / state.snapDiv);
  }
});

window.addEventListener('resize', resizeCanvas);

function drawPhigrosNote(g, type, lane, beat, endBeat, alpha = 1) {
  const y = g.playheadY - (beat - state.currentBeat) * state.pxPerBeat;
  const w = Math.max(10, g.laneW - 8);
  const x = g.left + (lane + 0.5) * g.laneW - w * 0.5;
  const h = type === 'drag' ? 8 : 10;

  ctx.save();
  ctx.globalAlpha = alpha;

  if (type === 'hold') {
    const yEnd = g.playheadY - (endBeat - state.currentBeat) * state.pxPerBeat;
    const topY = Math.min(y, yEnd);
    const bodyH = Math.max(4, Math.abs(y - yEnd));
    const bw = w * 0.88;
    const bx = x + (w - bw) * 0.5;
    ctx.fillStyle = COLORS.holdBody;
    ctx.fillRect(bx, topY, bw, bodyH);
    ctx.fillStyle = COLORS.holdRail;
    ctx.fillRect(bx, topY, 1.5, bodyH);
    ctx.fillRect(bx + bw - 1.5, topY, 1.5, bodyH);
    ctx.fillRect(bx, yEnd - 2, bw, 4);
  }

  const baseColor =
    type === 'drag' ? COLORS.drag : type === 'flick' ? COLORS.flick : COLORS.tap;
  const coreColor =
    type === 'drag' ? COLORS.dragCore : type === 'flick' ? COLORS.flickCore : COLORS.tapCore;

  ctx.fillStyle = '#090b10';
  ctx.fillRect(x - 0.5, y - h * 0.5 - 0.5, w + 1, h + 1);
  ctx.fillStyle = baseColor;
  ctx.fillRect(x, y - h * 0.5, w, h);
  ctx.fillStyle = coreColor;
  ctx.fillRect(x + w * 0.06, y - h * 0.16, w * 0.88, Math.max(1.5, h * 0.32));

  if (type === 'flick') {
    const cx = x + w * 0.5;
    const ds = h * 0.55;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, y - ds);
    ctx.lineTo(cx + ds * 1.35, y);
    ctx.lineTo(cx, y + ds);
    ctx.lineTo(cx - ds * 1.35, y);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function renderMinimap(totalBeats) {
  mctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  mctx.fillStyle = '#0f131c';
  mctx.fillRect(0, 0, state.miniW, state.miniH);

  const toY = (b) => state.miniH * (1 - Math.max(0, Math.min(1, b / totalBeats)));

  // Note density ticks
  for (const n of state.notes) {
    const y = toY(n.beat);
    mctx.fillStyle = n.type === 'flick' ? COLORS.flick : n.type === 'drag' ? COLORS.drag : COLORS.tap;
    mctx.fillRect(4 + n.lane * 3.2, y - 1, 2.5, 2);
  }

  // Song end marker
  const endY = toY(getSongEndBeat());
  mctx.fillStyle = COLORS.danger;
  mctx.fillRect(0, endY - 1, state.miniW, 2);

  // Current position indicator
  const curY = toY(state.currentBeat);
  mctx.strokeStyle = COLORS.lineAP;
  mctx.lineWidth = 2;
  mctx.beginPath();
  mctx.moveTo(0, curY);
  mctx.lineTo(state.miniW, curY);
  mctx.stroke();
}

function renderLoop() {
  const songEndBeat = getSongEndBeat();
  const totalBeats = getTotalBeats();

  if (state.isPlaying) {
    const audioTime = audio.getCurrentTime() - state.offsetMs / 1000;
    const nextBeat = Math.max(0, secToBeat(audioTime));

    for (const n of state.notes) {
      if (n.beat > state.lastPlayedBeat && n.beat <= nextBeat) {
        audio.playSe(n.type, { enabled: true, volume: 0.7 });
      }
    }
    if (state.metronome) {
      const prevInt = Math.floor(state.lastPlayedBeat);
      const nextInt = Math.floor(nextBeat);
      if (nextInt > prevInt && nextInt >= 0) {
        audio.playMetronome(nextInt % 4 === 0, 0.4);
      }
    }

    state.lastPlayedBeat = nextBeat;
    state.currentBeat = nextBeat;

    if (nextBeat >= songEndBeat) {
      audio.stop();
      state.isPlaying = false;
      state.currentBeat = songEndBeat;
      updateStatusUI();
    }
  }

  const measureIdx = Math.floor(state.currentBeat / 4) + 1;
  const beatInMeasure = (state.currentBeat % 4) + 1;
  el.timePos.textContent = `${measureIdx}小節 ${beatInMeasure.toFixed(2)}拍 (${beatToSec(state.currentBeat).toFixed(2)}s)`;

  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, state.width, state.height);

  const g = getGridRect();

  // Lane background & 6 lane columns
  ctx.fillStyle = 'rgba(20, 24, 34, 0.85)';
  ctx.fillRect(g.left, 0, g.width, state.height);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= LANES; i++) {
    const lx = g.left + i * g.laneW;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, state.height);
    ctx.stroke();
  }

  // Fractional lane snap guide lines (.5 / .25)
  if (state.laneSnap < 1) {
    const subStep = state.laneSnap;
    const totalSub = Math.round((LANES - 1) / subStep);
    for (let k = 0; k <= totalSub; k++) {
      const lPos = k * subStep;
      const isHalf = Math.abs((lPos % 1) - 0.5) < 0.01;
      const isQuarter = Math.abs((lPos % 0.5) - 0.25) < 0.01;
      if (!isHalf && !isQuarter) continue;
      const cx = g.left + (lPos + 0.5) * g.laneW;
      ctx.strokeStyle = isHalf ? 'rgba(255, 255, 255, 0.045)' : 'rgba(255, 255, 255, 0.02)';
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, state.height);
      ctx.stroke();
    }
  }

  // Integer-indexed subdivision grid (zero float drift, measures start at #1)
  const subPerBeat = state.snapDiv / 4;
  const step = 1 / subPerBeat;
  const minViewBeat = state.currentBeat - (state.height - g.playheadY) / state.pxPerBeat;
  const maxViewBeat = Math.min(totalBeats, state.currentBeat + g.playheadY / state.pxPerBeat + step);
  const startIdx = Math.max(0, Math.floor(minViewBeat * subPerBeat));
  const endIdx = Math.ceil(maxViewBeat * subPerBeat);

  ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let idx = startIdx; idx <= endIdx; idx++) {
    const b = idx * step;
    const y = g.playheadY - (b - state.currentBeat) * state.pxPerBeat;
    const isMeasure = idx % (subPerBeat * 4) === 0;
    const isBeat = idx % subPerBeat === 0;

    ctx.strokeStyle = isMeasure
      ? 'rgba(255, 255, 255, 0.48)'
      : isBeat
        ? 'rgba(255, 255, 255, 0.18)'
        : 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = isMeasure ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(g.left, y);
    ctx.lineTo(g.left + g.width, y);
    ctx.stroke();

    if (isMeasure) {
      const measureNum = Math.round(idx / (subPerBeat * 4)) + 1;
      ctx.fillStyle = COLORS.textMuted;
      ctx.fillText(`#${measureNum}`, g.left - 8, y);
    }
  }

  // Song End line
  const songEndY = g.playheadY - (songEndBeat - state.currentBeat) * state.pxPerBeat;
  if (songEndY >= -20 && songEndY <= state.height + 20) {
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = COLORS.danger;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(g.left - 10, songEndY);
    ctx.lineTo(g.left + g.width + 10, songEndY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = COLORS.danger;
    ctx.textAlign = 'left';
    ctx.fillText('SONG END', g.left + g.width + 10, songEndY);
    ctx.restore();
  }

  // Fixed Judge Line (Playhead)
  ctx.strokeStyle = COLORS.lineAP;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(g.left - 12, g.playheadY);
  ctx.lineTo(g.left + g.width + 12, g.playheadY);
  ctx.stroke();

  // Notes
  for (const n of state.notes) {
    const topBeat = n.type === 'hold' ? n.endBeat : n.beat;
    if (topBeat < minViewBeat - 2 || n.beat > maxViewBeat + 2) continue;
    drawPhigrosNote(g, n.type, n.lane, n.beat, n.endBeat, 1);
  }

  // Hold draft or hover ghost
  if (state.holdDraft) {
    drawPhigrosNote(g, 'hold', state.holdDraft.lane, state.holdDraft.startBeat, state.holdDraft.endBeat, 0.7);
  } else if (state.hoverCell && state.tool !== 'erase' && !state.isPlaying) {
    drawPhigrosNote(g, state.tool, state.hoverCell.lane, state.hoverCell.beat, state.hoverCell.beat + step, 0.35);
  }

  renderMinimap(totalBeats);
  requestAnimationFrame(renderLoop);
}

loadDraft();
resizeCanvas();
updateStatusUI();
restoreEditorAssets();
requestAnimationFrame(renderLoop);
