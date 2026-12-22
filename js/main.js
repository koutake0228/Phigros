import {
  DEFAULT_SETTINGS,
  LEAD_IN_SEC,
  SETTINGS_STORAGE_KEY,
} from './constants.js';
import { AudioEngine } from './audio.js';
import { evaluateLine, normalizeChart } from './chart.js';
import {
  clearPlayerSession,
  loadEditorSession,
  loadPlayerSession,
  savePlayerSession,
} from './draft-store.js';
import { InputManager } from './input.js';
import { JudgeEngine } from './judge.js';
import { detectAndParseFile, packPhi } from './phi-format.js';
import { Renderer } from './renderer.js';
import { SAMPLE_CHART, SAMPLE_META } from './sample-chart.js';

const canvas = document.getElementById('game-canvas');
const renderer = new Renderer(canvas);
const audio = new AudioEngine();
const input = new InputManager(canvas, (cx, cy) => renderer.screenToPlayfield(cx, cy));

const el = {
  overlayMenu: document.getElementById('overlay-menu'),
  overlayPause: document.getElementById('overlay-pause'),
  overlayResult: document.getElementById('overlay-result'),
  btnPause: document.getElementById('btn-pause'),
  songTitle: document.getElementById('song-title'),
  songSub: document.getElementById('song-sub'),
  jacketBox: document.getElementById('jacket-box'),
  statusChart: document.getElementById('status-chart'),
  statusAudio: document.getElementById('status-audio'),
  dropZone: document.getElementById('drop-zone'),
  fileInput: document.getElementById('file-input'),
  btnPickFiles: document.getElementById('btn-pick-files'),
  messageBar: document.getElementById('message-bar'),
  inputOffset: document.getElementById('input-offset'),
  offsetMinus: document.getElementById('offset-minus'),
  offsetPlus: document.getElementById('offset-plus'),
  inputNoteSize: document.getElementById('input-note-size'),
  inputNoteSizeNum: document.getElementById('input-note-size-num'),
  inputAutoplay: document.getElementById('input-autoplay'),
  inputSeEnabled: document.getElementById('input-se-enabled'),
  inputSeVolume: document.getElementById('input-se-volume'),
  inputSeVolumeNum: document.getElementById('input-se-volume-num'),
  inputForceLandscape: document.getElementById('input-force-landscape'),
  btnPlay: document.getElementById('btn-play'),
  btnExportPhi: document.getElementById('btn-export-phi'),
  btnFullscreen: document.getElementById('btn-fullscreen'),
  btnResetSample: document.getElementById('btn-reset-sample'),
  pauseReason: document.getElementById('pause-reason'),
  btnResume: document.getElementById('btn-resume'),
  btnRestart: document.getElementById('btn-restart'),
  btnToMenu: document.getElementById('btn-to-menu'),
  resRank: document.getElementById('res-rank'),
  resScore: document.getElementById('res-score'),
  resAcc: document.getElementById('res-acc'),
  resP: document.getElementById('res-p'),
  resG: document.getElementById('res-g'),
  resB: document.getElementById('res-b'),
  resM: document.getElementById('res-m'),
  btnRetry: document.getElementById('btn-retry'),
  btnResultMenu: document.getElementById('btn-result-menu'),
};

const appState = {
  screen: 'menu', // 'menu' | 'playing' | 'paused' | 'result'
  meta: { ...SAMPLE_META },
  rawChart: SAMPLE_CHART,
  chart: normalizeChart(SAMPLE_CHART, SAMPLE_META),
  audioAsset: null, // { bytes, mime, name }
  jacketAsset: null, // { bytes, mime, name }
  jacketUrl: null,
  judge: null,
  settings: loadSettings(),
  lastFrameTime: performance.now() / 1000,
  ignoreBlurUntil: 0,
};

appState.judge = new JudgeEngine(appState.chart);

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
  } catch {
    // Ignore storage errors
  }
  return { ...DEFAULT_SETTINGS };
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appState.settings));
  } catch {
    // Ignore storage errors
  }
}

function showMessage(text, isError = false) {
  el.messageBar.textContent = text;
  el.messageBar.classList.remove('hidden', 'error');
  if (isError) el.messageBar.classList.add('error');
}

function clearMessage() {
  el.messageBar.classList.add('hidden');
}

function applyJacketAsset(jacketAsset) {
  if (appState.jacketUrl) {
    URL.revokeObjectURL(appState.jacketUrl);
    appState.jacketUrl = null;
  }
  appState.jacketAsset = jacketAsset || null;

  if (!jacketAsset) {
    renderer.setJacketImage(null);
    el.jacketBox.innerHTML = '<span>NO JACKET</span>';
    return;
  }

  const blob = new Blob([jacketAsset.bytes], { type: jacketAsset.mime || 'image/png' });
  const url = URL.createObjectURL(blob);
  appState.jacketUrl = url;

  const img = new Image();
  img.onload = () => {
    renderer.setJacketImage(img);
  };
  img.src = url;

  el.jacketBox.innerHTML = '';
  const thumb = document.createElement('img');
  thumb.src = url;
  thumb.alt = 'Jacket';
  el.jacketBox.appendChild(thumb);
}

function updateMenuUI() {
  el.songTitle.textContent = appState.meta.title || 'Untitled';
  const composer = appState.meta.composer || 'Unknown';
  const diff = appState.meta.difficulty || 'IN';
  el.songSub.textContent = `${composer} / ${diff}`;

  el.statusChart.textContent = `${appState.chart.totalNotes} notes / 速度 ${appState.chart.noteSpeed}`;

  if (audio.hasAudio()) {
    const dur = audio.getDuration().toFixed(1);
    el.statusAudio.textContent = `${audio.audioName || '読み込み済み'} (${dur}s)`;
    el.statusAudio.className = 'ok';
    el.btnPlay.textContent = 'プレイ開始';
  } else {
    el.statusAudio.textContent = '未読み込み（無音テスト再生）';
    el.statusAudio.className = 'warn';
    el.btnPlay.textContent = '無音テスト再生';
  }

  el.inputOffset.value = String(appState.settings.offsetMs);
  const noteSize = Number(appState.settings.noteSize) || 1.0;
  el.inputNoteSize.value = String(Math.max(0.6, Math.min(1.6, noteSize)));
  el.inputNoteSizeNum.value = noteSize.toFixed(2);
  el.inputAutoplay.checked = Boolean(appState.settings.autoPlay);
  el.inputSeEnabled.checked = appState.settings.seEnabled !== false;
  const volPct = Math.round((appState.settings.seVolume ?? 0.7) * 100);
  el.inputSeVolume.value = String(volPct);
  el.inputSeVolumeNum.value = String(volPct);
  el.inputForceLandscape.checked = appState.settings.forceLandscape !== false;
  renderer.setForceLandscape(appState.settings.forceLandscape !== false);
  el.btnPause.classList.toggle('rotated-landscape', renderer.isRotated());
}

function syncLayout() {
  renderer.resize();
  el.btnPause.classList.toggle('rotated-landscape', renderer.isRotated());
}

async function tryEnterFullscreenAndLandscape() {
  const docEl = document.documentElement;
  try {
    if (!document.fullscreenElement && !document.webkitFullscreenElement && !document.mozFullScreenElement) {
      if (docEl.requestFullscreen) {
        await docEl.requestFullscreen({ navigationUI: 'hide' });
      } else if (docEl.webkitRequestFullscreen) {
        docEl.webkitRequestFullscreen();
      } else if (docEl.mozRequestFullScreen) {
        docEl.mozRequestFullScreen();
      }
    }
  } catch {
    // iPhone Safari does not support Fullscreen API on non-video elements
  }
  try {
    if (screen.orientation && screen.orientation.lock) {
      await screen.orientation.lock('landscape');
    }
  } catch {
    // Fallback is handled automatically by Renderer 90-deg rotation
  }
  syncLayout();
}

async function toggleFullscreen() {
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement;
  if (fsEl) {
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      else if (document.mozCancelFullScreen) document.mozCancelFullScreen();
    } catch {
      // Ignore exit error
    }
    syncLayout();
    return;
  }

  const docEl = document.documentElement;
  if (!docEl.requestFullscreen && !docEl.webkitRequestFullscreen && !docEl.mozRequestFullScreen) {
    showMessage('iPhone Safari では「共有 → ホーム画面に追加」から開くとアドレスバー無しの全画面で遊べます。');
    return;
  }
  await tryEnterFullscreenAndLandscape();
}

function setScreen(next) {
  appState.screen = next;
  el.overlayMenu.classList.toggle('hidden', next !== 'menu');
  el.overlayPause.classList.toggle('hidden', next !== 'paused');
  el.overlayResult.classList.toggle('hidden', next !== 'result');
  el.btnPause.classList.toggle('hidden', next !== 'playing');
  input.setEnabled(next === 'playing');
}

function startGame() {
  audio.unlock();
  appState.ignoreBlurUntil = performance.now() + 600;
  const isTouchDevice = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (isTouchDevice && (appState.settings.forceLandscape || window.innerWidth < window.innerHeight)) {
    tryEnterFullscreenAndLandscape();
  }
  appState.judge = new JudgeEngine(appState.chart);
  input.clear();
  appState.lastFrameTime = performance.now() / 1000;
  audio.play(-LEAD_IN_SEC);
  setScreen('playing');
}

function pauseGame(reason = '') {
  if (appState.screen !== 'playing') return;
  audio.pause();
  el.pauseReason.textContent = reason;
  setScreen('paused');
}

function resumeGame() {
  if (appState.screen !== 'paused') return;
  appState.ignoreBlurUntil = performance.now() + 600;
  audio.resume();
  appState.lastFrameTime = performance.now() / 1000;
  setScreen('playing');
}

function backToMenu() {
  audio.stop();
  input.clear();
  setScreen('menu');
  updateMenuUI();
}

function showResult() {
  audio.stop();
  input.clear();
  const sum = appState.judge.getSummary();
  el.resRank.textContent = sum.rank;
  el.resScore.textContent = String(sum.score).padStart(7, '0');
  el.resAcc.textContent = `Accuracy ${(sum.accuracy * 100).toFixed(2)}% / Max Combo ${sum.maxCombo}`;
  el.resP.textContent = String(sum.perfect);
  el.resG.textContent = String(sum.good);
  el.resB.textContent = String(sum.bad);
  el.resM.textContent = String(sum.miss);
  setScreen('result');
}

async function handleFiles(fileList) {
  if (!fileList || fileList.length === 0) return;
  clearMessage();
  audio.unlock();

  const okMsgs = [];
  const errMsgs = [];
  for (const file of fileList) {
    try {
      const parsed = await detectAndParseFile(file);
      if (parsed.kind === 'phi') {
        appState.rawChart = parsed.chart;
        appState.meta = { ...SAMPLE_META, ...parsed.meta };
        appState.chart = normalizeChart(parsed.chart, appState.meta);
        appState.judge = new JudgeEngine(appState.chart);

        if (parsed.audio && parsed.audio.bytes) {
          try {
            const dur = await audio.decodeAudio(parsed.audio.bytes, parsed.audio.name || file.name, parsed.audio.mime);
            appState.audioAsset = parsed.audio;
            okMsgs.push(`.phi「${appState.meta.title}」読込 (${appState.chart.totalNotes} notes / 音源 ${dur.toFixed(1)}s)`);
          } catch (decodeErr) {
            appState.audioAsset = null;
            audio.clearAudio();
            okMsgs.push(`.phi「${appState.meta.title}」読込 (${appState.chart.totalNotes} notes / 音源デコード失敗: ${decodeErr?.message || '非対応形式'})`);
          }
        } else {
          appState.audioAsset = null;
          audio.clearAudio();
          okMsgs.push(`.phi「${appState.meta.title}」読込 (${appState.chart.totalNotes} notes / 音源なし)`);
        }
        applyJacketAsset(parsed.jacket || null);
      } else if (parsed.kind === 'chart') {
        appState.rawChart = parsed.chart;
        appState.meta = {
          ...appState.meta,
          ...parsed.meta,
          title: parsed.meta.title || file.name.replace(/\.[^.]+$/, ''),
        };
        appState.chart = normalizeChart(parsed.chart, appState.meta);
        appState.judge = new JudgeEngine(appState.chart);
        okMsgs.push(`譜面「${file.name}」を読み込みました`);
      } else if (parsed.kind === 'audio') {
        await audio.decodeAudio(parsed.bytes, file.name, parsed.mime);
        appState.audioAsset = {
          bytes: parsed.bytes,
          mime: parsed.mime,
          name: parsed.name || file.name,
        };
        if (appState.meta.title === SAMPLE_META.title) {
          appState.meta.title = file.name.replace(/\.[^.]+$/, '');
          appState.meta.composer = 'Local Audio';
        }
        okMsgs.push(`音源「${file.name}」を読み込みました`);
      } else if (parsed.kind === 'jacket') {
        applyJacketAsset({
          bytes: parsed.bytes,
          mime: parsed.mime,
          name: parsed.name || file.name,
        });
        okMsgs.push(`ジャケット「${file.name}」を読み込みました`);
      }
    } catch (err) {
      errMsgs.push(err.message || `読み込みに失敗しました: ${file.name}`);
    }
  }

  el.fileInput.value = '';
  if (errMsgs.length > 0) {
    showMessage([...okMsgs, ...errMsgs].join(' / '), true);
  } else if (okMsgs.length > 0) {
    showMessage(okMsgs.join(' / '), false);
  }
  persistPlayerState();
  updateMenuUI();
}

function persistPlayerState() {
  savePlayerSession({
    meta: appState.meta,
    rawChart: appState.rawChart,
    audioAsset: appState.audioAsset,
    jacketAsset: appState.jacketAsset,
  });
}

function exportPhiPack() {
  try {
    const { blob } = packPhi({
      meta: appState.meta,
      chart: appState.rawChart,
      audioBytes: appState.audioAsset?.bytes || null,
      audioMime: appState.audioAsset?.mime || 'audio/mpeg',
      audioName: appState.audioAsset?.name || 'audio.mp3',
      jacketBytes: appState.jacketAsset?.bytes || null,
      jacketMime: appState.jacketAsset?.mime || 'image/png',
      jacketName: appState.jacketAsset?.name || 'jacket.png',
    });

    const safeTitle = (appState.meta.title || 'chart')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim() || 'chart';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeTitle}.phi`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    showMessage(`「${safeTitle}.phi」を書き出しました。友達にそのまま共有できます。`);
  } catch (err) {
    showMessage(err.message || '.phi の書き出しに失敗しました。', true);
  }
}

function resetToSample() {
  audio.clearAudio();
  appState.audioAsset = null;
  applyJacketAsset(null);
  appState.meta = { ...SAMPLE_META };
  appState.rawChart = SAMPLE_CHART;
  appState.chart = normalizeChart(SAMPLE_CHART, SAMPLE_META);
  appState.judge = new JudgeEngine(appState.chart);
  clearPlayerSession();
  showMessage('テスト用サンプル譜面（音源なし）に戻しました。');
  updateMenuUI();
}

// Event bindings
window.addEventListener('resize', syncLayout);
window.addEventListener('orientationchange', () => setTimeout(syncLayout, 120));
document.addEventListener('fullscreenchange', () => setTimeout(syncLayout, 80));
document.addEventListener('webkitfullscreenchange', () => setTimeout(syncLayout, 80));
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncLayout);
}

el.btnPickFiles.addEventListener('click', () => {
  audio.unlock();
});

el.fileInput.addEventListener('change', (e) => {
  handleFiles(e.target.files);
});

el.dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  el.dropZone.classList.add('dragover');
});

el.dropZone.addEventListener('dragleave', () => {
  el.dropZone.classList.remove('dragover');
});

el.dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  el.dropZone.classList.remove('dragover');
  handleFiles(e.dataTransfer?.files);
});

el.offsetMinus.addEventListener('click', () => {
  appState.settings.offsetMs = Math.max(-500, appState.settings.offsetMs - 5);
  saveSettings();
  updateMenuUI();
});

el.offsetPlus.addEventListener('click', () => {
  appState.settings.offsetMs = Math.min(500, appState.settings.offsetMs + 5);
  saveSettings();
  updateMenuUI();
});

el.inputOffset.addEventListener('change', () => {
  const val = Number(el.inputOffset.value) || 0;
  appState.settings.offsetMs = Math.max(-500, Math.min(500, Math.round(val)));
  saveSettings();
  updateMenuUI();
});

el.inputNoteSize.addEventListener('input', () => {
  const val = Number(el.inputNoteSize.value) || 1.0;
  appState.settings.noteSize = val;
  el.inputNoteSizeNum.value = val.toFixed(2);
  saveSettings();
});

el.inputNoteSizeNum.addEventListener('change', () => {
  const raw = Number(el.inputNoteSizeNum.value);
  const val = Math.max(0.5, Math.min(2.0, Number.isFinite(raw) ? raw : 1.0));
  appState.settings.noteSize = val;
  el.inputNoteSize.value = String(Math.max(0.6, Math.min(1.6, val)));
  el.inputNoteSizeNum.value = val.toFixed(2);
  saveSettings();
});

el.inputAutoplay.addEventListener('change', () => {
  appState.settings.autoPlay = Boolean(el.inputAutoplay.checked);
  saveSettings();
});

el.inputSeEnabled.addEventListener('change', () => {
  appState.settings.seEnabled = Boolean(el.inputSeEnabled.checked);
  saveSettings();
  if (appState.settings.seEnabled) {
    audio.unlock();
    audio.playSe('tap', { enabled: true, volume: appState.settings.seVolume });
  }
});

el.inputSeVolume.addEventListener('input', () => {
  const pct = Number(el.inputSeVolume.value) || 0;
  appState.settings.seVolume = pct / 100;
  el.inputSeVolumeNum.value = String(pct);
  saveSettings();
});

el.inputSeVolumeNum.addEventListener('change', () => {
  const raw = Number(el.inputSeVolumeNum.value);
  const pct = Math.max(0, Math.min(100, Math.round(Number.isFinite(raw) ? raw : 70)));
  appState.settings.seVolume = pct / 100;
  el.inputSeVolume.value = String(pct);
  el.inputSeVolumeNum.value = String(pct);
  saveSettings();
});

el.inputForceLandscape.addEventListener('change', () => {
  appState.settings.forceLandscape = Boolean(el.inputForceLandscape.checked);
  saveSettings();
  renderer.setForceLandscape(appState.settings.forceLandscape);
  syncLayout();
});

el.btnPlay.addEventListener('click', startGame);
el.btnExportPhi.addEventListener('click', exportPhiPack);
el.btnFullscreen.addEventListener('click', toggleFullscreen);
el.btnResetSample.addEventListener('click', resetToSample);
el.btnPause.addEventListener('click', () => pauseGame(''));
el.btnResume.addEventListener('click', resumeGame);
el.btnRestart.addEventListener('click', startGame);
el.btnToMenu.addEventListener('click', backToMenu);
el.btnRetry.addEventListener('click', startGame);
el.btnResultMenu.addEventListener('click', backToMenu);

// Background / tab switch auto-pause (prevents note jump on mobile Safari & desktop)
document.addEventListener('visibilitychange', () => {
  if (document.hidden && appState.screen === 'playing') {
    pauseGame('バックグラウンド移動を検知したため一時停止しました');
  }
});
window.addEventListener('pagehide', () => {
  if (appState.screen === 'playing') {
    pauseGame('ページ非表示のため一時停止しました');
  }
});
window.addEventListener('blur', () => {
  if (appState.screen === 'playing' && performance.now() >= appState.ignoreBlurUntil) {
    pauseGame('フォーカスが外れたため一時停止しました');
  }
});

// Main loop
function tick() {
  const now = performance.now() / 1000;
  const dt = Math.min(0.05, Math.max(0.001, now - appState.lastFrameTime));
  appState.lastFrameTime = now;

  const totalOffsetSec = ((appState.meta.offsetMs || 0) + appState.settings.offsetMs) / 1000;
  const totalDuration = audio.hasAudio() ? audio.getDuration() + 0.5 : appState.chart.durationSec;

  if (appState.screen === 'playing') {
    const chartTime = audio.getCurrentTime() - totalOffsetSec;
    const lineStates = appState.chart.judgeLines.map((line) => evaluateLine(line, chartTime));
    const pointers = input.getActivePointers();

    appState.judge.update(chartTime, lineStates, pointers, {
      autoPlay: appState.settings.autoPlay,
      dt,
      onHit: (noteType) =>
        audio.playSe(noteType, {
          enabled: appState.settings.seEnabled !== false,
          volume: appState.settings.seVolume ?? 0.7,
        }),
    });
    input.endFrame();

    renderer.render({
      chart: appState.chart,
      lineStates,
      judgeState: appState.judge,
      chartTime,
      totalDuration,
      noteSpeed: appState.chart.noteSpeed,
      noteSize: appState.settings.noteSize ?? 1.0,
      autoPlay: appState.settings.autoPlay,
      silentMode: !audio.hasAudio(),
      meta: appState.meta,
      isPlaying: true,
    });

    if (appState.judge.isFinished(chartTime, totalDuration)) {
      showResult();
    }
  } else {
    // Render crisp preview behind menu / pause / result
    const previewTime = appState.screen === 'paused' ? audio.getCurrentTime() - totalOffsetSec : 0;
    const lineStates = appState.chart.judgeLines.map((line) => evaluateLine(line, previewTime));
    renderer.render({
      chart: appState.chart,
      lineStates,
      judgeState: appState.judge,
      chartTime: previewTime,
      totalDuration,
      noteSpeed: appState.chart.noteSpeed,
      noteSize: appState.settings.noteSize ?? 1.0,
      autoPlay: appState.settings.autoPlay,
      silentMode: !audio.hasAudio(),
      meta: appState.meta,
      isPlaying: false,
    });
  }

  requestAnimationFrame(tick);
}

async function applyRestoredSession(session) {
  appState.meta = { ...SAMPLE_META, ...(session.meta || {}) };
  appState.rawChart = session.rawChart || session.chart;
  appState.chart = normalizeChart(appState.rawChart, appState.meta);
  appState.judge = new JudgeEngine(appState.chart);
  applyJacketAsset(session.jacketAsset || null);

  let audioText = '音源なし';
  if (session.audioAsset && session.audioAsset.bytes) {
    appState.audioAsset = session.audioAsset;
    try {
      const dur = await audio.decodeAudio(
        session.audioAsset.bytes,
        session.audioAsset.name || 'audio',
        session.audioAsset.mime
      );
      audioText = `音源 ${dur.toFixed(1)}s`;
    } catch {
      audio.clearAudio();
      audioText = '音源デコード失敗';
    }
  } else {
    appState.audioAsset = null;
    audio.clearAudio();
  }
  return audioText;
}

async function restoreInitialState() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('from') === 'editor') {
    if (params.get('auto') === '1') {
      appState.settings.autoPlay = true;
    }

    const session = await loadEditorSession();
    if (session && session.chart) {
      const audioText = await applyRestoredSession(session);
      persistPlayerState();
      showMessage(`エディタから読み込みました（${appState.chart.totalNotes} notes / ${audioText}）。「プレイ開始」で確認できます。`);
      updateMenuUI();
      return;
    }

    try {
      const raw = localStorage.getItem('phigros_proto_editor_draft_v1');
      if (raw) {
        const d = JSON.parse(raw);
        if (Array.isArray(d.notes)) {
          const bpm = Number(d.bpm) || 128;
          const noteSpeed = Number(d.noteSpeed) || 10;
          const offsetMs = Number(d.offsetMs) || 0;
          const lanes = 6;
          const notes = d.notes.map((n) => {
            const out = {
              type: n.type || 'tap',
              time: Number((n.beat * (60 / bpm)).toFixed(4)),
              positionX: Number((-0.42 + ((n.lane + 0.5) / lanes) * 0.84).toFixed(4)),
              above: true,
            };
            if (out.type === 'hold') {
              out.holdDuration = Number(Math.max(0.05, (n.endBeat - n.beat) * (60 / bpm)).toFixed(4));
            }
            return out;
          });
          const chartObj = {
            bpm,
            offsetMs,
            noteSpeed,
            judgeLines: [
              {
                moveEvents: [{ startTime: 0, endTime: 1, startX: 0.5, endX: 0.5, startY: 0.78, endY: 0.78, easing: 'linear' }],
                rotateEvents: [{ startTime: 0, endTime: 1, start: 0, end: 0, easing: 'linear' }],
                alphaEvents: [{ startTime: 0, endTime: 1, start: 1, end: 1, easing: 'linear' }],
                speedEvents: [{ startTime: 0, endTime: 9999, value: 1.0 }],
                notes,
              },
            ],
          };
          appState.meta = { ...SAMPLE_META, ...(d.meta || {}), noteSpeed, offsetMs };
          appState.rawChart = chartObj;
          appState.chart = normalizeChart(chartObj, appState.meta);
          appState.judge = new JudgeEngine(appState.chart);
          persistPlayerState();
          showMessage(`エディタの下書き「${appState.meta.title}」を読み込みました（音源がある場合は別途読み込んでください）。`);
          updateMenuUI();
          return;
        }
      }
    } catch {
      // Ignore invalid draft
    }
  }

  // Restore last loaded .phi / chart / audio / jacket when returning from editor
  const lastPlayer = await loadPlayerSession();
  if (lastPlayer && (lastPlayer.rawChart || lastPlayer.chart)) {
    await applyRestoredSession(lastPlayer);
    updateMenuUI();
  }
}

updateMenuUI();
setScreen('menu');
restoreInitialState();
requestAnimationFrame(tick);
