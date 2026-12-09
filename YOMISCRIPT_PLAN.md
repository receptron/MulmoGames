# MulmoGameScript × YomiScript 統合プラン

`@yomiscript/core` と `@yomiscript/kokoro`（12種の日英キャラクターボイスプリセット対応）を MulmoGameScript に組み込み、**外部の音声ファイルを一切持たない純粋な JSON データだけでフルボイスのサウンドノベル・RPG・アドベンチャーゲームを実現する**ための実装計画です。

---

## 1. 背景とゴール

- MulmoGameScript は「ゲームは純粋なデータ（コード・外部ファイルなし）」という原則のもと、`draw`（スクリプト描画の立ち絵・背景）と JingleScript（合成 BGM・効果音）によって、共有ページ（`/p/<id>`）や ChatGPT / Claude の MCP Apps（`/view`）内で安全に動かせる仕組みを整えている。
- 姉妹プロジェクト **YomiScript**（`receptron/yomiscript`）は、LLM が文脈を踏まえて書いた発音記号（IPA + 韻律）をブラウザ完結の ONNX（`onnxruntime-web` + Kokoro-82M）で音声合成できる。
  - `@yomiscript/core`: 軽量な純 TypeScript パーサー（ONNX・Node 依存なし）。
  - `@yomiscript/kokoro`: 12種の日英両対応キャラクタープリセット（`CHARACTER_VOICES`）と発話ごとの話者切替（`speak(ys, { voice })`）、さらに単語ごとの発話タイミング（`times: SpanTime[]`）を返す。
- **ゴール**:
  1. `game.json` でキャラクターごとの声（`voices`）と、`say` / `ask` 時の YomiScript（`yomi`）・話者（`voice`）を宣言できるようにする。
  2. `loadGame()` で `@yomiscript/core` による静的検証（構文・プリセット名・パストラバーサル防止・長さ上限）を行い、LLM の誤記を即座にフィードバックする。
  3. ブラウザ再生は **完全遅延ロード＋Web Worker 実行＋グレースフルフォールバック** にし、既存ゲームやヘッドレステスト・60fps 描画・決定論スナップショットに一切影響を与えない。
  4. `KokoroKatarite` が返す `times` を活かし、会話ボックスでの**リアルタイム字幕ハイライト**（および任意の口パク連動）まで拡張できる構造にする。

---

## 2. 厳守すべき設計原則

1. **完全後方互換 & 決定論の維持**:
   - `voices` / `yomi` / `voice` はすべて省略可能。既存ゲームの JSON・`tests/determinism.test.ts` の指紋・ソルバー挙動は一切変えない。
   - 音声合成はプレゼンテーション層（`src/player.ts` / `src/speech.ts`）のみが担い、`src/engine.ts`・`src/core.ts` は `AudioContext` や ONNX に一切触れない。
2. **軽量な静的検証と重い推論の完全分離**:
   - `loadGame()`（Node / テスト / ソルバー / `yarn eval` すべてから呼ばれる）が import するのは **`@yomiscript/core` のみ**（数 KB・同期・ネットワーク不要）。
   - `@yomiscript/kokoro`・`onnxruntime-web`・`@yomiscript/ja-accent` は、**実際に `yomi` を含むゲームをブラウザで開いたときだけ動的 `import()`** する。
3. **60fps を止めない非同期実行**:
   - Kokoro-82M の ONNX 推論はメインスレッドをブロックするため、専用の **Web Worker** で実行する。
   - 音声が未準備・モデル読込中・オフライン・CSP 制限時でも、テキスト表示とゲーム進行は一切止めない（音声が準備できたセリフから自然に鳴る）。
4. **安全性・DoS 耐性**:
   - 話者名に任意パス（`../` 等）を渡せないよう、プリセット ID または厳格な Kokoro ボイス／ブレンド正規表現のみ許可する。
   - 1セリフあたりの YomiScript 文字数上限・1ゲームあたりの `voices` 定義数上限を設ける。
   - 外部モデル取得先を固定（ホワイトリスト）し、ユーザーゲーム側からの任意 URL 指定は禁止する。

---

## 3. 言語・スキーマ設計

### 3.1 `voices` 定義の追加（`src/schema.ts`）

`game.json` のトップレベル（`sounds` と同列）に省略可能な `voices` を追加する：

```ts
// src/schema.ts
const voiceDefSchema = z.union([
  // 1) 組み込みプリセット ID のショートハンド（例: "detective"）
  z.enum(CHARACTER_VOICE_IDS),
  // 2) 詳細オブジェクト形式
  z
    .object({
      preset: z.enum(CHARACTER_VOICE_IDS).optional(), // 12種の日英プリセット
      kokoro: z.string().optional(), // 生の Kokoro ボイス／ブレンド（例: "jm_kumo+am_onyx@0.32"）
      gain: z.number().min(0.1).max(2.0).optional(), // 音量補正（デフォルト 1.0）
    })
    .strict()
    .refine((v) => Boolean(v.preset) !== Boolean(v.kokoro), {
      message: "specify either 'preset' or 'kokoro'",
    }),
]);
```

```json
{
  "voices": {
    "ナレーター": "narrator",
    "探偵": "detective",
    "助手": { "preset": "heroine", "gain": 0.95 },
    "黒幕": { "kokoro": "jm_kumo+am_fenrir@0.38" }
  }
}
```

- **組み込み 12 プリセット**（`@yomiscript/kokoro` の `CHARACTER_VOICE_IDS`）：
  `narrator`, `storyteller`, `heroine`, `gentle`, `cool_woman`, `boy`, `hero`, `youth`, `detective`, `elder`, `villain`, `mascot`
  - 発話内の言語タグ（`ja` / `en-US` / `en-GB`）に応じて、同じプリセット ID が日本語・英語それぞれの最適ボイスへ自動解決される。

### 3.2 `say` / `ask` アクションの拡張（`src/core.ts`, `src/types.ts`）

現在の `say`（`src/core.ts:572`）および `ask`（`src/core.ts:596`）に、省略可能な `yomi` と `voice` を追加する：

```json
{
  "say": {
    "who": "探偵",
    "text": "犯人はこの部屋にいる。",
    "yomi": "ja /haɴɲiɴ<t:犯人> wa<t:は> kono<t:この> heja<t:部屋> ɲi<t:に> iɾɯ<t:いる。> ↘/",
    "voice": "探偵",
    "portrait": { "sheet": "faces", "frame": 1 }
  }
}
```

- `yomi`: `template`（式埋め込み可、省略可）。未指定のセリフは従来通りテキストのみ表示。
- `voice`: `template`（省略可）。
  - 解決優先順: `params.voice` → `params.who`（`game.voices` に同名キーがあれば自動適用！）→ `"narrator"`。
  - `who` と `game.voices` のキーを一致させておけば、毎回の `say` に `voice` を書かずに済むため、LLM の記述量が大幅に減る。
- `Message` 型（`src/types.ts`）に `yomi?: string` と `voice?: string` を追加し、`ctx.state.messages.push(...)` でそのまま運ぶ（`yomi` / `voice` が未指定のときはキー自体を付けないことで既存スナップショットと完全一致させる）。

### 3.3 `loadGame()` での静的検証（`src/engine.ts`）

- `voices` 定義数上限: 最大 `16` 件。
- `kokoro` 生指定のバリデーション: `/^[a-z]{2}_[a-z]+$/` または `/^[a-z]{2}_[a-z]+\+[a-z]{2}_[a-z]+@0\.\d+$/` に一致しない文字列を拒否（パストラバーサルや不正な URL 参照を完全遮断）。
- 静的な `say` / `ask` の `yomi`（`{...}` テンプレート変数を含まないリテラル）に対して `@yomiscript/core` の `parse(yomi)` を実行し、IPA・構文エラーを JSON パス付き（例: `rules[3].do[0].say.yomi`）の `MulmoGameScriptError` として報告する。
- `yomi` の長さ上限: 1セリフあたり `1500` 文字以内。
- `say` / `ask` の `voice` がリテラルで、`game.voices` のキーでも `CHARACTER_VOICE_IDS` でもない場合はエラーにする。

---

## 4. ブラウザ音声合成アーキテクチャ（`src/speech.ts` & Worker）

### 4.1 なぜ Web Worker + 遅延ロードが必須か

- Kokoro-82M（fp16 `W16`）は初回ロード時に ONNX モデル（`enc_w16.onnx`, `f0n_w16.onnx`, `dec_w16.onnx`）と使用ボイスの `.bin` をダウンロードし、ブラウザの Cache API にキャッシュする。
- 推論は 1 セリフあたり数百 ms〜1 秒前後かかるため、メインスレッドで走らせるとゲーム描画・キー入力が止まる。

### 4.2 構成

```
src/player.ts (メインスレッド)
  ├─ 会話表示時に message.yomi があれば speech.speak(yomi, voice) を要求
  ├─ 既存の AudioContext で再生（BGM/SE の音量を軽く下げるダッキングも任意対応）
  ├─ 次のセリフへ進んだら現在の再生を即座にキャンセル（abort / stop）
  └─ ツールバーに「音声 ON/OFF」トグル＋モデル読込中インジケーターを表示
        │ postMessage
        ▼
src/speech-worker.ts (Web Worker)
  ├─ 初回要求時に動的 import("@yomiscript/kokoro") + import("onnxruntime-web")
  ├─ (任意) 日本語アクセント付与に @yomiscript/ja-accent を使用
  ├─ Cache API (caches.open("mulmogames-kokoro-v1")) でモデル＆ボイスを永続キャッシュ
  ├─ (voice, yomi) -> { samples: Float32Array, sampleRate, texts, times } を LRU キャッシュ（例: 64 件）
  └─ 結果を Transferable (samples.buffer) でメインスレッドへ返却
```

### 4.3 再生制御と UX の細部

1. **ユーザー操作起点での初期化**:
   - ページ読込直後に勝手に数十 MB のモデルをダウンロードしない。
   - `yomi` を持つゲームではヘッダー／会話枠に音声トグル（例: `Voice: ON / OFF`）を出し、最初のユーザー操作（または明示的な ON クリック）で Worker 初期化を開始する。
2. **割り込み（スキップ）耐性**:
   - プレイヤーが Enter / クリックでセリフを読み飛ばしたら、再生中の `AudioBufferSourceNode` を即座に `stop()` し、古いセリフの Worker 応答が後から返ってきても世代番号（`generation`）で破棄する。
3. **単語ハイライト & 口パク（Phase 2）**:
   - `KokoroKatarite.speak()` が返す `texts` と `times`（`{ span, start, end }`）を `AudioContext.currentTime` に同期させ、現在発話中の `<t:…>` 部分をハイライト表示できる。
   - さらに `portrait` に任意の `talkFrame?: number` を追加すれば、有声区間中だけ立ち絵フレームを交互に切り替えるリップシンクも最小コストで実現可能。

---

## 5. 共有ページ・MCP Apps（`/view`）での扱い

PR #25 で導入された `/p/<id>` と ChatGPT / Claude の MCP Apps（`/view`）での注意点：

1. **CSP（Content Security Policy）**:
   - `share/mcp.ts` の `resources/read` が宣言する `connectDomains` は現在 `[origin]` のみ。
   - モデルを Hugging Face（`https://huggingface.co` とリダイレクト先の LFS ドメイン）から直接取得する場合、MCP Apps の厳格な CSP に弾かれる可能性がある。
   - **推奨方針**:
     - **Phase 1（先行）**: まずは自サイト（`/make`, `/p/<id>`, playground）で動作させ、モデル取得に失敗した場合は例外を出さずサイレントにテキストのみで進行する。
     - **Phase 2（MCP Apps 対応）**: Cloudflare R2 + Pages 同一オリジン配下（例: `/models/kokoro/...`）に Kokoro fp16 モデルと 12 プリセット用の `.bin` だけをミラー配信すれば、`connectDomains: [origin]` のまま ChatGPT / Claude 内でも外部ドメイン追加なしでフルボイス再生できる！
2. **AI オーサリングガイド（`docs/AUTHORING.md` / `playground/public/authoring.md`）**:
   - `@yomiscript/core` の `YOMISCRIPT_INSTRUCTIONS` を参照／抜粋し、「いつ `yomi` を書くか（サウンドノベルや会話劇で音声を付けたいとき）」と「12 種のプリセット一覧」を簡潔に追記する。
   - 注意点: YomiScript は元テキストの約 3〜6 倍のトークンを消費するため、全ゲームに必須にせず「会話が主役のゲーム（サウンドノベル・ミステリー・アドベンチャー）で任意に使う」位置づけにする。

---

## 6. 段階的実装ロードマップ

### Phase 1: スキーマ・検証・再生基盤（MVP）

- [x] `@yomiscript/core`（および `@yomiscript/kokoro` のプリセット公開後バージョン）を依存関係に追加
- [x] `src/schema.ts` に `voices` スキーマを追加（`docs/game.schema.json` 再生成）
- [x] `src/core.ts` / `src/types.ts` で `say` / `ask` に `yomi` / `voice` を追加（`who` からの自動フォールバック含む）
- [x] `src/engine.ts` の `loadGame()` に `@yomiscript/core` による静的検証・長さ上限・ボイス名ホワイトリスト検証を追加
- [x] `src/speech.ts` & `src/speech-worker.ts` を実装（動的 import・Cache API・LRU キャッシュ・世代番号キャンセル・オフラインフォールバック）
- [x] `src/player.ts` に音声再生・スキップ時停止・Voice ON/OFF トグルを統合
- [x] ユニットテスト追加（`tests/speech.test.ts`: スキーマ検証・不正な IPA / パストラバーサル拒否・`who` フォールバック・既存ゲーム指紋不変）

### Phase 2: 実証ゲーム & 表現拡張

- [x] 既存のサウンドノベル／会話系ゲーム 1 本（例: 探偵モノや短いデモ）で日英フルボイスを実証
- [ ] `times` を使った会話ボックスの単語ハイライト表示
- [ ] `portrait.talkFrame` による簡易口パク連動
- [x] `docs/AUTHORING.md` に YomiScript セクションと 12 プリセット一覧を追記

### Phase 3: MCP Apps（ChatGPT / Claude）内でのフルボイス化

- [x] Kokoro fp16 モデル＋ボイス `.bin` を同一オリジンから配信（`/api/voice/…`：公開元からの中継。`share/voice.ts`）。ビューでは合成スレッドを blob 経由、だめならサイト自身のページ `/voice` を枠に入れて起動する（`src/speech.ts` の `ways`）
- [x] `e2e/share.spec.ts` に、音声付きの物語が CSP 下で枠経由の合成を始め、モデルが得られなくても進行する E2E テストを追加

---

## 7. 完了条件チェックリスト

1. `yarn run check`（format / lint / typecheck / build / 全ユニットテスト / 全ブラウザテスト）がすべて通ること。
2. 既存ゲームの決定論スナップショットが 1 文字も変わらないこと。
3. `loadGame()` が Node / ヘッドレス環境で ONNX やネットワークに一切依存せず高速に動くこと。
4. 不正な `yomi`・存在しないプリセット名・パストラバーサル文字列（`../`）が `loadGame()` で明確なエラーとして弾かれること。
5. ブラウザ上でセリフ送り時に前セリフの音声が即座に止まり、オフライン時でもゲーム進行が一切阻害されないこと。

---

## 8. 実装メモ（Phase 1 着手時）

プランから変えた点・足した点：

- **既定でオン**: RPG とサウンドノベルは声ありが既定。シェルの Voice ボタン（`.gs-voice`）でオフにでき、ブラウザが覚える。
- **先読みとキャッシュ**: 1 行の合成は 1 スレッドで約 12 秒、4 スレッドで 1.5〜4 秒かかる。表示してから作るのでは間に合わないので、
  最初の操作の時点から、書き下されたすべてのセリフ（ゲーム本体・`data`・レベルの人物）を先に合成し、Cache API に保存する。
  再訪時はモデルを取りに行かずに保存分から鳴る。
- **スレッド**: サイトを cross-origin isolated（COOP / COEP）で配信する。そうしないと合成は 1 スレッドになる。
- **`<t:…>` と `text` の一致を検証**: 表示と違うことを声が言わないように、両方がリテラルのときは一致を必須にした。
- **言語**: プリセットが対応する `ja` / `en` のみ受け付ける。
- **指紋**: `yomi` / `voice` は状態（メッセージ）に入るので、声を付けた The Dawn Bell の指紋は変わった（エンジンの挙動は不変）。
- **プリセット ID**: ローダーが `@yomiscript/kokoro` を読まないよう `src/voice.ts` に書き写し、テストで一致を確かめている。
- **未着手**: 単語ハイライト、口パク、数値入りのセリフ（戦闘）の読み上げ。MCP Apps 内での発声（Phase 3）は実装済みだが、実際のホスト（ChatGPT / Claude）での確認はまだ。
