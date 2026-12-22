import { DEFAULT_NOTE_SPEED, PHI_MAGIC, PHI_FORMAT_VERSION } from './constants.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function toUint8Array(data) {
  if (!data) return null;
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  throw new Error('不正なバイナリデータ型です。');
}

function base64ToBytes(b64) {
  if (typeof b64 !== 'string') return null;
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

export function packPhi({
  meta = {},
  chart,
  audioBytes = null,
  audioMime = 'audio/mpeg',
  audioName = 'audio.mp3',
  jacketBytes = null,
  jacketMime = 'image/png',
  jacketName = 'jacket.png',
}) {
  if (!chart || !Array.isArray(chart.judgeLines)) {
    throw new Error('パック対象の譜面データが無効です。');
  }

  const audio = toUint8Array(audioBytes);
  const jacket = toUint8Array(jacketBytes);

  let offset = 0;
  const assets = { audio: null, jacket: null };

  if (audio && audio.byteLength > 0) {
    assets.audio = {
      mime: audioMime || 'application/octet-stream',
      byteOffset: offset,
      byteLength: audio.byteLength,
      name: audioName || 'audio',
    };
    offset += audio.byteLength;
  }

  if (jacket && jacket.byteLength > 0) {
    assets.jacket = {
      mime: jacketMime || 'application/octet-stream',
      byteOffset: offset,
      byteLength: jacket.byteLength,
      name: jacketName || 'jacket',
    };
    offset += jacket.byteLength;
  }

  const manifestObj = {
    formatVersion: PHI_FORMAT_VERSION,
    meta: {
      title: meta.title || 'Untitled',
      composer: meta.composer || 'Unknown',
      charter: meta.charter || 'Unknown',
      difficulty: meta.difficulty || 'IN Lv.12',
      offsetMs: Number(meta.offsetMs) || 0,
      noteSpeed: Number(meta.noteSpeed ?? chart.noteSpeed ?? DEFAULT_NOTE_SPEED) || DEFAULT_NOTE_SPEED,
      speedScale: 10,
    },
    chart,
    assets,
  };

  const manifestBytes = encoder.encode(JSON.stringify(manifestObj));
  const totalLength = 8 + manifestBytes.byteLength + offset;
  const bytes = new Uint8Array(totalLength);

  // Magic "PHI1"
  for (let i = 0; i < 4; i++) {
    bytes[i] = PHI_MAGIC.charCodeAt(i);
  }
  // Manifest length (uint32 LE)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(4, manifestBytes.byteLength, true);

  // Manifest + Payloads
  bytes.set(manifestBytes, 8);
  const payloadStart = 8 + manifestBytes.byteLength;
  if (audio && assets.audio) {
    bytes.set(audio, payloadStart + assets.audio.byteOffset);
  }
  if (jacket && assets.jacket) {
    bytes.set(jacket, payloadStart + assets.jacket.byteOffset);
  }

  const blob = typeof Blob === 'function'
    ? new Blob([bytes], { type: 'application/octet-stream' })
    : null;

  return { blob, bytes };
}

export function unpackPhi(arrayBuffer) {
  const bytes = toUint8Array(arrayBuffer);
  if (bytes.byteLength < 8) {
    throw new Error('.phi ファイルが短すぎます。');
  }

  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== PHI_MAGIC) {
    throw new Error('PHI1 ヘッダが見つかりません。');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const manifestLen = view.getUint32(4, true);
  if (manifestLen === 0 || 8 + manifestLen > bytes.byteLength) {
    throw new Error('.phi マニフェスト長が不正です。');
  }

  let manifest;
  try {
    const manifestSlice = bytes.subarray(8, 8 + manifestLen);
    manifest = JSON.parse(decoder.decode(manifestSlice));
  } catch {
    throw new Error('.phi マニフェスト JSON の解析に失敗しました。');
  }

  const version = Number(manifest.formatVersion);
  if (!Number.isFinite(version) || version < 1) {
    throw new Error(`未対応の .phi フォーマットバージョンです: ${manifest.formatVersion}`);
  }

  if (!manifest.chart || !Array.isArray(manifest.chart.judgeLines)) {
    throw new Error('.phi 内に有効な譜面データがありません。');
  }

  const payloadStart = 8 + manifestLen;
  const extractAsset = (entry) => {
    if (!entry || !entry.byteLength) return null;
    const start = payloadStart + Number(entry.byteOffset || 0);
    const end = start + Number(entry.byteLength);
    if (start < payloadStart || end > bytes.byteLength) {
      throw new Error('.phi 内のアセット範囲が不正です。');
    }
    return {
      bytes: bytes.slice(start, end),
      mime: entry.mime || 'application/octet-stream',
      name: entry.name || '',
    };
  };

  const assets = manifest.assets || {};
  return {
    kind: 'phi',
    formatVersion: version,
    meta: manifest.meta || {},
    chart: manifest.chart,
    audio: extractAsset(assets.audio),
    jacket: extractAsset(assets.jacket),
  };
}

function sniffAudioMime(bytes) {
  if (bytes.byteLength < 4) return null;
  // ID3v2 (MP3)
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return 'audio/mpeg';
  // MPEG frame sync (MP3)
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  // MP4 / M4A (ftyp at offset 4)
  if (
    bytes.byteLength >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'audio/mp4';
  }
  // WAV (RIFF....WAVE)
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45
  ) {
    return 'audio/wav';
  }
  // OGG
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return 'audio/ogg';
  // FLAC
  if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) return 'audio/flac';
  return null;
}

function sniffImageMime(bytes) {
  if (bytes.byteLength < 4) return null;
  // PNG
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  // GIF
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif';
  // WEBP (RIFF....WEBP)
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function detectAndParseBuffer(arrayBuffer, fileName = '', fileType = '') {
  const bytes = toUint8Array(arrayBuffer);
  if (bytes.byteLength === 0) {
    throw new Error('空のファイルは読み込めません。');
  }

  // 1. Binary PHI1
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x48 &&
    bytes[2] === 0x49 &&
    bytes[3] === 0x31
  ) {
    return unpackPhi(bytes);
  }

  // 2. JSON (.phi JSON, standalone chart JSON, or external Phigros judgeLineList JSON)
  let firstNonWs = 0;
  // Skip UTF-8 BOM if present
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    firstNonWs = 3;
  }
  while (firstNonWs < bytes.byteLength && bytes[firstNonWs] <= 0x20) {
    firstNonWs++;
  }
  if (firstNonWs < bytes.byteLength && bytes[firstNonWs] === 0x7b) {
    let parsed;
    try {
      const jsonSlice = firstNonWs === 3 || bytes[0] === 0xef ? bytes.subarray(3) : bytes;
      parsed = JSON.parse(decoder.decode(jsonSlice));
    } catch {
      parsed = null;
    }
    if (parsed && typeof parsed === 'object') {
      if (parsed.chart && Array.isArray(parsed.chart.judgeLines)) {
        const audio = parsed.audioBase64
          ? { bytes: base64ToBytes(parsed.audioBase64), mime: parsed.audioMime || 'audio/mpeg', name: 'audio' }
          : null;
        const jacket = parsed.jacketBase64
          ? { bytes: base64ToBytes(parsed.jacketBase64), mime: parsed.jacketMime || 'image/png', name: 'jacket' }
          : null;
        return {
          kind: 'phi',
          formatVersion: Number(parsed.formatVersion) || 1,
          meta: parsed.meta || {},
          chart: parsed.chart,
          audio,
          jacket,
        };
      }
      if (Array.isArray(parsed.judgeLines)) {
        return {
          kind: 'chart',
          meta: parsed.meta || {},
          chart: parsed,
          name: fileName,
        };
      }
      if (Array.isArray(parsed.judgeLineList)) {
        return {
          kind: 'chart',
          meta: parsed.meta || {},
          chart: convertOfficialPhigrosChart(parsed),
          name: fileName,
        };
      }
    }
  }

  // 3. Image by magic bytes (checked before audio to avoid RIFF confusion)
  const magicImageMime = sniffImageMime(bytes);
  if (magicImageMime) {
    return {
      kind: 'jacket',
      bytes: bytes.slice(),
      mime: magicImageMime,
      name: fileName || 'jacket',
    };
  }

  // 4. Audio by magic bytes
  const magicAudioMime = sniffAudioMime(bytes);
  if (magicAudioMime) {
    return {
      kind: 'audio',
      bytes: bytes.slice(),
      mime: magicAudioMime,
      name: fileName || 'audio',
    };
  }

  // 5. MIME fallback
  if (fileType.startsWith('image/')) {
    return {
      kind: 'jacket',
      bytes: bytes.slice(),
      mime: fileType,
      name: fileName || 'jacket',
    };
  }
  if (fileType.startsWith('audio/')) {
    return {
      kind: 'audio',
      bytes: bytes.slice(),
      mime: fileType,
      name: fileName || 'audio',
    };
  }

  // 6. Extension fallback
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const extImageMap = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif',
  };
  if (extImageMap[ext]) {
    return {
      kind: 'jacket',
      bytes: bytes.slice(),
      mime: extImageMap[ext],
      name: fileName || 'jacket',
    };
  }

  const extAudioMap = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    opus: 'audio/opus',
    flac: 'audio/flac',
    mp4: 'audio/mp4',
    webm: 'audio/webm',
  };
  if (extAudioMap[ext]) {
    return {
      kind: 'audio',
      bytes: bytes.slice(),
      mime: extAudioMap[ext],
      name: fileName || 'audio',
    };
  }

  throw new Error(
    `未対応のファイル形式です (${fileName || '不明'})。対応: .phi / .json / 音源(.mp3, .m4a, .wav) / 画像(.png, .jpg, .webp)`
  );
}

function convertOfficialPhigrosChart(raw) {
  const typeMap = { 1: 'tap', 2: 'drag', 3: 'hold', 4: 'flick' };
  const firstBpm = Number(raw.judgeLineList?.[0]?.bpm) || 120;
  const judgeLines = (raw.judgeLineList || []).map((line) => {
    const bpm = Number(line.bpm) || firstBpm;
    const unitSec = 1.875 / bpm; // Phigros official chart time unit = 1/32 beat

    const convertNotes = (arr, above) =>
      (arr || []).map((n) => {
        const type = typeMap[Number(n.type)] || 'tap';
        const out = {
          type,
          time: Number(n.time || 0) * unitSec,
          positionX: Math.max(-0.45, Math.min(0.45, Number(n.positionX || 0) * 0.05625)),
          above,
          speed: Number(n.speed ?? 1.0),
        };
        if (type === 'hold') {
          out.holdDuration = Math.max(0.05, Number(n.holdTime || 0) * unitSec);
        }
        return out;
      });

    const moveEvents = (line.judgeLineMoveEvents || []).map((ev) => ({
      startTime: Number(ev.startTime || 0) * unitSec,
      endTime: Number(ev.endTime || 0) * unitSec,
      startX: Number(ev.start ?? 0.5),
      endX: Number(ev.end ?? 0.5),
      startY: 1 - Number(ev.start2 ?? 0.22),
      endY: 1 - Number(ev.end2 ?? 0.22),
      easing: 'linear',
    }));

    const rotateEvents = (line.judgeLineRotateEvents || []).map((ev) => ({
      startTime: Number(ev.startTime || 0) * unitSec,
      endTime: Number(ev.endTime || 0) * unitSec,
      start: -Number(ev.start || 0),
      end: -Number(ev.end || 0),
      easing: 'linear',
    }));

    const alphaEvents = (line.judgeLineDisappearEvents || []).map((ev) => ({
      startTime: Number(ev.startTime || 0) * unitSec,
      endTime: Number(ev.endTime || 0) * unitSec,
      start: Number(ev.start ?? 1),
      end: Number(ev.end ?? 1),
      easing: 'linear',
    }));

    const speedEvents = (line.speedEvents || []).map((ev) => ({
      startTime: Number(ev.startTime || 0) * unitSec,
      endTime: Number(ev.endTime || 0) * unitSec,
      value: Number(ev.value ?? 1.0),
    }));

    return {
      moveEvents: moveEvents.length > 0 ? moveEvents : [{ startTime: 0, endTime: 1, startX: 0.5, endX: 0.5, startY: 0.78, endY: 0.78 }],
      rotateEvents,
      alphaEvents,
      speedEvents,
      notes: [...convertNotes(line.notesAbove, true), ...convertNotes(line.notesBelow, false)],
    };
  });

  return {
    bpm: firstBpm,
    offsetMs: Math.round((Number(raw.offset) || 0) * 1000),
    noteSpeed: DEFAULT_NOTE_SPEED,
    judgeLines,
  };
}

export async function detectAndParseFile(file) {
  let buffer;
  if (typeof file.arrayBuffer === 'function') {
    buffer = await file.arrayBuffer();
  } else {
    buffer = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました。'));
      reader.readAsArrayBuffer(file);
    });
  }
  return detectAndParseBuffer(buffer, file.name || '', file.type || '');
}
