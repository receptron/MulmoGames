# MulmoGameScript ハイスコア・デイリー・ゴースト設計プラン

MulmoGameScript の**完全決定論エンジン**（`Session.log` + `seed`）を活かし、**チート不可能なサーバー検証付きハイスコア**、**Wordle 風の日替わりお題＆結果シェア（Daily）**、そして**レーシング等のゴースト並走**を、Cloudflare Pages Functions + D1 上に段階的に実装するための設計計画です。

---

## 1. 背景とゴール

- 既存の `src/session.ts` にはすでにリプレイ用の入力ログ（`Session.log: GameEvent[]`）と `seed` が備わっており、PR #25 の共有サービス（`share/api.ts`）には「秘密鍵の SHA-256 ハッシュによるオーナー識別＋重複不可のハンドル名」がある。
- **ゴール**:
  1. **決定論リプレイ検証付きハイスコア**: クライアントはスコアではなく入力ログを送り、サーバー側でヘッドレス再生してスコア・クリアを確定する（改ざん不可＋上位プレイの観戦が可能）。
  2. **デイリーチャレンジ & ネタバレなしシェア**: Wordle / Daily 2048 / 日替わりレーシングコースのように、日付ベースで全員共通のお題を出し、認証なしでワンタップ結果シェアできる。
  3. **ゴースト並走（レーシング・タイムアタック向け）**: 自己ベスト・少し格上のライバル・友達の挑戦状 URL（`?ghost=<runId>`）の入力ログを半透明ゴーストとして同時再生する。
  4. **摩擦ゼロの段階的認証**: ログイン画面なしで即座に遊んで記録でき、必要に応じて後から Google / Passkey アカウントへ引き継げる設計にする。

---

## 2. スキーマ拡張（`src/schema.ts`）

すべて省略可能（既存ゲームは 100% 後方互換）。

### 2.1 `ranking`（何を競うかの宣言）

```ts
const rankingSchema = z
  .object({
    /** ランキングの指標となる式（例: "score", "moves", "tick"） */
    metric: expr,
    /** "desc" = 大きいほど上位（SameGame / 2048）、"asc" = 小さいほど上位（倉庫番手数 / レースタイム） */
    order: z.enum(["desc", "asc"]).default("desc"),
    /** 記録を受け付けるタイミング: "win" = クリア時のみ、"end" = 勝敗確定時、"any" = いつでも */
    when: z.enum(["win", "end", "any"]).default("end"),
    /** 表示ラベルとフォーマット（例: "Score", "Time", "Moves"） */
    label: z.string().max(32).optional(),
    format: z.enum(["number", "time", "moves"]).default("number"),
  })
  .strict();
```

### 2.2 `daily`（日替わり共通お題・コース）

```ts
const dailySchema = z
  .object({
    /** "seed" = 日付ハッシュを乱数 seed に使う（2048 / SameGame / 自動生成コース）
     *  "level" = 日付からレベル配列をローテーションする（Wordle お題集 / 特選コース集） */
    mode: z.enum(["seed", "level"]),
    /** 通算番号（#1, #2...）の起算日（例: "2026-12-01"、UTC 基準） */
    epoch: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default("2026-12-01"),
  })
  .strict();
```

### 2.3 `shareText`（Wordle 風のネタバレなし結果シェア）

- ゲーム終了時に評価するテンプレート（または `expr`）を `game.json` に任意定義できるようにする（例: Wordle の `🟩🟨⬛` グリッドや、SameGame のスコア＋手数）。
- シェル（`src/player.ts`）は終了オーバーレイに「結果をコピー（Share Result）」ボタンを出し、生成文字列＋ページ URL をクリップボードへコピーする（ログイン・サーバー不要）。

### 2.4 `ghost`（ゴースト表示対象）

```ts
const ghostSchema = z
  .object({
    /** ゴーストとして半透明描画するエンティティの archetype 名（例: "car", "player"） */
    entity: z.string(),
    opacity: z.number().min(0.1).max(0.8).default(0.38),
  })
  .strict();
```

---

## 3. リプレイ検証とチート対策（`share/replay.ts`）

### 3.1 パズル・ターン制・固定シード（SameGame / Daily 2048 / 倉庫番）

1. クライアントが `{ gameId, level, dailyKey?, seed, log }` を `POST /api/scores` へ送信。
2. サーバー（Cloudflare Pages Functions）で以下を検証：
   - `log.length <= MAX_REPLAY_EVENTS`（例: 20,000 イベント、JSON サイズ上限 128 KB）
   - `dailyKey` 指定時はサーバーが日付から計算した公式 `seed` / `level` と一致すること（シード厳選防止）
   - `startLevel(game, level, { seed })` → `dispatch(game, state, ev)` を全イベント再生（実行時間・ステップ上限付き）
   - `ranking.when`（`"win"` なら `state.outcome === "win"` 等）を満たしていること
   - サーバー側で評価した `ranking.metric` を公式記録として採用（クライアント申告スコアは一切信用しない）

### 3.2 スピードラン・リアルタイム系（2048 1024タイム / レーシング）

- **開始トークン方式（`POST /api/runs/start`）**:
  1. 走行開始時にサーバーが `{ gameId, level, dailyKey?, seed, startedAt, nonce }` に HMAC-SHA256 署名（環境変数 `RUN_SECRET`）を付けた `token` を発行。
  2. ゴール時にクライアントが `{ token, log }` を提出。
  3. サーバーが署名と `nonce` 未使用（ワンタイム）を検証し、リプレイをヘッドレス再生してゴール到達とティック数 `ticks` を算出。
  4. **実時間整合性チェック**:
     - レーシング（ティックタイム競い合い）: サーバー経過時間 `wallMs = Date.now() - startedAt` が、リプレイ上の走行時間 `tickMs = (ticks / ticksPerSecond) * 1000` より極端に長すぎないこと（例: `wallMs <= tickMs * 1.25 + 5000`）で**スローモーションチート（TAS）を抑止**。
     - 2048 1024 タイムアタック（実時間競い合い）: リプレイで 1024 到達を検証したうえで、公式タイムはサーバー時計の `wallMs` を採用。

### 3.3 クロスブラウザ決定論の担保（レーシング等）

- ブラウザ（V8 / JavaScriptCore）とサーバー（workerd）間で `Math.sin` / `Math.cos` の 1 ULP 差が蓄積しないよう、物理・操舵に三角関数を使うゲーム向けにエンジン組み込みの `sin` / `cos` を決定論的近似（または固定小数点丸め）に揃える（別タスク／レーシング導入時）。

---

## 4. Authentication（段階的アイデンティティ設計）

ログイン必須による離脱を防ぎつつ、なりすまし防止と複数端末同期を両立させるため 2 段階で設計する。

### Phase 1: 摩擦ゼロの「既存秘密鍵＋ハンドル名」（MVP）

- PR #25（`share/api.ts`）の `Authorization: Bearer <32-char key>` → `ownerId = sha256(key)` と一意なハンドル名（`KEPT_NAMES` 保護済み）をそのまま使う。
- プレイヤーはサインアップ不要で遊び、初めてスコア登録するときだけ名前（2〜24文字）を入力。鍵は `localStorage` に自動保存される。
- 同一 `ownerId` からの再提出は自己ベスト更新（`UPSERT`）として扱い、同じ人がランキングを埋め尽くすのを防ぐ。

### Phase 2: OAuth / Passkey による永続化と MCP 連携

- **アカウント紐づけ（Claim）**:
  - **Passkey（WebAuthn）**（メール・パスワード不要、Face ID / Touch ID で端末間同期）および **Google / GitHub OAuth** を追加。
  - 既存の Phase 1 ゲスト鍵を持っているブラウザからログインすると、過去のスコア・共有ゲームを新アカウントへそのまま引き継ぐ。
- **ChatGPT / Claude MCP（`/view`）内での扱い**:
  - Phase 1: サンドボックス iframe 内では Cookie/OAuth が弾かれやすいため、良い記録が出たら `app.openLink` で結果登録（または自サイトでリプレイ確認）へ誘導。
  - Phase 2: `/mcp` に **MCP OAuth 2.1** を載せ、ハイスコア登録と `share_game` のユーザー識別（IP 単位レート制限の解消）を統一する。

---

## 5. データモデル（Cloudflare D1 / SQLite）

KV は結果整合性でランキングの同時更新に不向きなため、ハイスコア系は **Cloudflare D1**（`wrangler.toml` に `[[d1_databases]]` を追加）に格納する。

```sql
-- 検証済みの記録（リプレイ本体は上位または自己ベストのみ保持して容量を節約）
CREATE TABLE runs (
  id          TEXT PRIMARY KEY,        -- 12文字ランダムID（?ghost=<id> にも使用）
  game_id     TEXT NOT NULL,           -- ビルトイン名（"samegame"）または共有ゲームID
  level_idx   INTEGER NOT NULL,        -- 0-based レベル番号
  daily_key   TEXT NOT NULL DEFAULT '',-- "" = 通算ランキング、"2026-12-06" = デイリー
  owner_id    TEXT NOT NULL,           -- sha256(key) または Phase 2 の user_id
  author      TEXT NOT NULL,           -- 表示名
  metric      REAL NOT NULL,           -- サーバー検証済みの公式スコア / 手数 / ティック
  wall_ms     INTEGER,                 -- 開始トークン使用時の実時間（ms）
  seed        INTEGER,                 -- リプレイ再現用シード
  replay_json TEXT NOT NULL,           -- 圧縮入力ログ（GameEvent[]）
  created_at  TEXT NOT NULL
);

-- 1人1レコードの自己ベスト（同一コース・同一デイリーで自動上書き）
CREATE UNIQUE INDEX idx_runs_owner_best
  ON runs (game_id, level_idx, daily_key, owner_id);

-- ランキング取得用（desc / asc どちらも高速）
CREATE INDEX idx_runs_board
  ON runs (game_id, level_idx, daily_key, metric, created_at);

-- 開始トークンの再利用防止（24時間後に定期削除）
CREATE TABLE used_nonces (
  nonce       TEXT PRIMARY KEY,
  expires_at  INTEGER NOT NULL
);
```

### API エンドポイント（`share/leaderboard.ts` → `functions/api/[[path]].ts`）

- `POST /api/runs/start` — 開始トークン発行（スピードラン・タイムアタック用）
- `POST /api/scores` — リプレイ検証＋自己ベスト更新（`{ rank, best, runId, isNewBest }` を返却）
- `GET /api/scores/:gameId?level=0&daily=2026-12-06&limit=50` — ランキング一覧（上位 50 件＋自分の順位）
- `GET /api/runs/:runId` — リプレイ／ゴーストデータ取得（`?ghost=<runId>` や観戦用）
- `GET /api/scores/:gameId/rival?level=0&daily=...&metric=...` — 自分より少しだけ速い／高い「ライバルゴースト」を 1 件返す

---

## 6. ゴースト並走 & リプレイ観戦（`src/ghost.ts`, `src/player.ts`）

### 6.1 並走アーキテクチャ

- `src/player.ts` 内に、本体 `Session` とは独立した**無音のゴースト用 `Session`** を最大 1〜2 本並走させる。
- 本体がティック `t` へ進むたびに、ゴーストの `log` から該当ティックの入力を `dispatch` してゴースト状態を進める（リアルタイム系）。ターン制なら「リプレイ観戦モード」として 1 手ずつステップ再生。
- `GridRenderer`（`src/render/three.ts`）は `game.ghost.entity` に一致するゴースト側エンティティを、本体のエンティティと同じ見た目・半透明（`opacity: 0.38`）で重ね描画する。

### 6.2 選べるゴーストモード

1. **自己ベスト（PB）**: ブラウザ `localStorage` に保存された自分の最速リプレイ（オフライン・ログイン不要で即動く）。
2. **ライバル**: `/api/scores/:gameId/rival` で自動選定された「自分より少し速いプレイヤー」。
3. **トップ**: デイリー／通算 1 位の走り。
4. **友達の挑戦状**: URL に `?ghost=<runId>` が付いていればその走りを自動ロード。

---

## 7. 段階的実装ロードマップ

10 節・11 節の決定（見せる場所を分ける、競い合いが仕上がったゲームから出す）に合わせて、当初の Phase 分けを並べ直した。

### Step 1: Pebble Pop に日替わりと結果シェア（サーバー不要）— 実装済み

- [x] `src/schema.ts` に `daily`（`{ level, epoch }`）と `share`（テンプレート）を追加
- [x] 日付から決まるシードのユーティリティ（`src/daily.ts`。時計は読まず、日付の計算だけ）
- [x] `src/player.ts` に日替わりの切替（`.gs-daily`、アドレスの `?daily`）・その日の自己ベスト・結果のシェア（Share result）を追加
- [x] Pebble Pop で「今日の盤＋結果シェア」を実証

当初の案から変えた点:

- **`ranking` はまだ足さない**: 競う数値は既存の `best`（大きいほど良い）をそのまま使う。手数のように小さいほど良い指標が要る Step 5 で `ranking`（または `best` の向き）を足す。
- **`daily.mode` はなし**: いまはシード方式だけ（`random: "fresh"` のゲームで、`level` の盤を日付のシードから配る）。レベルを日替わりで回す方式は、要るゲームが出たときに足す。
- **`shareText` は `share`** という名前にした。シェルがゲーム名（と日替わりの通算番号）を上に、同じ盤のアドレスを下に足す。
- **自由プレイのシェア**: 日替わりでなくても、その盤のシード入りアドレス（`?seed=…&level=…`）を付けて渡せる。
- **やり直し**: 日替わりは何度でも遊べ、その日の最高だけを残す（Undo のあるゲームなので 1 回限りにはしない）。
- **日付**: UTC。

### Step 2: D1 とリプレイ検証、Pebble Pop のランキング — 実装済み(D1 は Step 4 で作成)

- [x] マイグレーション SQL(`migrations/0001_scores.sql`)と、`wrangler.toml` の D1 バインディング(手順つきのコメント。データベースを作ったら id を入れて有効にする)
- [x] `share/replay.ts`(ヘッドレス再生による検証、上限つき)と `share/leaderboard.ts`(Cloudflare 非依存。テストは `node:sqlite`)
- [x] 入力ログの圧縮(`src/replay.ts`。同じ入力の連続を `[入力, 回数]` にまとめる)
- [x] プレイ画面に「今日のランキング / 通算ランキング」と名前登録の UI(終了画面。名前は最初の 1 回だけ、以後は自動で送信)
- [x] Pebble Pop でリプレイ検証からランキング登録までをエンドツーエンドでテスト(`e2e/leaderboard.spec.ts`。ローカルの `wrangler pages dev` + ローカル D1 でも確認)

実装で決めたこと:

- **API**: `POST /api/scores`(`{ game, level | daily, seed?, log, name? }` → 検証して `{ score, name, daily?, all, key? }`)、`GET /api/scores/<game>?level=&daily=&limit=`(上位と、鍵つきなら自分の名前と順位)、`GET /api/runs/<id>`(保存したプレイ。誰でも再生して確かめられる)、`DELETE /api/players/<name>`(管理者。名前とその記録を消す)。
- **検証の中身**: `tick` と `input.*` だけ、状態を変えない入力は拒否、Undo / Restart を含むログは拒否、終了していないプレイは拒否、終了後の入力は拒否。日替わりのシードはサーバーが日付から計算(当日と前日の UTC のみ)。
- **通算ランキング**: 日替わりのプレイは当日のボードと通算の両方に載る。自由プレイは通算のみで、シードは選べる(良い盤を探す手は防がない: 9 節 4 と同じ割り切り)。
- **プレイヤー**: D1 の `players` に、鍵の SHA-256 と名前(重複不可)。ブラウザの鍵は共有ゲームと同じもの(`mulmogames.key`)を使い、共有側で取られている名前は別人には渡さない。
- **同点**: 先に出した方が上。
- **送信の回数**: 1 か所から 1 日 300 回まで。
- **再生時間 5 秒の打ち切り**: Cloudflare では I/O を挟まないコードの実行中に時計が進まないので、実質の上限は入力 20,000 件(最も重いゲームで約 4 秒)とホスト側の CPU 制限。時計による打ち切りは Node などでは効く。
- **載せるゲームの指定**: `share/ranked.ts`(サーバーが持つゲーム本体)と `share/ranked-ids.ts`(ページ用の id)。スキーマの `ranking` はまだ足していない(競う数値は `best`)。

残っている作業(アカウント側):

- `wrangler d1 create mulmogames-scores` → `wrangler.toml` に id → `wrangler d1 migrations apply mulmogames-scores --remote`。どのプロジェクトに結び付けるか(10 節: `mulmogames.com` 側だけ、という案)を決めてから。

### Step 3: Grove Doubles へ広げる — 実装済み

- [x] 同じ仕組みで日替わりとランキングを付けた(`random: "fresh"`、`daily`、`share`、`share/ranked.ts`)

実装で決めたこと:

- **毎回ちがう盤になった**: これまでは同じ手なら毎回同じ石が出ていた。今は遊ぶたびに出方が変わり、日替わりでは全員同じ出方になる。
- **終わり方**: 盤が埋まったときの結果を `lose` から `end` に変えた(見出しが「Try again」ではなく「Game over」になる)。
- **Undo は外した(2026-12-07、決定)**: 送られる入力列に Undo は残らないので、サーバーからは使ったかどうか分からず、次に出るものを見て戻せばスコアをいくらでも伸ばせた。Grove Doubles と Pebble Pop の両方から、日替わりでも自由プレイでも Undo を無くした(Restart は残る)。

### Step 4: `mulmogames.com` を開ける — 公開済み(2026-12-07)

- [x] 見せるゲームの一覧(`playground/featured.json`)と、それだけを入れるビルド(`yarn build:featured` → `featured/dist`)
- [x] 2 つ目のサイトの設定と関数(`featured/wrangler.toml`、`featured/functions/api`: ランキングの API だけ)
  - その後(`AUTH_AND_URL_PLAN.md`):mulmogames.com でも作る・共有するページと `/api` の全部を出す(共有したゲームの置き場は両サイト共通の KV)。MCP サーバーは従来のサイトだけ。
- [x] Cloudflare Pages の新しいプロジェクト(`mulmogames-com`)を作り、`mulmogames.com` をつないだ(D1 `mulmogames-scores` はこちらにだけ結び付けた)
- [x] Pebble Pop と Grove Doubles の 2 本で公開

実装で決めたこと:

- **一覧にないゲームは入らない**: ビルドに入るのは一覧のゲームの文書・面・絵だけ。ほかのゲームはファイルごと無いので、アドレスを打っても出ない。
- **無いもの**: `/make`、`/p/<id>`、`/view`、`/admin`、MCP、共有の API。無いアドレスは 404 のページになる。最初のページの「Make your own」も出ない。
- **フォルダ**: `featured/` に設定・関数・ビルド結果をまとめた。Cloudflare のツールは「いちばん近い `package.json`」をサイトの根とみなすので、`featured/package.json` を置いてある(無いと元のサイトの設定を読む)。
- **一覧とランキング**: 見せるゲームとランキングを持つゲームは同じ一覧にそろえる(テストで確認)。

行ったこと(アカウント側。`featured/` の中で実行した):

1. `wrangler pages project create mulmogames-com --production-branch main`
2. `wrangler d1 create mulmogames-scores` → 出た id を `featured/wrangler.toml` に入れた
3. `wrangler d1 migrations apply mulmogames-scores --remote`
4. リポジトリの根で `yarn build:featured`、続けて `featured/` で `wrangler pages deploy --branch main`(更新のたびに同じ)
5. Cloudflare のダッシュボードで、プロジェクト `mulmogames-com` に独自ドメイン `mulmogames.com` をつないだ

残っていること:

- 本番で実際にスコアを送って、名前と順位が付くところの確認(試験の記録を残さないよう、機械では送っていない)
- `www.mulmogames.com` は未接続(使うなら同じ手順で足す)
- 管理者用の削除 API を使うなら `wrangler pages secret put ADMIN_TOKEN --project-name mulmogames-com`

### Step 5: 手数を競うパズル — 日替わりとランキングまで実装済み(候補の面は遊んで確かめる前)

- [x] 「小さいほど良い」記録: `bestIs: "lowest"`。クリアしたプレイだけを数え、手元の自己ベストもランキングも少ない手数が上になる(`betters`、`share/leaderboard.ts` の `wayOf`)
- [x] Lantern Keeper と Mosaic Drop に `best: "moves"`、`bestIs: "lowest"`、結果シェアの文を付けた
- [x] 面の評価(`node scripts/rate-levels.ts <id>`): 最少手数、最短解の数、最短解につながる初手の割合、調べた局面数
- [x] 面の生成(`node scripts/make-levels.ts <id>`): シードから無作為に盤を作り、エンジンのソルバーで解いて、最短解が長く少ないものだけ残す
- [x] 候補を 8 面ずつ `candidates/<id>/` に置いた。`CANDIDATES=1 yarn dev` で、各ゲームの面の後ろに並べて遊べる
- [ ] 候補を遊んで確かめ、採る面を決めて名前を付け、ゲームに加える
- [x] 日替わりは「面を日ごとに順番に回す」方式(`daily: { levels: "each", epoch }`、`src/daily.ts` の `dailyLevel`)。配り直すものが無いパズル用で、その日の面は描かれたままの面。サーバーも日付から同じ面を割り出す
- [x] 2 本を `playground/featured.json` と `share/ranked.ts` に加えた(いまある 20 面・30 面で回す。候補の面は採ったら列の後ろに足す)。その日の面を解くと 1 ポイント(`share/points.ts`)。本番へのデプロイはまだ

実装で決めたこと:

- **Undo は残す**: パズルでは Undo が無いと遊べない。送られるのは最後に残った解の入力列で、その長さが記録になる。Undo で試行錯誤しても記録は「見つけた解の手数」のままなので、スコア系の 2 本とは事情が違う。
- **同じ手数は先着順**: ソルバーの最少手数に並べば全員が同点になり、早く出した人が上になる。
- **既存の面の評価**: Lantern Keeper は最少 18〜43 手で最短解が 1〜10 通りと、すでに競える面が多い。Mosaic Drop は動かす順番を入れ替えられるため最短解の数が大きく出る(数千〜数十億通り)。初手の割合のほうが難しさを表す。
- **日替わりは候補を待たない**: いまある面はすべてソルバーで解けることを確かめてあり、回すだけなら新しい面は要らない。Lantern Keeper は 20 日、Mosaic Drop は 30 日で一巡する。面を足すと先の日の割り当てが動くが、過ぎた日は変わらない(受け付けるのは今日と昨日だけ)。
- **候補の出来**: Lantern Keeper は 29〜36 手で最短解が 1〜3 通り。Mosaic Drop は 15〜25 手。機械的な選別だけなので、面白いかどうかは遊ばないと分からない。

### 後回し

- [ ] 開始トークン方式（3.2）とリアルタイム系のランキング
- [ ] ゴースト並走（6 節）と日替わりコースのレース
- [ ] 本格認証（Passkey / OAuth、`/mcp` の OAuth 2.1）

---

## 8. 完了条件チェックリスト

1. クライアントから改ざんされたスコアや偽のリプレイを送っても、サーバー側リプレイ検証で確実に拒否（`422`）されること。
2. 開始トークン方式のスピードランで、同じトークンの再利用（`409`）やスローモーション提出が弾かれること。
3. 既存ゲームの決定論スナップショット・ヘッドレステスト（`yarn run check`）がすべて維持されること。
4. D1 が未設定のローカル環境・オフライン環境でも、ゲーム本体とローカル自己ベスト／Wordle 結果シェアはエラーなく動作すること。
5. ゴースト並走時に音や UI が重複せず、本体プレイの 60fps 描画を阻害しないこと。

---

## 9. 決定事項（2026-12-06、着手前の確認）

本文 1〜6 節は当初の設計。ここから先の節（9〜11）と 7 節のロードマップが、その後の決定を反映した最新の方針である。

1. **ゲームの名前**: 同梱ゲームは今の独自のもののまま。本文の SameGame / 2048 / Wordle / 倉庫番はジャンルの例であり、実証は既存の独自ゲーム（Pebble Pop など）で行う。特定の既存ゲームの再現は作らない。
2. **サーバー再生の上限**: 入力 20,000 件、再生時間 5 秒で打ち切り（超えたら拒否）、送信 256 KB。同じティックの連続は回数でまとめて送る（1 件ずつの JSON ではレース 3 分で 200 KB を超える）。
   - 実測（ローカルの Node、同梱 36 ゲーム）: 1 入力 10〜200 マイクロ秒。Larkspur Rally 約 180、Stormglass Run 約 210。レース 3 分（5,400 入力）で約 1 秒。
   - Cloudflare は有料枠（Workers Paid）。CPU は 1 リクエスト既定 30 秒、最大 5 分（無料枠は 10 ミリ秒）。Pages Functions も同じ枠。
3. **自己ベスト**: 良いときだけ更新する（`ON CONFLICT … DO UPDATE … WHERE` で新しい記録が良い場合のみ）。
4. **チート対策の範囲**: スコアの改ざんは不可にする。オフラインで作った最適な入力列を実時間で流す手は防がない（割り切る）。
5. **共有されたゲーム**: ランキングはまだ付けない。同梱ゲームのみ。
6. **保存先**: D1。リプレイ本体も当面は同じ行に置く。テストは `node:sqlite` で同じ SQL を流す（Cloudflare なし）。
7. **3.3（三角関数の決定論）**: 対応済み。コアの `sin` / `cos` / `atan2` は四則と `Math.sqrt` だけで計算している。
8. **既存の `best`**: ローカルの最高値を持つ仕組みが既にある。`ranking` との関係（拡張するか寄せるか）は Phase 1 の着手時に決める。

---

## 10. 見せる場所を分ける（2026-12-06）

独自ドメイン `mulmogames.com` を取得した。ここには**ハイスコアも含めて、ある程度の完成度のものだけ**を見せる（決定）。

| 場所                   | 役割                               | 更新                     |
| ---------------------- | ---------------------------------- | ------------------------ |
| `mulmogames.pages.dev` | 全ゲームと試作中の機能を置く作業場 | これまでどおり頻繁に     |
| `mulmogames.com`       | 選んだゲームと仕上がった機能だけ   | 「出す」と決めたときだけ |

実現の案（未確定）:

- Cloudflare Pages のプロジェクトをもう 1 つ作り、同じリポジトリから「見せるゲームの一覧」に載ったものだけを入れてビルドしてデプロイする。一覧にないゲームはアドレスを直接打っても出ない。
- ランキング用の D1 は `mulmogames.com` 側にだけ結び付け、試作中の記録と混ざらないようにする。
- 2 つは別の場所として並び立つので、旧アドレスからの転送と保存データの引き継ぎは行わない。
- `/make`・共有ゲーム（`/p/<id>`）・MCP を `mulmogames.com` に出すかは未決定（案: 最初は出さない）。
- 今のプロジェクトに `mulmogames.com` をつなぐと全ゲームがそのまま出るので、つながない。

コードは自分のアドレスをリクエストから求めており、`pages.dev` を固定で書いた箇所はない（文書の 2 か所のみ）。

## 11. 最初に出すゲーム（2026-12-06）

**競い合う部分がしっかりできたものから出す**（決定）。スコア系の 2 本は作りやすく、手数系の 2 本は良い面を作れるなら使う。いずれも同梱の独自ゲームで、新しく作るものはない。

| ジャンル               | 同梱のゲーム   | 競うもの | 今の状態                                       | 競い方                   |
| ---------------------- | -------------- | -------- | ---------------------------------------------- | ------------------------ |
| 数字を倍にしていく     | Grove Doubles  | スコア   | 終わりのない 1 盤、`best` あり                 | 日替わりの共通の盤＋通算 |
| 同じ色のかたまりを消す | Pebble Pop     | スコア   | 毎回ちがう盤（`random: "fresh"`）、`best` あり | 日替わりの共通の盤＋通算 |
| 押して運ぶ             | Lantern Keeper | 手数     | 20 面、ソルバーで全面確認済み                  | 面ごとの最少手数         |
| 滑らせて落として消す   | Mosaic Drop    | 手数     | 30 面、同上                                    | 面ごとの最少手数         |

- スコア系は日付からシードを決めるだけで、盤を用意する手間がない。Pebble Pop は既にシードから盤を配る作りなので最初に手を付ける。
- 手数系はソルバーが最少手数を出せるので「あと何手縮められるか」を見せられる。ただしランキングに耐える面がそろうかが要点で、機械的な選別のあと、良い面かどうかは遊んで確かめる。そのためスコア系の後に回す。
