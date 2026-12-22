import { AudioEngine } from './audio.js';
import { evaluateLine, formatEasingName, parseEasingName } from './chart.js';
import { COLORS, DEFAULT_NOTE_SPEED, FIXED_LANES } from './constants.js';
import { loadEditorSession, saveEditorSession } from './draft-store.js';
import { detectAndParseFile, packPhi } from './phi-format.js';

const DRAFT_KEY = 'phigros_proto_editor_draft_v1';
const DEFAULT_LINE_Y = -55;
const PLAYHEAD_RATIO = 0.82;
const LANES = FIXED_LANES; // 6 lanes fixed

function x100ToScreen(v) {
  return 0.5 + (Number(v) || 0) / 200;
}

function y100ToScreen(v) {
  return 0.5 - (Number(v) || 0) / 200;
}

function screenToX100(s) {
  return Math.round((Number(s ?? 0.5) - 0.5) * 200 * 10) / 10;
}

function screenToY100(s) {
  return Math.round((0.5 - Number(s ?? 0.775)) * 200 * 10) / 10;
}

const canvas = document.getElementById('editor-canvas');
const ctx = canvas.getContext('2d');
const minimap = document.getElementById('ed-minimap');
const mctx = minimap.getContext('2d');
const previewCanvas = document.getElementById('ed-line-preview');
const pctx = previewCanvas.getContext('2d');
const audio = new AudioEngine();

const el = {
  fileInput: document.getElementById('ed-file-input'),
  btnLoad: document.getElementById('ed-btn-load'),
  btnTest: document.getElementById('ed-btn-test'),
  btnLeft: document.getElementById('ed-btn-left'),
  btnRight: document.getElementById('ed-btn-right'),
  sidebar: document.querySelector('.ed-sidebar'),
  rightPanel: document.querySelector('.ed-right-panel'),
  lineTabs: document.getElementById('ed-line-tabs'),
  btnAddLine: document.getElementById('ed-btn-add-line'),
  btnDelLine: document.getElementById('ed-btn-del-line'),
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
  zoomNum: document.getElementById('ed-zoom-num'),
  title: document.getElementById('ed-title'),
  composer: document.getElementById('ed-composer'),
  difficulty: document.getElementById('ed-difficulty'),
  bpm: document.getElementById('ed-bpm'),
  offset: document.getElementById('ed-offset'),
  noteSpeed: document.getElementById('ed-note-speed'),
  noteSpeedNum: document.getElementById('ed-note-speed-num'),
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
  selCard: document.getElementById('ed-selection-card'),
  selTitle: document.getElementById('ed-sel-title'),
  selSingle: document.getElementById('ed-sel-single'),
  selMulti: document.getElementById('ed-sel-multi'),
  selType: document.getElementById('ed-sel-type'),
  selAbove: document.getElementById('ed-sel-above'),
  selSpeed: document.getElementById('ed-sel-speed'),
  selLane: document.getElementById('ed-sel-lane'),
  selBeat: document.getElementById('ed-sel-beat'),
  selLenRow: document.getElementById('ed-sel-len-row'),
  selLen: document.getElementById('ed-sel-len'),
  bulkSpeed: document.getElementById('ed-bulk-speed'),
  btnBulkSpeed: document.getElementById('ed-btn-bulk-speed'),
  selCopy: document.getElementById('ed-sel-copy'),
  selPaste: document.getElementById('ed-sel-paste'),
  selFlip: document.getElementById('ed-sel-flip'),
  selDelete: document.getElementById('ed-sel-delete'),
  rightLineTitle: document.getElementById('ed-right-line-title'),
  rightTabs: document.getElementById('ed-right-tabs'),
  paneLine: document.getElementById('ed-pane-line'),
  paneNote: document.getElementById('ed-pane-note'),
  paneFx: document.getElementById('ed-pane-fx'),
  selDeselect: document.getElementById('ed-sel-deselect'),
  selEaseMode: document.getElementById('ed-sel-ease-mode'),
  selEaseOpts: document.getElementById('ed-sel-ease-opts'),
  selEaseStartLane: document.getElementById('ed-sel-ease-start-lane'),
  selEaseType: document.getElementById('ed-sel-ease-type'),
  selEaseDir: document.getElementById('ed-sel-ease-dir'),
  bulkEaseMode: document.getElementById('ed-bulk-ease-mode'),
  bulkEaseType: document.getElementById('ed-bulk-ease-type'),
  bulkEaseDir: document.getElementById('ed-bulk-ease-dir'),
  btnBulkEase: document.getElementById('ed-btn-bulk-ease'),
  fxStartBeat: document.getElementById('ed-fx-start-beat'),
  fxEndBeat: document.getElementById('ed-fx-end-beat'),
  fxUseCur: document.getElementById('ed-fx-use-cur'),
  fxKind: document.getElementById('ed-fx-kind'),
  fxValLabel: document.getElementById('ed-fx-val-label'),
  fxIntensity: document.getElementById('ed-fx-intensity'),
  fxEaseType: document.getElementById('ed-fx-ease-type'),
  fxEaseDir: document.getElementById('ed-fx-ease-dir'),
  fxSave: document.getElementById('ed-fx-save'),
  fxCancel: document.getElementById('ed-fx-cancel'),
  fxList: document.getElementById('ed-fx-list'),
  evStartBeat: document.getElementById('ed-ev-start-beat'),
  evEndBeat: document.getElementById('ed-ev-end-beat'),
  evUseCur: document.getElementById('ed-ev-use-cur'),
  evX: document.getElementById('ed-ev-x'),
  evY: document.getElementById('ed-ev-y'),
  evRot: document.getElementById('ed-ev-rot'),
  evAlpha: document.getElementById('ed-ev-alpha'),
  evEaseType: document.getElementById('ed-ev-ease-type'),
  evEaseDir: document.getElementById('ed-ev-ease-dir'),
  evSave: document.getElementById('ed-ev-save'),
  evCancel: document.getElementById('ed-ev-cancel'),
  evList: document.getElementById('ed-ev-list'),
};

function createEmptyLine(index, y = DEFAULT_LINE_Y) {
  return {
    name: `Line ${index + 1}`,
    noteSpeed: DEFAULT_NOTE_SPEED,
    baseY: y,
    events: [],
    noteEffects: [],
    notes: [],
  };
}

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
  manualMeasures: 16,
  meta: {
    title: 'New Chart',
    composer: 'Unknown',
    charter: 'Editor',
    difficulty: 'IN Lv.12',
  },
  lines: [createEmptyLine(0, DEFAULT_LINE_Y)],
  activeLineIndex: 0,
  rightTab: 'line', // 'line' | 'note' | 'fx'
  editingEvIndex: -1,
  editingFxIndex: -1,
  nextId: 1,
  selectedIds: new Set(),
  clipboard: [],
  undoStack: [],
  redoStack: [],
  audioAsset: null,
  jacketAsset: null,
  jacketUrl: null,
  hoverCell: null,
  holdDraft: null,
  dragMove: null,
  boxSelect: null,
  scrollDrag: null,
  minimapDragging: false,
  isPlaying: false,
  lastPlayedBeat: 0,
  width: 800,
  height: 600,
  miniW: 28,
  miniH: 600,
  dpr: 1,
};

function getActiveLine() {
  if (!state.lines[state.activeLineIndex]) {
    state.activeLineIndex = 0;
  }
  return state.lines[state.activeLineIndex];
}

function getNotes() {
  return getActiveLine().notes;
}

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
  state.undoStack.push(
    JSON.stringify({ lines: state.lines, activeLineIndex: state.activeLineIndex })
  );
  if (state.undoStack.length > 80) state.undoStack.shift();
  state.redoStack = [];
  saveDraft();
}

function restoreSnapshot(snap) {
  state.lines = snap.lines;
  state.activeLineIndex = Math.max(0, Math.min(state.lines.length - 1, snap.activeLineIndex || 0));
  state.selectedIds.clear();
  state.editingEvIndex = -1;
  updateStatusUI();
  saveDraft();
}

function undo() {
  if (state.undoStack.length === 0) return;
  state.redoStack.push(
    JSON.stringify({ lines: state.lines, activeLineIndex: state.activeLineIndex })
  );
  restoreSnapshot(JSON.parse(state.undoStack.pop()));
}

function redo() {
  if (state.redoStack.length === 0) return;
  state.undoStack.push(
    JSON.stringify({ lines: state.lines, activeLineIndex: state.activeLineIndex })
  );
  restoreSnapshot(JSON.parse(state.redoStack.pop()));
}

function persistEditorAssets() {
  saveEditorSession({
    meta: { ...state.meta, offsetMs: state.offsetMs, noteSpeed: DEFAULT_NOTE_SPEED, speedScale: 10 },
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
        speedScale: 10,
        coordScale: 100,
        manualMeasures: state.manualMeasures,
        meta: state.meta,
        activeLineIndex: state.activeLineIndex,
        lines: state.lines,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function mergeLegacyEvents(moveEvents = [], rotateEvents = [], alphaEvents = [], migrateCoord = false) {
  const map = new Map();
  const getBucket = (startBeat, endBeat, easeType = 'linear', easeDir = 'inOut') => {
    const key = `${startBeat}_${endBeat}_${easeType}_${easeDir}`;
    if (!map.has(key)) {
      map.set(key, { startBeat, endBeat, x: null, y: null, angle: null, alpha: null, easeType, easeDir });
    }
    return map.get(key);
  };

  for (const ev of moveEvents) {
    const b = getBucket(ev.startBeat ?? 0, ev.endBeat ?? 4, ev.easeType || 'linear', ev.easeDir || 'inOut');
    const ex = migrateCoord ? screenToX100(ev.endX ?? 0.5) : Number(ev.endX ?? 0);
    const ey = migrateCoord ? screenToY100(ev.endY ?? 0.775) : Number(ev.endY ?? DEFAULT_LINE_Y);
    const sx = migrateCoord ? screenToX100(ev.startX ?? 0.5) : Number(ev.startX ?? 0);
    const sy = migrateCoord ? screenToY100(ev.startY ?? 0.775) : Number(ev.startY ?? DEFAULT_LINE_Y);
    if (ex !== sx || ex !== 0) b.x = ex;
    if (ey !== sy || ey !== DEFAULT_LINE_Y) b.y = ey;
  }
  for (const ev of rotateEvents) {
    const b = getBucket(ev.startBeat ?? 0, ev.endBeat ?? 4, ev.easeType || 'linear', ev.easeDir || 'inOut');
    b.angle = Number(ev.end ?? 0);
  }
  for (const ev of alphaEvents) {
    const b = getBucket(ev.startBeat ?? 0, ev.endBeat ?? 4, ev.easeType || 'linear', ev.easeDir || 'inOut');
    b.alpha = Number(ev.end ?? 1);
  }

  return Array.from(map.values())
    .filter((e) => e.x !== null || e.y !== null || e.angle !== null || e.alpha !== null)
    .sort((a, b) => a.startBeat - b.startBeat);
}

function normalizeLoadedLine(rawLine, idx, migrateCoord = false, migrateSpeed = false) {
  const sp = Number(rawLine.noteSpeed) || DEFAULT_NOTE_SPEED;
  const events = Array.isArray(rawLine.events)
    ? rawLine.events.map((ev) => ({
        startBeat: Number(ev.startBeat) || 0,
        endBeat: Number(ev.endBeat ?? ev.startBeat ?? 4),
        x: ev.x !== null && ev.x !== undefined ? Number(ev.x) : null,
        y: ev.y !== null && ev.y !== undefined ? Number(ev.y) : null,
        angle: ev.angle !== null && ev.angle !== undefined ? Number(ev.angle) : null,
        alpha: ev.alpha !== null && ev.alpha !== undefined ? Number(ev.alpha) : null,
        easeType: ev.easeType || 'linear',
        easeDir: ev.easeDir || 'inOut',
      }))
    : mergeLegacyEvents(rawLine.moveEvents, rawLine.rotateEvents, rawLine.alphaEvents, migrateCoord);

  const noteEffects = Array.isArray(rawLine.noteEffects)
    ? rawLine.noteEffects.map((fx) => ({
        startBeat: Number(fx.startBeat) || 0,
        endBeat: Number(fx.endBeat ?? fx.startBeat ?? 4),
        kind: ['shake', 'fade', 'blink', 'wave'].includes(fx.kind) ? fx.kind : 'shake',
        intensity: Number(fx.intensity ?? 8),
        easeType: fx.easeType || 'linear',
        easeDir: fx.easeDir || 'inOut',
      }))
    : [];

  return {
    name: rawLine.name || `Line ${idx + 1}`,
    noteSpeed: migrateSpeed && sp <= 3.5 ? Math.round(sp * 10) : sp,
    baseY: rawLine.baseY ?? DEFAULT_LINE_Y,
    events,
    noteEffects,
    notes: Array.isArray(rawLine.notes)
      ? rawLine.notes.map((n) => ({
          ...n,
          lane: Math.max(0, Math.min(LANES - 1, Number(n.lane) || 0)),
          above: n.above !== false,
          customSpeed: n.customSpeed != null ? Number(n.customSpeed) : null,
          easing: n.easing || null,
          id: state.nextId++,
        }))
      : [],
  };
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return;
    const d = JSON.parse(raw);
    if (d.bpm) state.bpm = Number(d.bpm) || 128;
    if (d.offsetMs !== undefined) state.offsetMs = Number(d.offsetMs) || 0;
    if (d.manualMeasures) state.manualMeasures = Math.max(4, Number(d.manualMeasures) || 16);
    if (d.meta) state.meta = { ...state.meta, ...d.meta };

    if (Array.isArray(d.lines) && d.lines.length > 0) {
      const migrateCoord = d.coordScale !== 100;
      const migrateSpeed = d.speedScale !== 10;
      state.lines = d.lines.map((l, idx) => normalizeLoadedLine(l, idx, migrateCoord, migrateSpeed));
      state.activeLineIndex = Math.max(0, Math.min(state.lines.length - 1, Number(d.activeLineIndex) || 0));
    } else if (Array.isArray(d.notes)) {
      const sp = Number(d.noteSpeed) || DEFAULT_NOTE_SPEED;
      const migratedSp = !d.speedScale && sp <= 3.5 ? Math.round(sp * 10) : sp;
      state.lines = [
        normalizeLoadedLine({ name: 'Line 1', noteSpeed: migratedSp, notes: d.notes }, 0, true, false),
      ];
      state.activeLineIndex = 0;
    }
  } catch {
    // Ignore parse errors
  }
}

function sortNotes(line = getActiveLine()) {
  line.notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
}

function getSelectedNotes() {
  return getNotes().filter((n) => state.selectedIds.has(n.id));
}

function updateLineTabsUI() {
  el.lineTabs.innerHTML = '';
  state.lines.forEach((line, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ed-line-tab${idx === state.activeLineIndex ? ' active' : ''}`;
    btn.textContent = `${line.name} (${line.notes.length})`;
    btn.addEventListener('click', () => {
      state.activeLineIndex = idx;
      state.selectedIds.clear();
      state.editingEvIndex = -1;
      updateStatusUI();
    });
    el.lineTabs.appendChild(btn);
  });
  el.btnDelLine.disabled = state.lines.length <= 1;
}

function syncRightPanelMode() {
  const hasSelection = getSelectedNotes().length > 0;
  el.rightTabs.classList.toggle('hidden', hasSelection);
  el.paneNote.classList.toggle('hidden', !hasSelection);
  if (hasSelection) {
    el.paneLine.classList.add('hidden');
    el.paneFx.classList.add('hidden');
  } else {
    el.paneLine.classList.toggle('hidden', state.rightTab !== 'line');
    el.paneFx.classList.toggle('hidden', state.rightTab !== 'fx');
  }
}

function switchRightTab(tab) {
  state.rightTab = tab === 'fx' ? 'fx' : 'line';
  for (const b of el.rightTabs.querySelectorAll('.ed-ev-tab')) {
    b.classList.toggle('active', b.dataset.tab === state.rightTab);
  }
  syncRightPanelMode();
}

function updateSelectionUI() {
  const selected = getSelectedNotes();
  syncRightPanelMode();
  if (selected.length === 0) {
    return;
  }

  if (selected.length === 1) {
    const n = selected[0];
    el.selTitle.textContent = '選択ノーツ編集 (1個)';
    el.selSingle.classList.remove('hidden');
    el.selMulti.classList.add('hidden');
    el.selType.value = n.type;
    el.selAbove.value = n.above === false ? 'false' : 'true';
    el.selSpeed.value = n.customSpeed != null ? String(n.customSpeed) : '';
    el.selLane.value = String(n.lane);
    el.selBeat.value = String(Number(n.beat.toFixed(3)));
    if (n.type === 'hold') {
      el.selLenRow.classList.remove('hidden');
      el.selLen.value = String(Number((n.endBeat - n.beat).toFixed(3)));
    } else {
      el.selLenRow.classList.add('hidden');
    }

    const ne = n.easing;
    el.selEaseMode.value = ne ? ne.mode : 'none';
    el.selEaseOpts.classList.toggle('hidden', !ne);
    el.selEaseStartLane.value = ne && ne.startLane !== null && ne.startLane !== undefined ? String(ne.startLane) : '';
    el.selEaseType.value = ne ? ne.easeType || 'linear' : 'linear';
    el.selEaseDir.value = ne ? ne.easeDir || 'inOut' : 'inOut';
    el.selEaseDir.disabled = el.selEaseType.value === 'linear';
  } else {
    el.selTitle.textContent = `範囲選択中 (${selected.length}個)`;
    el.selSingle.classList.add('hidden');
    el.selMulti.classList.remove('hidden');
    el.bulkSpeed.value = '';
    el.bulkEaseDir.disabled = el.bulkEaseType.value === 'linear';
  }
}

function syncEventFormFields() {
  el.evEaseDir.disabled = el.evEaseType.value === 'linear';
  el.evSave.textContent = state.editingEvIndex >= 0 ? 'イベント更新' : 'イベント追加';
}

function clearEventForm() {
  el.evX.value = '';
  el.evY.value = '';
  el.evRot.value = '';
  el.evAlpha.value = '';
  el.evEaseType.value = 'linear';
  el.evEaseDir.value = 'inOut';
  syncEventFormFields();
}

function loadEventIntoForm(ev) {
  el.evStartBeat.value = String(ev.startBeat ?? 0);
  el.evEndBeat.value = String(ev.endBeat ?? 4);
  el.evX.value = ev.x !== null && ev.x !== undefined ? String(ev.x) : '';
  el.evY.value = ev.y !== null && ev.y !== undefined ? String(ev.y) : '';
  el.evRot.value = ev.angle !== null && ev.angle !== undefined ? String(ev.angle) : '';
  el.evAlpha.value = ev.alpha !== null && ev.alpha !== undefined ? String(ev.alpha) : '';
  el.evEaseType.value = ev.easeType || 'linear';
  el.evEaseDir.value = ev.easeDir || 'inOut';
  syncEventFormFields();
}

function updateEventsUI() {
  const line = getActiveLine();
  el.rightLineTitle.textContent = `詳細インスペクタ (${line.name})`;
  syncEventFormFields();

  const arr = line.events;
  arr.sort((a, b) => a.startBeat - b.startBeat);
  el.evList.innerHTML = '';

  if (arr.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'ed-note-hint';
    empty.textContent = 'イベントがありません（初期位置 X:0, Y:-55 を維持）';
    el.evList.appendChild(empty);
    return;
  }

  arr.forEach((ev, idx) => {
    const row = document.createElement('div');
    row.className = `ed-ev-item${idx === state.editingEvIndex ? ' active' : ''}`;
    const easeLabel = ev.easeType === 'linear' ? 'Linear' : `${ev.easeType}/${ev.easeDir}`;
    const parts = [];
    if (ev.x !== null && ev.x !== undefined) parts.push(`X:${ev.x}`);
    if (ev.y !== null && ev.y !== undefined) parts.push(`Y:${ev.y}`);
    if (ev.angle !== null && ev.angle !== undefined) parts.push(`角:${ev.angle}°`);
    if (ev.alpha !== null && ev.alpha !== undefined) parts.push(`透:${ev.alpha}`);

    const txt = document.createElement('span');
    txt.className = 'ed-ev-item-text';
    txt.textContent = `${ev.startBeat}-${ev.endBeat}拍 ${parts.join(' ')} [${easeLabel}]`;

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'ed-ev-del';
    del.textContent = '×';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      pushHistory();
      arr.splice(idx, 1);
      if (state.editingEvIndex === idx) {
        state.editingEvIndex = -1;
        clearEventForm();
      }
      updateStatusUI();
    });

    row.addEventListener('click', () => {
      state.editingEvIndex = idx;
      loadEventIntoForm(ev);
      updateEventsUI();
    });

    row.appendChild(txt);
    row.appendChild(del);
    el.evList.appendChild(row);
  });
}

function syncFxFormFields() {
  const k = el.fxKind.value;
  el.fxValLabel.textContent =
    k === 'fade' ? '目標透明度 (0〜1)' : k === 'blink' ? '点滅速度 (Hz)' : '強さ (px)';
  el.fxEaseDir.disabled = el.fxEaseType.value === 'linear';
  el.fxSave.textContent = state.editingFxIndex >= 0 ? '効果更新' : '効果追加';
}

function updateNoteEffectsUI() {
  const line = getActiveLine();
  syncFxFormFields();
  const arr = line.noteEffects;
  arr.sort((a, b) => a.startBeat - b.startBeat);
  el.fxList.innerHTML = '';

  if (arr.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'ed-note-hint';
    empty.textContent = 'ノーツ効果はありません';
    el.fxList.appendChild(empty);
    return;
  }

  const labelMap = { shake: '揺れ', fade: '透明度', blink: '点滅', wave: '波打ち' };
  arr.forEach((fx, idx) => {
    const row = document.createElement('div');
    row.className = `ed-ev-item${idx === state.editingFxIndex ? ' active' : ''}`;
    const easeLabel = fx.easeType === 'linear' ? 'Linear' : `${fx.easeType}/${fx.easeDir}`;
    const txt = document.createElement('span');
    txt.className = 'ed-ev-item-text';
    txt.textContent = `${fx.startBeat}-${fx.endBeat}拍 ${labelMap[fx.kind] || fx.kind}(${fx.intensity}) [${easeLabel}]`;

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'ed-ev-del';
    del.textContent = '×';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      pushHistory();
      arr.splice(idx, 1);
      if (state.editingFxIndex === idx) state.editingFxIndex = -1;
      updateStatusUI();
    });

    row.addEventListener('click', () => {
      state.editingFxIndex = idx;
      el.fxStartBeat.value = String(fx.startBeat);
      el.fxEndBeat.value = String(fx.endBeat);
      el.fxKind.value = fx.kind;
      el.fxIntensity.value = String(fx.intensity);
      el.fxEaseType.value = fx.easeType || 'linear';
      el.fxEaseDir.value = fx.easeDir || 'inOut';
      updateNoteEffectsUI();
    });

    row.appendChild(txt);
    row.appendChild(del);
    el.fxList.appendChild(row);
  });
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
  const line = getActiveLine();
  const totalNotes = state.lines.reduce((sum, l) => sum + l.notes.length, 0);

  el.title.value = state.meta.title || 'New Chart';
  el.composer.value = state.meta.composer || 'Unknown';
  el.difficulty.value = state.meta.difficulty || 'IN Lv.12';
  el.bpm.value = String(state.bpm);
  el.offset.value = String(state.offsetMs);
  el.noteSpeed.value = String(Math.max(1, Math.min(50, line.noteSpeed)));
  el.noteSpeedNum.value = String(line.noteSpeed);
  el.zoom.value = String(Math.max(48, Math.min(220, state.pxPerBeat)));
  el.zoomNum.value = String(state.pxPerBeat);
  el.noteCount.textContent = `${line.notes.length} / ${totalNotes}`;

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

  updateLineTabsUI();
  updateSelectionUI();
  updateEventsUI();
  updateNoteEffectsUI();
}

function compileLineEvents(line) {
  const sorted = [...(line.events || [])].sort((a, b) => a.startBeat - b.startBeat);
  let curX = 0;
  let curY = line.baseY ?? DEFAULT_LINE_Y;
  let curAngle = 0;
  let curAlpha = 1;

  const moveEvents = [];
  const rotateEvents = [];
  const alphaEvents = [];

  for (const ev of sorted) {
    const startTime = Number(beatToSec(ev.startBeat).toFixed(4));
    const endTime = Number(beatToSec(ev.endBeat).toFixed(4));
    const easing = formatEasingName(ev.easeType, ev.easeDir);

    if (ev.x !== null || ev.y !== null) {
      const nextX = ev.x !== null ? Number(ev.x) : curX;
      const nextY = ev.y !== null ? Number(ev.y) : curY;
      moveEvents.push({
        startTime,
        endTime,
        startX: Number(x100ToScreen(curX).toFixed(4)),
        endX: Number(x100ToScreen(nextX).toFixed(4)),
        startY: Number(y100ToScreen(curY).toFixed(4)),
        endY: Number(y100ToScreen(nextY).toFixed(4)),
        easing,
      });
      curX = nextX;
      curY = nextY;
    }

    if (ev.angle !== null) {
      const nextAngle = Number(ev.angle);
      rotateEvents.push({
        startTime,
        endTime,
        start: curAngle,
        end: nextAngle,
        easing,
      });
      curAngle = nextAngle;
    }

    if (ev.alpha !== null) {
      const nextAlpha = Math.max(0, Math.min(1, Number(ev.alpha)));
      alphaEvents.push({
        startTime,
        endTime,
        start: curAlpha,
        end: nextAlpha,
        easing,
      });
      curAlpha = nextAlpha;
    }
  }

  if (moveEvents.length === 0) {
    const sx = Number(x100ToScreen(0).toFixed(4));
    const sy = Number(y100ToScreen(line.baseY ?? DEFAULT_LINE_Y).toFixed(4));
    moveEvents.push({
      startTime: 0,
      endTime: 1,
      startX: sx,
      endX: sx,
      startY: sy,
      endY: sy,
      easing: 'linear',
    });
  }

  return { moveEvents, rotateEvents, alphaEvents };
}

function buildExportChart() {
  return {
    bpm: state.bpm,
    offsetMs: state.offsetMs,
    noteSpeed: DEFAULT_NOTE_SPEED,
    speedScale: 10,
    judgeLines: state.lines.map((line) => {
      sortNotes(line);
      const lineRatio = (line.noteSpeed || DEFAULT_NOTE_SPEED) / DEFAULT_NOTE_SPEED;
      const compiled = compileLineEvents(line);
      return {
        name: line.name,
        noteSpeed: line.noteSpeed,
        moveEvents: compiled.moveEvents,
        rotateEvents: compiled.rotateEvents,
        alphaEvents: compiled.alphaEvents,
        speedEvents: [{ startTime: 0, endTime: 9999, value: Number(lineRatio.toFixed(4)) }],
        noteEffects: (line.noteEffects || []).map((fx) => ({
          startTime: Number(beatToSec(fx.startBeat).toFixed(4)),
          endTime: Number(beatToSec(fx.endBeat).toFixed(4)),
          kind: fx.kind,
          intensity: Number(fx.intensity),
          easing: formatEasingName(fx.easeType, fx.easeDir),
        })),
        notes: line.notes.map((n) => {
          const base = {
            type: n.type,
            time: Number(beatToSec(n.beat).toFixed(4)),
            positionX: Number(laneToPosX(n.lane).toFixed(4)),
            above: n.above !== false,
          };
          if (n.type === 'hold') {
            base.holdDuration = Number(Math.max(0.05, beatToSec(n.endBeat - n.beat)).toFixed(4));
          }
          if (n.customSpeed != null && Number.isFinite(n.customSpeed)) {
            base.speed = Number((n.customSpeed / (line.noteSpeed || DEFAULT_NOTE_SPEED)).toFixed(4));
          }
          if (n.easing && n.easing.mode && n.easing.mode !== 'none') {
            base.easing = {
              mode: n.easing.mode,
              easing: formatEasingName(n.easing.easeType, n.easing.easeDir),
              startX:
                n.easing.startLane !== null && n.easing.startLane !== undefined
                  ? Number(laneToPosX(n.easing.startLane).toFixed(4))
                  : null,
            };
          }
          return base;
        }),
      };
    }),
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
      meta: { ...state.meta, offsetMs: state.offsetMs, noteSpeed: DEFAULT_NOTE_SPEED, speedScale: 10 },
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
    const totalNotes = state.lines.reduce((sum, l) => sum + l.notes.length, 0);
    const sizeMb = (bytes.byteLength / (1024 * 1024)).toFixed(2);
    const audioInfo = state.audioAsset?.bytes ? '音源あり' : '音源なし';
    const jacketInfo = state.jacketAsset?.bytes ? 'ジャケットあり' : 'ジャケットなし';
    showMsg(`「${safe}.phi」保存 (${state.lines.length}線 / ${totalNotes} notes / ${audioInfo} / ${jacketInfo} / ${sizeMb}MB)`);
  } catch (err) {
    showMsg(err.message || '.phi の保存に失敗しました。', true);
  }
}

function exportJson() {
  const chart = buildExportChart();
  const payload = { meta: { ...state.meta, offsetMs: state.offsetMs, noteSpeed: DEFAULT_NOTE_SPEED, speedScale: 10 }, ...chart };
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

  const rawGlobalSp = Number(chartObj.noteSpeed ?? metaObj.noteSpeed ?? DEFAULT_NOTE_SPEED);
  const isLegacy = chartObj.speedScale !== 10 && metaObj.speedScale !== 10 && rawGlobalSp <= 3.5;
  const globalSp = isLegacy ? Math.round(rawGlobalSp * 10) : rawGlobalSp;

  if (chartObj.offsetMs !== undefined) state.offsetMs = Number(chartObj.offsetMs) || 0;
  else if (metaObj.offsetMs !== undefined) state.offsetMs = Number(metaObj.offsetMs) || 0;

  pushHistory();
  const importedLines = (chartObj.judgeLines || []).map((rawLine, idx) => {
    const spEventVal = Number(rawLine.speedEvents?.[0]?.value);
    const lineSp = rawLine.noteSpeed
      ? Number(rawLine.noteSpeed)
      : Number.isFinite(spEventVal) && spEventVal > 0
        ? Math.round(globalSp * spEventVal * 10) / 10
        : globalSp;

    const moveEvents = (rawLine.moveEvents || []).map((ev) => ({
      startBeat: Math.round(secToBeat(Number(ev.startTime || 0)) * 100) / 100,
      endBeat: Math.round(secToBeat(Number(ev.endTime ?? ev.startTime ?? 1)) * 100) / 100,
      startX: screenToX100(ev.startX ?? 0.5),
      endX: screenToX100(ev.endX ?? 0.5),
      startY: screenToY100(ev.startY ?? 0.775),
      endY: screenToY100(ev.endY ?? 0.775),
      ...parseEasingName(ev.easing),
    }));

    const rotateEvents = (rawLine.rotateEvents || []).map((ev) => ({
      startBeat: Math.round(secToBeat(Number(ev.startTime || 0)) * 100) / 100,
      endBeat: Math.round(secToBeat(Number(ev.endTime ?? ev.startTime ?? 1)) * 100) / 100,
      start: Number(ev.start ?? 0),
      end: Number(ev.end ?? 0),
      ...parseEasingName(ev.easing),
    }));

    const alphaEvents = (rawLine.alphaEvents || []).map((ev) => ({
      startBeat: Math.round(secToBeat(Number(ev.startTime || 0)) * 100) / 100,
      endBeat: Math.round(secToBeat(Number(ev.endTime ?? ev.startTime ?? 1)) * 100) / 100,
      start: Number(ev.start ?? 1),
      end: Number(ev.end ?? 1),
      ...parseEasingName(ev.easing),
    }));

    const notes = (rawLine.notes || []).map((n) => {
      const beat = snapBeat(secToBeat(Number(n.time) || 0));
      const lane = posXToLane(Number(n.positionX ?? 0));
      const type = ['tap', 'drag', 'flick', 'hold'].includes(n.type) ? n.type : 'tap';
      const durBeats = type === 'hold'
        ? Math.max(4 / state.snapDiv, snapBeat(secToBeat(Number(n.holdDuration ?? n.duration ?? 0.4))))
        : 0;
      const customSpeed =
        n.speed != null && Math.abs(Number(n.speed) - 1.0) > 0.001
          ? Math.round(Number(n.speed) * lineSp * 10) / 10
          : null;
      let easing = null;
      if (n.easing && n.easing.mode && n.easing.mode !== 'none') {
        const parsedEase = parseEasingName(n.easing.easing);
        easing = {
          mode: n.easing.mode === 'all' ? 'all' : 'xOnly',
          easeType: parsedEase.easeType,
          easeDir: parsedEase.easeDir,
          startLane:
            n.easing.startX !== null && n.easing.startX !== undefined
              ? posXToLane(Number(n.easing.startX))
              : null,
        };
      }
      return {
        id: state.nextId++,
        type,
        lane,
        beat,
        endBeat: type === 'hold' ? beat + durBeats : beat,
        above: n.above !== false,
        customSpeed,
        easing,
      };
    });

    const noteEffects = (rawLine.noteEffects || []).map((fx) => ({
      startBeat: Math.round(secToBeat(Number(fx.startTime || 0)) * 100) / 100,
      endBeat: Math.round(secToBeat(Number(fx.endTime ?? fx.startTime ?? 0)) * 100) / 100,
      kind: ['shake', 'fade', 'blink', 'wave'].includes(fx.kind) ? fx.kind : 'shake',
      intensity: Number(fx.intensity ?? 8),
      ...parseEasingName(fx.easing),
    }));

    return normalizeLoadedLine(
      {
        name: rawLine.name || `Line ${idx + 1}`,
        noteSpeed: lineSp,
        moveEvents,
        rotateEvents,
        alphaEvents,
        noteEffects,
        notes,
      },
      idx
    );
  });

  state.lines = importedLines.length > 0 ? importedLines : [createEmptyLine(0, DEFAULT_LINE_Y)];
  state.activeLineIndex = 0;
  state.selectedIds.clear();
  state.editingEvIndex = -1;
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
  return { lane, beat, rawBeat, rawLane, x, y };
}

function findNoteAt(rawLane, rawBeat) {
  const notes = getNotes();
  const beatTol = Math.max(0.12, 10 / state.pxPerBeat);
  return notes.findIndex(
    (n) =>
      Math.abs(n.lane - rawLane) <= 0.45 &&
      (Math.abs(n.beat - rawBeat) <= beatTol ||
        (n.type === 'hold' && rawBeat >= n.beat - beatTol && rawBeat <= n.endBeat + beatTol))
  );
}

function findHoldTailAt(rawLane, rawBeat) {
  const beatTol = 12 / state.pxPerBeat;
  return getNotes().find(
    (n) => n.type === 'hold' && Math.abs(n.lane - rawLane) <= 0.45 && Math.abs(n.endBeat - rawBeat) <= beatTol
  );
}

function placeNoteAtCursor(type) {
  if (!state.hoverCell || state.isPlaying) return;
  const notes = getNotes();
  const cell = state.hoverCell;
  const exactIdx = notes.findIndex(
    (n) => Math.abs(n.lane - cell.lane) < 0.01 && Math.abs(n.beat - cell.beat) < 0.001
  );

  pushHistory();
  if (exactIdx !== -1) {
    if (notes[exactIdx].type === type) {
      notes.splice(exactIdx, 1);
      state.selectedIds.clear();
      updateStatusUI();
      return;
    }
    notes[exactIdx].type = type;
    notes[exactIdx].endBeat = notes[exactIdx].beat;
    state.selectedIds = new Set([notes[exactIdx].id]);
  } else {
    const newNote = {
      id: state.nextId++,
      type,
      lane: cell.lane,
      beat: cell.beat,
      endBeat: cell.beat,
      above: true,
      customSpeed: null,
    };
    notes.push(newNote);
    sortNotes();
    state.selectedIds = new Set([newNote.id]);
  }

  audio.unlock();
  audio.playSe(type, { enabled: true, volume: 0.6 });
  updateStatusUI();
}

function copySelected() {
  const selected = getSelectedNotes();
  if (selected.length === 0) return;
  const minBeat = Math.min(...selected.map((n) => n.beat));
  state.clipboard = selected.map((n) => ({
    type: n.type,
    lane: n.lane,
    beatOffset: n.beat - minBeat,
    durationBeats: n.type === 'hold' ? n.endBeat - n.beat : 0,
    above: n.above !== false,
    customSpeed: n.customSpeed ?? null,
  }));
  showMsg(`${state.clipboard.length} 個のノーツをコピーしました。`);
}

function pasteClipboard() {
  if (state.clipboard.length === 0) return;
  const notes = getNotes();
  const baseBeat = state.hoverCell ? state.hoverCell.beat : snapBeat(state.currentBeat);
  pushHistory();
  const newIds = new Set();
  for (const c of state.clipboard) {
    const beat = clampBeat(baseBeat + c.beatOffset);
    const endBeat = c.type === 'hold' ? clampBeat(beat + Math.max(4 / state.snapDiv, c.durationBeats)) : beat;
    const item = {
      id: state.nextId++,
      type: c.type,
      lane: c.lane,
      beat,
      endBeat,
      above: c.above !== false,
      customSpeed: c.customSpeed ?? null,
    };
    notes.push(item);
    newIds.add(item.id);
  }
  sortNotes();
  state.selectedIds = newIds;
  updateStatusUI();
  showMsg(`${state.clipboard.length} 個のノーツを貼り付けました。`);
}

function deleteSelected() {
  if (state.selectedIds.size === 0) return;
  const line = getActiveLine();
  pushHistory();
  line.notes = line.notes.filter((n) => !state.selectedIds.has(n.id));
  state.selectedIds.clear();
  updateStatusUI();
}

function flipSelected() {
  const selected = getSelectedNotes();
  if (selected.length === 0) return;
  pushHistory();
  for (const n of selected) {
    n.lane = Math.round((LANES - 1 - n.lane) * 100) / 100;
  }
  sortNotes();
  updateStatusUI();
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
  const rect = canvas.getBoundingClientRect();
  const cx = e.clientX - rect.left;
  const cy = e.clientY - rect.top;

  if (e.button === 2) {
    state.boxSelect = { startX: cx, startY: cy, curX: cx, curY: cy, additive: e.shiftKey };
    return;
  }

  const cell = clientToCell(e.clientX, e.clientY);
  if (!cell) {
    state.scrollDrag = { startY: e.clientY, startBeat: state.currentBeat };
    return;
  }

  if (e.pointerType === 'touch') {
    if (state.tool === 'erase') {
      const idx = findNoteAt(cell.rawLane, cell.rawBeat);
      if (idx !== -1) {
        pushHistory();
        getNotes().splice(idx, 1);
        updateStatusUI();
      }
      return;
    }
    const tailHold = findHoldTailAt(cell.rawLane, cell.rawBeat);
    if (tailHold) {
      state.holdDraft = {
        lane: tailHold.lane,
        startBeat: tailHold.beat,
        endBeat: tailHold.endBeat,
        existingId: tailHold.id,
        keyCode: null,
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
        keyCode: null,
      };
      return;
    }
    state.hoverCell = cell;
    placeNoteAtCursor(state.tool);
    return;
  }

  if (e.button === 0) {
    if (state.tool === 'erase') {
      const idx = findNoteAt(cell.rawLane, cell.rawBeat);
      if (idx !== -1) {
        pushHistory();
        getNotes().splice(idx, 1);
        state.selectedIds.clear();
        updateStatusUI();
      }
      return;
    }

    const tailHold = findHoldTailAt(cell.rawLane, cell.rawBeat);
    if (tailHold) {
      state.selectedIds = new Set([tailHold.id]);
      state.holdDraft = {
        lane: tailHold.lane,
        startBeat: tailHold.beat,
        endBeat: tailHold.endBeat,
        existingId: tailHold.id,
        keyCode: null,
      };
      updateSelectionUI(true);
      return;
    }

    const hitIdx = findNoteAt(cell.rawLane, cell.rawBeat);
    if (hitIdx !== -1) {
      const target = getNotes()[hitIdx];
      if (e.shiftKey) {
        if (state.selectedIds.has(target.id)) state.selectedIds.delete(target.id);
        else state.selectedIds.add(target.id);
      } else {
        if (!state.selectedIds.has(target.id)) {
          state.selectedIds = new Set([target.id]);
        }
        const selectedItems = getSelectedNotes().map((n) => ({
          id: n.id,
          origLane: n.lane,
          origBeat: n.beat,
          origEndBeat: n.endBeat,
        }));
        state.dragMove = {
          items: selectedItems,
          anchorRawLane: cell.rawLane,
          anchorRawBeat: cell.rawBeat,
          moved: false,
        };
      }
      updateSelectionUI(true);
      return;
    }

    if (state.selectedIds.size > 0) {
      state.selectedIds.clear();
      updateSelectionUI(true);
    }
  }
});

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const cx = e.clientX - rect.left;
  const cy = e.clientY - rect.top;

  if (state.boxSelect) {
    state.boxSelect.curX = cx;
    state.boxSelect.curY = cy;
    return;
  }
  if (state.scrollDrag) {
    const dy = e.clientY - state.scrollDrag.startY;
    state.currentBeat = clampBeat(state.scrollDrag.startBeat + dy / state.pxPerBeat);
    return;
  }

  const cell = clientToCell(e.clientX, e.clientY);
  state.hoverCell = cell;

  if (state.dragMove && cell) {
    const stepBeat = 4 / state.snapDiv;
    let dLane = Math.round((cell.rawLane - state.dragMove.anchorRawLane) / state.laneSnap) * state.laneSnap;
    let dBeat = Math.round((cell.rawBeat - state.dragMove.anchorRawBeat) / stepBeat) * stepBeat;

    const items = state.dragMove.items;
    const minOrigLane = Math.min(...items.map((it) => it.origLane));
    const maxOrigLane = Math.max(...items.map((it) => it.origLane));
    const minOrigBeat = Math.min(...items.map((it) => it.origBeat));
    const maxOrigEndBeat = Math.max(...items.map((it) => it.origEndBeat));
    const maxAllowedBeat = audio.hasAudio() ? getSongEndBeat() : getTotalBeats();

    dLane = Math.max(-minOrigLane, Math.min(LANES - 1 - maxOrigLane, dLane));
    dBeat = Math.max(-minOrigBeat, Math.min(maxAllowedBeat - maxOrigEndBeat, dBeat));

    if (Math.abs(dLane) > 0.001 || Math.abs(dBeat) > 0.001 || state.dragMove.moved) {
      if (!state.dragMove.moved && (Math.abs(dLane) > 0.001 || Math.abs(dBeat) > 0.001)) {
        pushHistory();
        state.dragMove.moved = true;
      }
      const notes = getNotes();
      for (const it of items) {
        const target = notes.find((n) => n.id === it.id);
        if (!target) continue;
        target.lane = Math.round((it.origLane + dLane) * 100) / 100;
        const dur = it.origEndBeat - it.origBeat;
        target.beat = Math.max(0, it.origBeat + dBeat);
        target.endBeat = target.type === 'hold' ? Math.max(target.beat, target.beat + dur) : target.beat;
      }
      updateSelectionUI();
    }
    return;
  }

  if (state.holdDraft && cell) {
    const step = 4 / state.snapDiv;
    state.holdDraft.endBeat = clampBeat(Math.max(state.holdDraft.startBeat + step, cell.beat));
  }
});

const finalizeHoldDraft = () => {
  if (!state.holdDraft) return;
  const d = state.holdDraft;
  state.holdDraft = null;
  if (d.endBeat <= d.startBeat) return;

  const notes = getNotes();
  pushHistory();
  if (d.existingId !== null) {
    const target = notes.find((n) => n.id === d.existingId);
    if (target) target.endBeat = d.endBeat;
  } else {
    const item = {
      id: state.nextId++,
      type: 'hold',
      lane: d.lane,
      beat: d.startBeat,
      endBeat: d.endBeat,
      above: true,
      customSpeed: null,
    };
    notes.push(item);
    sortNotes();
    state.selectedIds = new Set([item.id]);
    audio.unlock();
    audio.playSe('tap', { enabled: true, volume: 0.6 });
  }
  updateStatusUI();
};

const onPointerEnd = () => {
  if (state.boxSelect) {
    const b = state.boxSelect;
    state.boxSelect = null;
    const g = getGridRect();
    const minX = Math.min(b.startX, b.curX);
    const maxX = Math.max(b.startX, b.curX);
    const minY = Math.min(b.startY, b.curY);
    const maxY = Math.max(b.startY, b.curY);

    if (Math.hypot(maxX - minX, maxY - minY) >= 4) {
      if (!b.additive) state.selectedIds.clear();
      const noteW = Math.max(10, g.laneW - 8);
      for (const n of getNotes()) {
        const nLeft = g.left + (n.lane + 0.5) * g.laneW - noteW * 0.5;
        const nRight = nLeft + noteW;
        const yHead = g.playheadY - (n.beat - state.currentBeat) * state.pxPerBeat;
        const halfH = n.type === 'drag' ? 4 : 5;
        let nTop = yHead - halfH;
        let nBottom = yHead + halfH;
        if (n.type === 'hold') {
          const yEnd = g.playheadY - (n.endBeat - state.currentBeat) * state.pxPerBeat;
          nTop = Math.min(nTop, yEnd - 2);
          nBottom = Math.max(nBottom, yEnd + 2);
        }
        if (nRight >= minX && nLeft <= maxX && nBottom >= minY && nTop <= maxY) {
          state.selectedIds.add(n.id);
        }
      }
      updateSelectionUI(true);
    }
  }

  if (state.dragMove) {
    if (state.dragMove.moved) {
      sortNotes();
      saveDraft();
    }
    state.dragMove = null;
  }

  state.scrollDrag = null;
  state.minimapDragging = false;
  if (state.holdDraft && !state.holdDraft.keyCode) {
    finalizeHoldDraft();
  }
};

window.addEventListener('pointerup', onPointerEnd);
window.addEventListener('pointercancel', onPointerEnd);

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (e.shiftKey) {
      const nextZoom = Math.max(24, Math.min(400, state.pxPerBeat + (e.deltaY < 0 ? 8 : -8)));
      state.pxPerBeat = nextZoom;
      el.zoom.value = String(Math.max(48, Math.min(220, nextZoom)));
      el.zoomNum.value = String(nextZoom);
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
  e.preventDefault();
  state.minimapDragging = true;
  jumpFromMinimap(e.clientY);
});

minimap.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

window.addEventListener('pointermove', (e) => {
  if (state.minimapDragging) {
    jumpFromMinimap(e.clientY);
  }
});

// Panel toggles (Left & Right)
function toggleLeftPanel() {
  const collapsed = el.sidebar.classList.toggle('collapsed');
  el.btnLeft.classList.toggle('active', !collapsed);
  resizeCanvas();
}

function toggleRightPanel() {
  const collapsed = el.rightPanel.classList.toggle('collapsed');
  el.btnRight.classList.toggle('active', !collapsed);
  resizeCanvas();
}

el.btnLeft.addEventListener('click', toggleLeftPanel);
el.btnRight.addEventListener('click', toggleRightPanel);

if (window.innerWidth <= 900) {
  el.rightPanel.classList.add('collapsed');
  el.btnRight.classList.remove('active');
}

// Judge Line add/delete
el.btnAddLine.addEventListener('click', () => {
  pushHistory();
  const idx = state.lines.length;
  state.lines.push(createEmptyLine(idx, DEFAULT_LINE_Y));
  state.activeLineIndex = idx;
  state.selectedIds.clear();
  state.editingEvIndex = -1;
  updateStatusUI();
});

el.btnDelLine.addEventListener('click', () => {
  if (state.lines.length <= 1) return;
  pushHistory();
  state.lines.splice(state.activeLineIndex, 1);
  state.activeLineIndex = Math.max(0, Math.min(state.lines.length - 1, state.activeLineIndex));
  state.selectedIds.clear();
  state.editingEvIndex = -1;
  updateStatusUI();
});

el.rightTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.ed-ev-tab');
  if (!btn) return;
  switchRightTab(btn.dataset.tab);
});

// Note-Only Effects handlers
el.fxKind.addEventListener('change', () => {
  if (el.fxKind.value === 'fade') el.fxIntensity.value = '0';
  else if (el.fxKind.value === 'blink') el.fxIntensity.value = '6';
  else el.fxIntensity.value = '8';
  syncFxFormFields();
});
el.fxEaseType.addEventListener('change', syncFxFormFields);
el.fxUseCur.addEventListener('click', () => {
  const cur = Math.round(state.currentBeat * 100) / 100;
  el.fxStartBeat.value = String(cur);
  el.fxEndBeat.value = String(cur + 4);
});
el.fxSave.addEventListener('click', () => {
  const line = getActiveLine();
  const startBeat = Math.max(0, Number(el.fxStartBeat.value) || 0);
  const endBeat = Math.max(startBeat, Number(el.fxEndBeat.value) || startBeat);
  const kind = el.fxKind.value || 'shake';
  let intensity = Number(el.fxIntensity.value);
  if (!Number.isFinite(intensity)) intensity = kind === 'fade' ? 0 : 8;
  if (kind === 'fade') intensity = Math.max(0, Math.min(1, intensity));
  const fx = {
    startBeat,
    endBeat,
    kind,
    intensity,
    easeType: el.fxEaseType.value || 'linear',
    easeDir: el.fxEaseDir.value || 'inOut',
  };
  pushHistory();
  if (state.editingFxIndex >= 0 && state.editingFxIndex < line.noteEffects.length) {
    line.noteEffects[state.editingFxIndex] = fx;
  } else {
    line.noteEffects.push(fx);
  }
  state.editingFxIndex = -1;
  updateStatusUI();
});
el.fxCancel.addEventListener('click', () => {
  state.editingFxIndex = -1;
  updateNoteEffectsUI();
});

// Right panel unified event editor handlers
el.evEaseType.addEventListener('change', () => {
  syncEventFormFields();
});

el.evUseCur.addEventListener('click', () => {
  const cur = Math.round(state.currentBeat * 100) / 100;
  el.evStartBeat.value = String(cur);
  el.evEndBeat.value = String(cur + 4);
});

el.evSave.addEventListener('click', () => {
  const line = getActiveLine();
  const arr = line.events;
  const startBeat = Math.max(0, Number(el.evStartBeat.value) || 0);
  const endBeat = Math.max(startBeat, Number(el.evEndBeat.value) || startBeat);
  const easeType = el.evEaseType.value || 'linear';
  const easeDir = el.evEaseDir.value || 'inOut';

  const optNum = (inputEl) => {
    const t = inputEl.value.trim();
    if (t === '') return null;
    const v = Number(t);
    return Number.isFinite(v) ? v : null;
  };

  const x = optNum(el.evX);
  const y = optNum(el.evY);
  const angle = optNum(el.evRot);
  const rawAlpha = optNum(el.evAlpha);
  const alpha = rawAlpha !== null ? Math.max(0, Math.min(1, rawAlpha)) : null;

  if (x === null && y === null && angle === null && alpha === null) {
    showMsg('X / Y / 角度 / 透明度のいずれかを入力してください。', true);
    return;
  }

  const ev = { startBeat, endBeat, x, y, angle, alpha, easeType, easeDir };
  pushHistory();
  if (state.editingEvIndex >= 0 && state.editingEvIndex < arr.length) {
    arr[state.editingEvIndex] = ev;
  } else {
    arr.push(ev);
  }
  state.editingEvIndex = -1;
  clearEventForm();
  updateStatusUI();
});

el.evCancel.addEventListener('click', () => {
  state.editingEvIndex = -1;
  clearEventForm();
  updateEventsUI();
});

// UI controls
el.btnLoad.addEventListener('click', () => audio.unlock());
el.fileInput.addEventListener('change', (e) => handleFiles(e.target.files));

window.addEventListener('dragover', (e) => e.preventDefault());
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

el.btnTest.addEventListener('click', async () => {
  el.btnTest.disabled = true;
  el.btnTest.textContent = '移動中...';
  saveDraft();
  try {
    const chart = buildExportChart();
    await saveEditorSession({
      meta: { ...state.meta, offsetMs: state.offsetMs, noteSpeed: DEFAULT_NOTE_SPEED, speedScale: 10 },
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

// Selection inspector handlers
el.selType.addEventListener('change', () => {
  const sel = getSelectedNotes();
  if (sel.length !== 1) return;
  pushHistory();
  sel[0].type = el.selType.value;
  if (sel[0].type === 'hold' && sel[0].endBeat <= sel[0].beat) {
    sel[0].endBeat = clampBeat(sel[0].beat + 4 / state.snapDiv);
  } else if (sel[0].type !== 'hold') {
    sel[0].endBeat = sel[0].beat;
  }
  updateStatusUI();
});

el.selAbove.addEventListener('change', () => {
  const sel = getSelectedNotes();
  if (sel.length !== 1) return;
  pushHistory();
  sel[0].above = el.selAbove.value !== 'false';
  updateStatusUI();
});

el.selSpeed.addEventListener('change', () => {
  const sel = getSelectedNotes();
  if (sel.length !== 1) return;
  pushHistory();
  const raw = el.selSpeed.value.trim();
  sel[0].customSpeed = raw === '' ? null : Math.max(1, Math.min(100, Number(raw) || getActiveLine().noteSpeed));
  updateStatusUI();
});

el.selLane.addEventListener('change', () => {
  const sel = getSelectedNotes();
  if (sel.length !== 1) return;
  pushHistory();
  sel[0].lane = Math.round(Math.max(0, Math.min(LANES - 1, Number(el.selLane.value) || 0)) * 100) / 100;
  sortNotes();
  updateStatusUI();
});

el.selBeat.addEventListener('change', () => {
  const sel = getSelectedNotes();
  if (sel.length !== 1) return;
  pushHistory();
  const dur = sel[0].endBeat - sel[0].beat;
  sel[0].beat = clampBeat(Number(el.selBeat.value) || 0);
  sel[0].endBeat = sel[0].type === 'hold' ? clampBeat(sel[0].beat + dur) : sel[0].beat;
  sortNotes();
  updateStatusUI();
});

el.selLen.addEventListener('change', () => {
  const sel = getSelectedNotes();
  if (sel.length !== 1 || sel[0].type !== 'hold') return;
  pushHistory();
  const len = Math.max(0.05, Number(el.selLen.value) || 0.25);
  sel[0].endBeat = clampBeat(sel[0].beat + len);
  updateStatusUI();
});

function saveSingleNoteEasing() {
  const sel = getSelectedNotes();
  if (sel.length !== 1) return;
  pushHistory();
  const mode = el.selEaseMode.value;
  if (mode === 'none') {
    sel[0].easing = null;
  } else {
    const rawLane = el.selEaseStartLane.value.trim();
    sel[0].easing = {
      mode,
      easeType: el.selEaseType.value || 'linear',
      easeDir: el.selEaseDir.value || 'inOut',
      startLane:
        rawLane === ''
          ? null
          : Math.round(Math.max(0, Math.min(LANES - 1, Number(rawLane) || 0)) * 100) / 100,
    };
  }
  updateStatusUI();
}

el.selEaseMode.addEventListener('change', saveSingleNoteEasing);
el.selEaseStartLane.addEventListener('change', saveSingleNoteEasing);
el.selEaseType.addEventListener('change', saveSingleNoteEasing);
el.selEaseDir.addEventListener('change', saveSingleNoteEasing);

el.bulkEaseType.addEventListener('change', () => {
  el.bulkEaseDir.disabled = el.bulkEaseType.value === 'linear';
});

el.btnBulkEase.addEventListener('click', () => {
  const sel = getSelectedNotes();
  if (sel.length === 0) return;
  pushHistory();
  const mode = el.bulkEaseMode.value;
  const easeType = el.bulkEaseType.value || 'linear';
  const easeDir = el.bulkEaseDir.value || 'inOut';
  for (const n of sel) {
    n.easing = mode === 'none' ? null : { mode, easeType, easeDir, startLane: n.easing?.startLane ?? null };
  }
  updateStatusUI();
  showMsg(`${sel.length} 個のノーツにイージングを適用しました。`);
});

el.btnBulkSpeed.addEventListener('click', () => {
  const sel = getSelectedNotes();
  if (sel.length === 0) return;
  pushHistory();
  const raw = el.bulkSpeed.value.trim();
  const val = raw === '' ? null : Math.max(1, Math.min(100, Number(raw) || getActiveLine().noteSpeed));
  for (const n of sel) n.customSpeed = val;
  updateStatusUI();
  showMsg(`${sel.length} 個のノーツの個別速度を更新しました。`);
});

el.selDeselect.addEventListener('click', () => {
  state.selectedIds.clear();
  updateSelectionUI();
});

el.selCopy.addEventListener('click', copySelected);
el.selPaste.addEventListener('click', pasteClipboard);
el.selFlip.addEventListener('click', flipSelected);
el.selDelete.addEventListener('click', deleteSelected);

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
  el.zoomNum.value = String(state.pxPerBeat);
});
el.zoomNum.addEventListener('change', () => {
  const raw = Number(el.zoomNum.value);
  const val = Math.max(24, Math.min(400, Math.round(Number.isFinite(raw) ? raw : 104)));
  state.pxPerBeat = val;
  el.zoom.value = String(Math.max(48, Math.min(220, val)));
  el.zoomNum.value = String(val);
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
  getActiveLine().noteSpeed = Number(el.noteSpeed.value) || DEFAULT_NOTE_SPEED;
  el.noteSpeedNum.value = String(getActiveLine().noteSpeed);
  saveDraft();
});
el.noteSpeedNum.addEventListener('change', () => {
  const raw = Number(el.noteSpeedNum.value);
  const val = Math.max(1, Math.min(100, Number.isFinite(raw) ? raw : DEFAULT_NOTE_SPEED));
  getActiveLine().noteSpeed = val;
  el.noteSpeed.value = String(Math.max(1, Math.min(50, val)));
  el.noteSpeedNum.value = String(val);
  saveDraft();
});
el.measures.addEventListener('change', () => {
  if (audio.hasAudio()) return;
  state.manualMeasures = Math.max(4, Math.min(300, Math.round(Number(el.measures.value) || 16)));
  updateStatusUI();
  saveDraft();
});

el.btnClear.addEventListener('click', () => {
  const line = getActiveLine();
  if (line.notes.length === 0) return;
  pushHistory();
  line.notes = [];
  state.selectedIds.clear();
  updateStatusUI();
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;

  if (e.ctrlKey || e.metaKey) {
    if (e.code === 'KeyZ') {
      e.preventDefault();
      undo();
    } else if (e.code === 'KeyY') {
      e.preventDefault();
      redo();
    } else if (e.code === 'KeyC') {
      e.preventDefault();
      copySelected();
    } else if (e.code === 'KeyX') {
      e.preventDefault();
      copySelected();
      deleteSelected();
    } else if (e.code === 'KeyV') {
      e.preventDefault();
      pasteClipboard();
    }
    return;
  }

  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
    return;
  }

  if (e.code === 'Delete' || e.code === 'Backspace') {
    e.preventDefault();
    if (state.selectedIds.size > 0) {
      deleteSelected();
    } else if (state.hoverCell) {
      const idx = findNoteAt(state.hoverCell.rawLane, state.hoverCell.rawBeat);
      if (idx !== -1) {
        pushHistory();
        getNotes().splice(idx, 1);
        updateStatusUI();
      }
    }
    return;
  }

  if (e.repeat) return;

  if (e.code === 'KeyQ') {
    placeNoteAtCursor('tap');
  } else if (e.code === 'KeyW') {
    placeNoteAtCursor('drag');
  } else if (e.code === 'KeyE') {
    placeNoteAtCursor('flick');
  } else if (e.code === 'KeyR' && state.hoverCell && !state.isPlaying) {
    const step = 4 / state.snapDiv;
    state.holdDraft = {
      lane: state.hoverCell.lane,
      startBeat: state.hoverCell.beat,
      endBeat: clampBeat(state.hoverCell.beat + step),
      existingId: null,
      keyCode: 'KeyR',
    };
  } else if (e.code === 'ArrowUp' && !state.isPlaying) {
    e.preventDefault();
    state.currentBeat = clampBeat(state.currentBeat + 4 / state.snapDiv);
  } else if (e.code === 'ArrowDown' && !state.isPlaying) {
    e.preventDefault();
    state.currentBeat = clampBeat(state.currentBeat - 4 / state.snapDiv);
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyR' && state.holdDraft?.keyCode === 'KeyR') {
    finalizeHoldDraft();
  }
});

window.addEventListener('resize', resizeCanvas);

function traceChamferBar(targetCtx, cx, cy, w, h, bevel) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const b = Math.min(hw * 0.45, Math.max(1, bevel));
  targetCtx.beginPath();
  targetCtx.moveTo(cx - hw + b, cy - hh);
  targetCtx.lineTo(cx + hw - b, cy - hh);
  targetCtx.lineTo(cx + hw, cy);
  targetCtx.lineTo(cx + hw - b, cy + hh);
  targetCtx.lineTo(cx - hw + b, cy + hh);
  targetCtx.lineTo(cx - hw, cy);
  targetCtx.closePath();
}

function drawPhigrosNote(g, type, lane, beat, endBeat, alpha = 1, isSelected = false, customSpeed = null, above = true, isMulti = false, hasEase = false) {
  const y = g.playheadY - (beat - state.currentBeat) * state.pxPerBeat;
  const w = Math.max(10, g.laneW - 8);
  const cx = g.left + (lane + 0.5) * g.laneW;
  const x = cx - w * 0.5;
  const isDrag = type === 'drag';
  const isFlick = type === 'flick';
  const drawW = isDrag ? w * 0.94 : w;
  const h = isDrag ? 8 : 10;
  const bevel = isDrag ? h * 0.65 : h * 0.48;

  ctx.save();
  ctx.globalAlpha = alpha;

  if (type === 'hold') {
    const yEnd = g.playheadY - (endBeat - state.currentBeat) * state.pxPerBeat;
    const topY = Math.min(y, yEnd);
    const bodyH = Math.max(4, Math.abs(y - yEnd));
    const bw = w * 0.86;
    const bx = cx - bw * 0.5;
    ctx.fillStyle = COLORS.holdBody;
    ctx.fillRect(bx, topY, bw, bodyH);
    ctx.fillStyle = 'rgba(205, 246, 255, 0.92)';
    ctx.fillRect(bx, topY, 2, bodyH);
    ctx.fillRect(bx + bw - 2, topY, 2, bodyH);
    traceChamferBar(ctx, cx, yEnd, bw + 2, 4, 2);
    ctx.fillStyle = '#9be8ff';
    ctx.fill();
  }

  if (isSelected) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 4, y - h * 0.5 - 4, w + 8, h + 8);
  }

  if (isMulti) {
    traceChamferBar(ctx, cx, y, drawW + 8, h + 7, bevel + 2.2);
    ctx.fillStyle = '#06080d';
    ctx.fill();
    traceChamferBar(ctx, cx, y, drawW + 6, h + 5, bevel + 1.8);
    ctx.fillStyle = '#ffe45e';
    ctx.fill();
    traceChamferBar(ctx, cx, y, drawW + 2, h + 2, bevel + 0.6);
    ctx.fillStyle = '#090b10';
    ctx.fill();
  } else {
    traceChamferBar(ctx, cx, y, drawW + 2, h + 2, bevel + 0.5);
    ctx.fillStyle = '#090b10';
    ctx.fill();
  }

  const baseColor = isDrag ? '#ffe44d' : isFlick ? '#ff4f76' : '#3dd8ff';
  const coreColor = isDrag ? '#fffbe0' : isFlick ? '#ffe8ee' : '#ebfbff';

  traceChamferBar(ctx, cx, y, drawW, h, bevel);
  ctx.fillStyle = baseColor;
  ctx.fill();

  traceChamferBar(ctx, cx, y, drawW * 0.82, Math.max(2, h * 0.34), 1.5);
  ctx.fillStyle = coreColor;
  ctx.fill();

  if (isFlick) {
    ctx.fillStyle = '#ffd0db';
    ctx.fillRect(cx - drawW * 0.32, y - h * 0.14, drawW * 0.12, h * 0.28);
    ctx.fillRect(cx + drawW * 0.20, y - h * 0.14, drawW * 0.12, h * 0.28);
    const ds = h * 0.6;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, y - ds);
    ctx.lineTo(cx + ds * 1.4, y);
    ctx.lineTo(cx, y + ds);
    ctx.lineTo(cx - ds * 1.4, y);
    ctx.closePath();
    ctx.fill();
  }

  const tags = [];
  if (!above) tags.push('裏');
  if (customSpeed != null) tags.push(`v${customSpeed}`);
  if (hasEase) tags.push('E');
  if (tags.length > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tags.join(' '), x + w + 4, y);
  }

  ctx.restore();
}

function renderLinePreview() {
  if (el.rightPanel.classList.contains('collapsed')) return;
  const pw = previewCanvas.width;
  const ph = previewCanvas.height;
  pctx.fillStyle = COLORS.bg;
  pctx.fillRect(0, 0, pw, ph);

  pctx.strokeStyle = 'rgba(255,255,255,0.08)';
  pctx.strokeRect(0.5, 0.5, pw - 1, ph - 1);

  // Center (0, 0) crosshair axes
  pctx.strokeStyle = 'rgba(255,255,255,0.10)';
  pctx.beginPath();
  pctx.moveTo(pw * 0.5, 0);
  pctx.lineTo(pw * 0.5, ph);
  pctx.moveTo(0, ph * 0.5);
  pctx.lineTo(pw, ph * 0.5);
  pctx.stroke();

  const curSec = beatToSec(state.currentBeat);
  state.lines.forEach((line, idx) => {
    const compiled = compileLineEvents(line);
    const evalObj = {
      moveEvents: compiled.moveEvents,
      rotateEvents: compiled.rotateEvents,
      alphaEvents: compiled.alphaEvents,
      floorSegments: [],
    };
    const ls = evaluateLine(evalObj, curSec);
    const isActive = idx === state.activeLineIndex;

    pctx.save();
    pctx.translate(ls.x * pw, ls.y * ph);
    pctx.rotate(ls.angleRad);
    pctx.globalAlpha = Math.max(0.12, ls.alpha * (isActive ? 1 : 0.45));
    pctx.strokeStyle = isActive ? COLORS.lineAP : COLORS.lineFC;
    pctx.lineWidth = isActive ? 2.5 : 1.5;
    pctx.beginPath();
    pctx.moveTo(-pw, 0);
    pctx.lineTo(pw, 0);
    pctx.stroke();

    // Small center dot for line origin
    pctx.fillStyle = isActive ? COLORS.lineAP : COLORS.lineFC;
    pctx.fillRect(-3, -3, 6, 6);
    pctx.restore();
  });
}

function renderMinimap(totalBeats) {
  mctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  mctx.fillStyle = '#0f131c';
  mctx.fillRect(0, 0, state.miniW, state.miniH);

  const toY = (b) => state.miniH * (1 - Math.max(0, Math.min(1, b / totalBeats)));

  for (const n of getNotes()) {
    const y = toY(n.beat);
    mctx.fillStyle = n.type === 'flick' ? COLORS.flick : n.type === 'drag' ? COLORS.drag : COLORS.tap;
    mctx.fillRect(4 + n.lane * 3.2, y - 1, 2.5, 2);
  }

  const endY = toY(getSongEndBeat());
  mctx.fillStyle = COLORS.danger;
  mctx.fillRect(0, endY - 1, state.miniW, 2);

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

    for (const line of state.lines) {
      for (const n of line.notes) {
        if (n.beat > state.lastPlayedBeat && n.beat <= nextBeat) {
          audio.playSe(n.type, { enabled: true, volume: 0.7 });
        }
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

  ctx.strokeStyle = COLORS.lineAP;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(g.left - 12, g.playheadY);
  ctx.lineTo(g.left + g.width + 12, g.playheadY);
  ctx.stroke();

  // Count notes per beat across all judge lines for simultaneous highlight
  const beatCounts = new Map();
  for (const l of state.lines) {
    for (const n of l.notes) {
      const k = Math.round(n.beat * 200);
      beatCounts.set(k, (beatCounts.get(k) || 0) + 1);
    }
  }

  for (const n of getNotes()) {
    const topBeat = n.type === 'hold' ? n.endBeat : n.beat;
    if (topBeat < minViewBeat - 2 || n.beat > maxViewBeat + 2) continue;
    const isMulti = (beatCounts.get(Math.round(n.beat * 200)) || 0) >= 2;
    drawPhigrosNote(
      g,
      n.type,
      n.lane,
      n.beat,
      n.endBeat,
      1,
      state.selectedIds.has(n.id),
      n.customSpeed,
      n.above !== false,
      isMulti,
      Boolean(n.easing && n.easing.mode && n.easing.mode !== 'none')
    );
  }

  if (state.holdDraft) {
    drawPhigrosNote(g, 'hold', state.holdDraft.lane, state.holdDraft.startBeat, state.holdDraft.endBeat, 0.7);
  } else if (state.hoverCell && state.tool !== 'erase' && !state.isPlaying && !state.boxSelect) {
    drawPhigrosNote(g, state.tool, state.hoverCell.lane, state.hoverCell.beat, state.hoverCell.beat + step, 0.3);
  }

  if (state.boxSelect) {
    const b = state.boxSelect;
    const bx = Math.min(b.startX, b.curX);
    const by = Math.min(b.startY, b.curY);
    const bw = Math.abs(b.curX - b.startX);
    const bh = Math.abs(b.curY - b.startY);
    ctx.save();
    ctx.fillStyle = 'rgba(94, 200, 255, 0.14)';
    ctx.strokeStyle = COLORS.lineFC;
    ctx.lineWidth = 1.5;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);
    ctx.restore();
  }

  renderMinimap(totalBeats);
  renderLinePreview();
  requestAnimationFrame(renderLoop);
}

loadDraft();
resizeCanvas();
updateStatusUI();
restoreEditorAssets();
requestAnimationFrame(renderLoop);
