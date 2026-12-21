import {
  DEFAULT_SETTINGS,
  LEAD_IN_SEC,
  SETTINGS_STORAGE_KEY,
} from './constants.js';
import { AudioEngine } from './audio.js';
import { evaluateLine, normalizeChart } from './chart.js';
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
  inputSpeed: document.getElementById('input-speed'),
  speedVal: document.getElementById('speed-val'),
  inputAutoplay: document.getElementById('input-autoplay'),
  btnPlay: document.getElementById('btn-play'),
  btnExportPhi: document.getElementById('btn-export-phi'),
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

  el.statusChart.textContent = `${appState.chart.totalNotes} notes / ${appState.chart.judgeLines.length} lines`;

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
  el.inputSpeed.value = String(appState.settings.noteSpeed);
  el.speedVal.textContent = Number(appState.settings.noteSpeed).toFixed(1);
  el.inputAutoplay.checked = Boolean(appState.settings.autoPlay);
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

  const messages = [];
  for (const file of fileList) {
    try {
      const parsed = await detectAndParseFile(file);
      if (parsed.kind === 'phi') {
        appState.rawChart = parsed.chart;
        appState.meta = { ...SAMPLE_META, ...parsed.meta };
        appState.chart = normalizeChart(parsed.chart, appState.meta);

        if (parsed.audio && parsed.audio.bytes) {
          appState.audioAsset = parsed.audio;
          await audio.decodeAudio(parsed.audio.bytes, parsed.audio.name || file.name);
        } else {
          appState.audioAsset = null;
          audio.clearAudio();
        }
        applyJacketAsset(parsed.jacket || null);
        messages.push(`.phi パック「${appState.meta.title}」を読み込みました`);
      } else if (parsed.kind === 'chart') {
        appState.rawChart = parsed.chart;
        appState.meta = {
          ...appState.meta,
          ...parsed.meta,
          title: parsed.meta.title || file.name.replace(/\.[^.]+$/, ''),
        };
        appState.chart = normalizeChart(parsed.chart, appState.meta);
        messages.push(`譜面「${file.name}」を読み込みました`);
      } else if (parsed.kind === 'audio') {
        appState.audioAsset = {
          bytes: parsed.bytes,
          mime: parsed.mime,
          name: parsed.name || file.name,
        };
        await audio.decodeAudio(parsed.bytes, file.name);
        if (appState.meta.title === SAMPLE_META.title) {
          appState.meta.title = file.name.replace(/\.[^.]+$/, '');
          appState.meta.composer = 'Local Audio';
        }
        messages.push(`音源「${file.name}」を読み込みました`);
      } else if (parsed.kind === 'jacket') {
        applyJacketAsset({
          bytes: parsed.bytes,
          mime: parsed.mime,
          name: parsed.name || file.name,
        });
        messages.push(`ジャケット「${file.name}」を読み込みました`);
      }
    } catch (err) {
      showMessage(err.message || `読み込みに失敗しました: ${file.name}`, true);
      updateMenuUI();
      return;
    }
  }

  if (messages.length > 0) {
    showMessage(messages.join(' / '), false);
  }
  updateMenuUI();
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
    setTimeout(() => URL.revokeObjectURL(url), 2000);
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
  showMessage('テスト用サンプル譜面（音源なし）に戻しました。');
  updateMenuUI();
}

// Event bindings
window.addEventListener('resize', () => renderer.resize());

el.btnPickFiles.addEventListener('click', () => {
  audio.unlock();
  el.fileInput.value = '';
  el.fileInput.click();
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

el.inputSpeed.addEventListener('input', () => {
  appState.settings.noteSpeed = Number(el.inputSpeed.value) || 1.0;
  saveSettings();
  el.speedVal.textContent = appState.settings.noteSpeed.toFixed(1);
});

el.inputAutoplay.addEventListener('change', () => {
  appState.settings.autoPlay = Boolean(el.inputAutoplay.checked);
  saveSettings();
});

el.btnPlay.addEventListener('click', startGame);
el.btnExportPhi.addEventListener('click', exportPhiPack);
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
  if (appState.screen === 'playing') {
    pauseGame('フォーカスが外れたため一時停止しました');
  }
});

// Main loop
function tick() {
  const now = performance.now() / 1000;
  const dt = Math.min(0.05, Math.max(0.001, now - appState.lastFrameTime));
  appState.lastFrameTime = now;

  const totalOffsetSec = ((appState.meta.offsetMs || 0) + appState.settings.offsetMs) / 1000;
  const totalDuration = Math.max(appState.chart.durationSec, audio.getDuration() + 0.5);

  if (appState.screen === 'playing') {
    const chartTime = audio.getCurrentTime() - totalOffsetSec;
    const lineStates = appState.chart.judgeLines.map((line) => evaluateLine(line, chartTime));
    const pointers = input.getActivePointers();

    appState.judge.update(chartTime, lineStates, pointers, {
      autoPlay: appState.settings.autoPlay,
      dt,
    });
    input.endFrame();

    renderer.render({
      chart: appState.chart,
      lineStates,
      judgeState: appState.judge,
      chartTime,
      totalDuration,
      noteSpeed: appState.settings.noteSpeed,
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
      noteSpeed: appState.settings.noteSpeed,
      autoPlay: appState.settings.autoPlay,
      silentMode: !audio.hasAudio(),
      meta: appState.meta,
      isPlaying: false,
    });
  }

  requestAnimationFrame(tick);
}

updateMenuUI();
setScreen('menu');
requestAnimationFrame(tick);
