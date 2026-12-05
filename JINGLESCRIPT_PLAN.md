# MulmoGameScript × JingleScript 統合プラン

`jinglescript@1.6.0`（`jinglescript/browser`）を MulmoGameScript に組み込み、既存ゲームの互換性と決定論・ヘッドレス性を完全に保ったまま、高品質な効果音・環境音・和音 BGM・動的サウンド演出を実現するための実装計画です。

---

## 1. 背景とゴール

- 現在の音声再生（`src/player.ts` の `playTone` / `playSound`）は、単音オシレーターまたはローパスノイズを直列に鳴らす簡易シンセ（`tone` / `notes`）にとどまっている。
- 姉妹パッケージ `jinglescript@1.6.0` には、ブラウザ完結の `jinglescript/browser` エントリポイント（Node 依存なし）と、全45種の楽器・効果音が揃っている。特に `1.6.0` でゲーム・サウンドノベル向けの9種（`explosion`, `jump`, `powerup`, `alarm`, `ocean`, `wind`, `rain`, `foghorn`, `thunder`）が合成音源として追加された。
- **ゴール**:
  1. `game.json` の `sounds` で既存の `tone` / `notes` に加えて **JingleScript スコア**（および短い効果音向けの簡潔な記法）を使えるようにする。
  2. `sound` アクションから再生時の `pitch` / `gain` を式で動的に渡せるようにする（連鎖時の音階上昇、足音・射撃音の微小揺らぎ等）。
  3. 既存36ゲームのテスト・決定論スナップショットを壊さず、代表的な2〜3ゲームで JingleScript 音源の実証を行う。

---

## 2. 厳守すべき設計原則

1. **完全後方互換**:
   - 既存の `sounds.<name>: { tone }` / `{ notes }` および `{ "sound": "name" }` は一切壊さない。
   - `tests/determinism.test.ts` の既存スナップショットを変更しない。
2. **シミュレーションの純粋性・ヘッドレス性の維持**:
   - `src/engine.ts` / `dispatch()` は `AudioContext` や PCM レンダリングに一切触れない。`dispatch` が返すのは「どの音をどのパラメータで鳴らすか」のデータのみ。
   - `jinglescript/browser` の `render()` はブラウザ側（`src/player.ts` / `src/audio.ts`）のみが呼ぶ。ヘッドレステストは引き続き高速に動く。
3. **ロード時の静的検証（LLM ファースト）**:
   - `loadGame()` で `jinglescript/browser` の `checkScore()` / `parseScore()` を実行し、不正な楽器名・範囲外ピッチ・不正な構造を **JSON パス付き（`sounds.<name>.jingle...`）の `MulmoGameScriptError`** として報告する。
   - 存在しない音色・不正なパラメータを実行時まで見逃さない。
4. **安全性・DoS 耐性**:
   - 1スコアあたりの最大長（例：32秒）、トラック数上限（例：8トラック）、1ゲーム内の JingleScript サウンド数上限（例：32個）を検証し、悪意ある／暴走した AI 生成ゲームがブラウザの CPU/メモリを食い尽くすのを防ぐ。
5. **オフライン合成優先**:
   - `jinglescript@1.6.0` の合成楽器・合成効果音（`marimba`, `organ`, `musicbox`, `pistol`, `laser`, `whoosh`, `riser`, `impact`, `pop`, `knock`, `clock`, `footsteps`, `heels`, `tapdance`, `clap`, `explosion`, `jump`, `powerup`, `alarm`, `ocean`, `wind`, `rain`, `foghorn`, `thunder` 等）は外部ファイル取得なしで即座にレンダリング可能。
   - 録音サンプル系（`sampled` が付く楽器・SE：`glass`, `coin`, `door`, `cards`, `grandpiano` 等）を使う場合は `jinglescript/browser` の `loadSamples()` で遅延ロードする（オフライン・読込失敗時は例外でゲームを止めず、コンソール警告にとどめる）。

---

## 3. 言語・スキーマ設計

### 3.1 `sounds` スキーマの拡張（`src/schema.ts`）

現在の `soundSchema`（`src/schema.ts:372`）を拡張し、以下を受け入れる：

```ts
// 既存
{ tone: { freq, ms, wave?, slideTo?, gain? } }
{ notes: Note[] }

// 追加1: JingleScript スコアを直接記述
{
  jingle: z.record(z.string(), json), // loadGame() で jinglescript/browser の checkScore() を実行
  gain?: number, // 0.05..2.0（ゲーム全体との音量調整用、デフォルト 1）
}

// 追加2（任意・AI の書きやすさ向けショートハンド）:
// 1音の効果音を JingleScript スコア丸ごと書かずに指定できる糖衣構文
{
  sfx: z.string(),        // jinglescript の INSTRUMENT_NAMES のいずれか
  variant?: z.string(),   // バリエーション名（例: "large", "distant", "howl"）
  pitch?: string,         // 任意の音高（例: "D2", "C5"）
  len?: number,           // 長さ（秒、0.05..30）
  reverb?: "none" | "room" | "hall",
  gain?: number,          // 0.05..2.0
}
```

- `sfx` ショートハンドは内部で最小の `jinglescript/1` スコアへ展開して `checkScore()`・`render()` に通すことで、エンジン側の実装を二重化しない（AI が1行で効果音を書けるためワンショット生成率が大きく上がる）。
- `jingle` を使う場合は、`length` の上限（例：32秒以下）と `tracks.length` 上限（例：8以下）を `loadGame()` でチェックする。

### 3.2 `sound` アクションの動的パラメータ拡張（`src/core.ts`, `src/registry.ts`, `src/engine.ts`）

現在の `sound` アクション（`src/core.ts:529`）：

```json
{ "sound": "pop" }
{ "sound": { "name": "phase == 'win' ? 'fanfare' : 'step'" } }
```

これを拡張し、任意で `pitch` と `gain`（どちらも `expr`）を渡せるようにする：

```json
{ "sound": { "name": "'pop'", "pitch": "1 + chain * 0.1", "gain": "0.8" } }
```

- `pitch`: 再生速度／音程倍率（数値、`0.25` 〜 `4.0` にクランプ、デフォルト `1`）。
- `gain`: 音量倍率（数値、`0` 〜 `2.0` にクランプ、デフォルト `1`）。
- **後方互換性**:
  - `DispatchResult.sounds: string[]` および `Frame.sounds: string[]` は既存テスト・利用者の互換性を保つため維持する（または `SoundPlay = { name: string; pitch?: number; gain?: number }` を別途 `soundPlays` 等で持つか、既存の `sounds` 型変更の影響範囲を確認して決定する）。
  - `src/check.ts` は `actionSchema` から `expr` フィールドを自動走査するため、`pitch` / `gain` を `expr` として登録すれば名前チェックは自動で効く。

---

## 4. ブラウザ音声エンジンの実装（`src/audio.ts` & `src/player.ts`）

`src/player.ts` の音声再生部分（`playTone` / `playSound` / `music` ループ）を `src/audio.ts` へ分離し、以下を実装する：

1. **レンダリングと `AudioBuffer` キャッシュ**:
   - `jingle` / `sfx` 定義のサウンドは `jinglescript/browser` の `parseScore()` → `render(score, { sampleRate: audio.sampleRate, samples })` でステレオ `Float32Array[]` を生成し、Web Audio API の `AudioBuffer` に詰めて `Map<string, Promise<AudioBuffer>>` でキャッシュする。
   - 同じサウンドが何度鳴ってもレンダリングは初回のみ。
   - ゲーム起動時（または最初のユーザー操作で `AudioContext` が unlock されたタイミング）に、使用頻度の高い短い効果音をバックグラウンドでプリレンダリングしておくと、初回再生の遅延も消える。
2. **再生制御（SE と BGM）**:
   - **SE 再生**: `AudioBufferSourceNode` を生成し、`playbackRate.value = pitch`、`GainNode.gain.value = baseGain * gain` を適用して `start(audio.currentTime + delay)` で再生。
   - **BGM (`music`) 再生**: `AudioBufferSourceNode` を使い、音が切り替わったときだけ前曲をフェードアウト／停止し、新曲をループ再生（`loop = true` または `ended` で再スケジュール）。
   - **既存の `tone` / `notes` 再生**: そのまま維持し、`pitch`（`freq` / `slideTo` への乗算）と `gain` を適用できるようにする。
3. **サンプルロードの安全な扱い**:
   - スコア内で `sampled` な楽器（`grandpiano`, `glass`, `coin`, `door` 等）が使われている場合のみ `jinglescript/browser` の `loadSamples()` を呼ぶ。
   - ネットワーク不通やサンプル未取得で失敗してもゲーム自体は止めず、安全にフォールバック／無視する。
4. **バンドルサイズ確認**:
   - `jinglescript/browser` を `vite build playground` した際のバンドルサイズ増加を確認し、必要なら動的 `import("jinglescript/browser")` で `jingle`/`sfx` を使うゲームが選ばれたときだけ読み込むようにする（初期ロードへの影響ゼロ）。

---

## 5. ドキュメント・スキーマ・テスト

1. **`scripts/make-docs.ts` & `yarn docs`**:
   - `docs/game.schema.json` と `docs/AUTHORING.md` に `sounds` の `jingle` / `sfx` 形式および `sound` アクションの `pitch` / `gain` を反映する。
   - `jinglescript/browser` の `listInstruments()` から主要音色・効果音カテゴリ（楽器、ゲーム SE、環境音）を `AUTHORING.md` に自動出力し、AI が迷わず使えるようにする。
2. **ユニットテスト（`tests/`）**:
   - `loadGame()` で有効な `jingle` / `sfx` スコアが通り、未知の楽器名・不正なバリアント・範囲外ピッチ・上限超過（長すぎるスコア等）が分かりやすいパス付きエラーになること。
   - `sound` アクションの `pitch` / `gain` が式として評価・静的チェックされ、範囲外値がクランプされること。
   - 既存36ゲームの決定論スナップショット（`tests/determinism.test.ts`）が1つも変わらないこと。
   - 必要に応じて `src/audio.ts` のスコア展開ロジック（`sfx` → `jinglescript/1` 変換）の単体テストを追加。

---

## 6. 実ゲームでの実証（2〜3本）

エンジン実装後、特徴の異なるゲームに JingleScript 音源を導入して実運用を確認する：

1. **霧笛の夜 (`games/foghorn-night/game.json`)** — サウンドノベル・環境音の実証
   - 汽笛に `foghorn`（`deep` / `distant`）、海のシーンに `ocean`（`gentle` / `surf`）、嵐に `wind`（`howl` / `gale`）と `rain` / `thunder` を適用。
2. **Rustvault (`games/rustvault/game.json`)** — 3D FPS アクション SE の実証
   - 射撃に `pistol` / `laser`、樽の爆発に `explosion`（`large`）、警告に `alarm`、扉や足音に `knock` / `footsteps` を適用。
3. **連鎖系またはジャンプ系 1本**（例：`games/juniper-hop/game.json` や `games/orchard-tumble/game.json`）
   - `jump` / `powerup` の導入と、`sound` アクションの動的 `pitch` によるコンボ音階上昇を実証。

（※既存ゲームの `game.json` の `sounds` 定義のみの変更であれば `dispatch` の状態は変わらないため、決定論スナップショットへの影響は原則ゼロ。`sound` アクションに `pitch` を足したゲームも `state` は不変なので指紋は変わらない。）

---

## 7. 実装手順チェックリスト

1. [ ] `yarn add jinglescript@^1.6.0` で依存関係を追加（npm 公開済みの `1.6.0` を使用）。
2. [ ] `src/schema.ts` に `jingle` / `sfx` サウンドスキーマを追加し、`src/engine.ts` の `loadGame()` で `jinglescript/browser` の `checkScore()` によるロード時検証と上限チェックを実装。
3. [ ] `src/core.ts` / `src/registry.ts` / `src/engine.ts` で `sound` アクションの `pitch` / `gain` をサポート。
4. [ ] `src/audio.ts` を切り出し、`jinglescript/browser` による `AudioBuffer` レンダリング・キャッシュ・動的 import（または直接 import）・`pitch`/`gain`/ループ再生を実装し、`src/player.ts` から利用。
5. [ ] `scripts/make-docs.ts` を更新して `yarn docs` を実行し、`docs/AUTHORING.md`・`docs/game.schema.json` を最新化。
6. [ ] ユニットテストを追加（スキーマ・静的検証・`sfx` 展開・`pitch`/`gain`・エラーメッセージ）。
7. [ ] 実ゲーム 2〜3 本（`foghorn-night`, `rustvault` 等）を JingleScript 音源でアップグレードし、ブラウザで実際に試聴・動作確認。
8. [ ] `yarn check`（`format:check`, `lint`, `typecheck`, `test`, `e2e`）と `yarn build:playground` がすべて通ることを確認。
