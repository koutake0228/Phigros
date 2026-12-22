# Phigros Web Prototype 仕様メモ (`SPEC.md`)

今後の修正・機能追加時に迷わないための仕様まとめです。

---

## 1. ファイル構成と役割（すべて小文字・相対パス・ビルド不要）

| ファイル | 役割 |
|---|---|
| `index.html` | Canvas 中心の単一ページと待機・一時停止・リザルト用オーバーレイ |
| `css/style.css` | ダーク基調UI・iOS Safari ズーム/スクロール誤爆防止 |
| `js/constants.js` | 判定幅・スコア配点・カラー・PCキー割り当て・デフォルト設定 |
| `js/phi-format.js` | `.phi` v1 パック生成/読込・拡張子に頼らない中身自動判別 |
| `js/audio.js` | Web Audio API 同期クロック & 音源未読込時の無音テストクロック |
| `js/chart.js` | 譜面正規化・`speedEvents` の `floorPosition` 積分・判定線イージング補間 |
| `js/input.js` | `PointerEvent` 複数指独立トラッキング・フリック検出・PCキーボード入力 |
| `js/judge.js` | Tap / Drag / Hold / Flick 判定・AutoPlay・スコア/ランク計算 |
| `js/renderer.js` | 高DPI Canvas 2D 描画（背景・ジャケット・判定線・ノーツ・ヒット演出・HUD） |
| `js/sample-chart.js` | テスト用サンプル譜面（音源なし・ギミック確認用） |
| `js/main.js` | 画面状態遷移・ファイル読込/D&D・`.phi` 書き出し・裏画面自動一時停止 |

---

## 2. `.phi` ファイル形式 (v1)

### バイナリ構造 (`PHI1`)
```text
[0..3]       Magic "PHI1" (ASCII 4 bytes)
[4..7]       Manifest Byte Length N (uint32 Little Endian)
[8..8+N-1]   Manifest JSON (UTF-8)
[8+N..end]   Payload (音源バイナリ + ジャケット画像バイナリ)
```

### Manifest JSON スキーマ
```json
{
  "formatVersion": 1,
  "meta": {
    "title": "曲名",
    "composer": "作曲者",
    "charter": "譜面作者",
    "difficulty": "IN Lv.12",
    "offsetMs": 0
  },
  "chart": { "bpm": 128, "offsetMs": 0, "judgeLines": [] },
  "assets": {
    "audio": { "mime": "audio/mpeg", "byteOffset": 0, "byteLength": 12345, "name": "song.mp3" },
    "jacket": { "mime": "image/png", "byteOffset": 12345, "byteLength": 6789, "name": "cover.png" }
  }
}
```
- 読み込み時は拡張子を見ず、先頭バイト（`PHI1` / `{` JSON / 音声ヘッダ / 画像ヘッダ）で自動判別します。
- 互換性ルール：`formatVersion: 1` 以上を受け入れ、未知のフィールドは無視します。

---

## 3. 譜面座標系と判定線イベント

- **判定線位置 `(x, y)`**: プレイフィールド基準の正規化座標（`0.0 ~ 1.0`）。`x=0.5` が中央、`y=0.78` が下部、`y=0.22` が上部。
- **角度 `rotateEvents`**: 度数法（deg）。時計回りが正。
- **透明度 `alphaEvents`**: `0.0 ~ 1.0`。
- **ノーツ位置 `positionX`**: 判定線中心を `0.0` とした正規化横位置（概ね `-0.45 ~ +0.45`）。
- **表裏 `above`**: `true` で判定線の上（通常方向）、`false` で下（裏方向）から接近。
- **対応イージング**: `linear`, `easeInQuad`, `easeOutQuad`, `easeInOutQuad`, `easeInCubic`, `easeOutCubic`, `easeInOutCubic`, `easeInOutSine`。

---

## 4. 判定幅・スコア・操作

- **判定幅（Phigros 準拠）**:
  - `Tap`: `Perfect ±80ms` / `Good ±160ms` / `Bad ±180ms`（180ms超は Miss）
  - `Hold`: 始点 `Perfect ±80ms` / `Good ±160ms`（Bad なし）、終端猶予 `200ms`、瞬間離し猶予 `60ms`
  - `Drag`: `±160ms` 以内の先行キャッチで判定時刻に自動 Perfect
  - `Flick`: `±160ms` 以内の先行キャッチで判定時刻に自動 Perfect（1 回の払いにつき必ず 1 ノーツのみ反応）
- **判定精度仕様**:
  - Tap / Hold 始点はポインター優先の最近傍マッチングで後続ノーツの誤吸い込みを防止。
  - ノーツ速度（`noteSpeed`）はプレイヤー設定ではなく譜面制作側（`chart.noteSpeed` / `meta.noteSpeed`）で `1〜100`（標準 `10`）の数値で固定設定。
  - ノーツサイズ（`noteSize`）はプレイヤー側設定で `0.50〜2.00` の範囲で変更可能（`localStorage` 保存）。
  - すべてのスライダー項目（ノーツ速度・拡大・ノーツサイズ・SE音量）は数値の直接入力に対応。
  - 画面遷移（`index.html` ⇔ `editor.html`）時は IndexedDB（`js/draft-store.js`）で譜面・音源・ジャケットを自動保持・復元。
  - 画面上部コンボ下に判定フィードバック（`PERFECT / GOOD / BAD / MISS`＋`EARLY / LATE`）を表示。
- **スコア**: 満点 `1,000,000` = `900,000 * 精度 + 100,000 * (MaxCombo / TotalNotes)`（Good の精度重み `0.65`）。
- **ランク**: `φ` (All Perfect), `V` (960k+), `S` (920k+), `A` (880k+), `B` (820k+), `C` (700k+), `F`。
- **操作**: スマホの複数指タッチ（タップ・ホールド・スライド）専用。譜面作成とテスト確認は PC でも利用可能。

---

## 5. スマホ横画面化・全画面・ヒット SE

- **縦持ち時の横画面自動回転**: `forceLandscape: true`（設定で ON/OFF 可）のとき、画面が縦長（`width < height`）なら Canvas を 90° 回転して横長プレイフィールドを描画し、タッチ座標も逆変換します。
- **全画面表示**: Android Chrome / Brave / PC では Fullscreen API + `screen.orientation.lock('landscape')` を試行し（全画面・回転切替直後の誤 `blur` 一時停止抑止および `fullscreenchange` リサイズ追従付き）、iPhone Safari 向けに `manifest.json`（`display: "fullscreen"`）と「ホーム画面に追加」時の全画面表示に対応しています。
- **クロスブラウザ対策**: `lostpointercapture` によるゴースト指残り防止、`<audio>` フォールバック時のユーザージェスチャー内プライミング再生（Android Chrome / Brave の自動再生ブロック回避）、各ブラウザの `IndexedDB` / `FileReader` フォールバックを備えています。
- **ヒット SE**: Web Audio API で事前生成した低遅延の `tap` / `drag` / `flick` バッファを判定成功時に再生します（ON/OFF・音量調整可）。

---

## 6. 譜面エディタ (`editor.html`)

- **方式**: 6 レーン固定（横スナップ `1 / 0.5 / 0.25` 対応）・複数判定線タブ対応の縦スクロール型（小節番号 `#1` 始まり、整数分割インデックスで3連・6連ズレなし）。
- **PC 操作**: `Q / W / E / R` キーでカーソル位置に Tap / Drag / Flick / Hold（R長押し伸縮）を直接配置、左クリックでノーツ選択・ドラッグ移動・個別速度/表裏等の編集、右クリックドラッグで範囲選択（`Ctrl+C/X/V` コピペ・一括速度・左右反転・削除）。
- **判定線モーション編集（右パネル）**: 判定線ごとのノーツ速度設定に加え、X / Y（中心 `(0, 0)`・`-100〜+100`）・角度・透明度を 1 つのフォームから一括でイージング指定（空欄の項目は前の値をそのまま維持、種類 11 種 × `In / Out / InOut` の計 31 種）。16:9 リアルタイムプレビュー確認、左パネル・右パネルともに開閉可能。
- **機能**: 拍スナップ（4分〜32分）、右端インタラクティブミニマップ、曲長に連動した `SONG END` ライン＆譜面長自動調整、制作側ノーツ速度設定（旧倍率データの自動移行対応）、メトロノーム・`0.5x / 0.75x / 1.0x` プレビュー再生、ワンクリック「実機画面で確認」、スマホ向け設定パネル開閉・幅広ミニマップ・タップ配置、Undo / Redo、下書き自動保存、`.phi` / `.json` 入出力。
