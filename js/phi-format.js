import { PHI_MAGIC, PHI_FORMAT_VERSION } from './constants.js';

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

  // 2. JSON (.phi JSON or standalone chart JSON)
  let firstNonWs = 0;
  while (firstNonWs < bytes.byteLength && bytes[firstNonWs] <= 0x20) {
    firstNonWs++;
  }
  if (firstNonWs < bytes.byteLength && bytes[firstNonWs] === 0x7b) {
    let parsed;
    try {
      parsed = JSON.parse(decoder.decode(bytes));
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
    }
  }

  // 3. Audio by magic bytes or MIME fallback
  const audioMime = sniffAudioMime(bytes) || (fileType.startsWith('audio/') ? fileType : null);
  if (audioMime) {
    return {
      kind: 'audio',
      bytes: bytes.slice(),
      mime: audioMime,
      name: fileName || 'audio',
    };
  }

  // 4. Image by magic bytes or MIME fallback
  const imageMime = sniffImageMime(bytes) || (fileType.startsWith('image/') ? fileType : null);
  if (imageMime) {
    return {
      kind: 'jacket',
      bytes: bytes.slice(),
      mime: imageMime,
      name: fileName || 'jacket',
    };
  }

  throw new Error(`未対応のファイル形式です (${fileName || '不明'})。.phi / JSON譜面 / 音声(MP3・M4A等) / 画像を指定してください。`);
}

export async function detectAndParseFile(file) {
  const buffer = await file.arrayBuffer();
  return detectAndParseBuffer(buffer, file.name || '', file.type || '');
}
