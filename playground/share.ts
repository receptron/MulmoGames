// What the pages about shared games have in common: their words in two languages, the service they ask, the key a
// maker holds, and how a game somebody wrote is put on the page.
import { loadGame, loadLevel, MulmoGameScriptError } from "../src/index.ts";
import { mountGame, type Player } from "../src/player.ts";

const WORDS = {
  en: {
    make: "Make a game",
    makeLead: "Describe a game to an AI assistant, paste what it writes here, and play it. A game is data, not code — safe to send to anyone.",
    step1: "1. Ask an assistant",
    idea: "What game do you want?",
    ideaHint: "A cat gathers fish in a maze while a dog follows",
    copyPrompt: "Copy the request",
    copyWhole: "Copy with the whole guide",
    copyWholeHint: "for an assistant that cannot open a link",
    copied: "Copied",
    step2: "2. Paste its answer",
    pasteHint: 'Paste the whole answer: { "game": …, "levels": [ … ] }',
    check: "Check and play",
    step3: "3. Play it, then share it",
    problems: "The game does not work yet. Give this back to the assistant:",
    copyProblems: "Copy for the assistant",
    notJson: "There is no JSON object in what was pasted.",
    fine: "It works.",
    share: "Share",
    name: "Your name on it (optional)",
    shared: "Shared. Anyone with this address can play it:",
    copyLink: "Copy the address",
    keyNote: "This browser now holds your key: it is what takes a game down, and what shares more under your name. To use it elsewhere, keep this link:",
    mine: "Games you shared",
    signIn: "Sign in with X",
    signOut: "Sign out",
    signedIn: "Signed in as",
    pointsCreator: "Creator points",
    pointsPlayer: "Player points",
    pointsSpendable: "can be spent",
    pointsWaiting: "waiting",
    pointsWait: "Points from likes and comments wait {days} days before they can be spent.",
    pointsAsk: "Ask for",
    pointsSure: "Ask for “{label}” for {points} points? The points are held at once.",
    pointsAsked: "What you asked for",
    pointsRequested: "waiting to be seen to",
    pointsApproved: "approved",
    pointsFulfilled: "done",
    pointsRejected: "not given: the points are yours again",
    signInFirst: "Sign in to share: what you share is yours under your X name, at an address of your own.",
    sharingClosed: "Sharing is not open on this site yet. A game can still be checked and played here.",
    takeDown: "Take down",
    sure: "Take this game down? Its address will stop working.",
    by: "by",
    said: "name as given",
    userMade: "Made by a user of MulmoGames, not by MulmoGames.",
    from: "made from",
    remix: "Make your own from this",
    report: "Report",
    reportAsk: "What is wrong with this game?",
    reported: "Thank you. It will be looked at.",
    send: "Send",
    cancel: "Cancel",
    like: "Like",
    comments: "Comments",
    noComments: "Nobody has said anything yet.",
    say: "Say something to its maker",
    post: "Post",
    remove: "Delete",
    close: "Close",
    signInToTalk: "Sign in with X to like and comment",
    signInToReport: "Sign in with X to report this",
    reportWhat: "What is wrong with it?",
    reportMore: "A few words more (optional)",
    inappropriate: "Not appropriate",
    spam: "Spam",
    harassment: "Harassment",
    copyright: "Somebody else's work",
    other: "Something else",
    gone: "There is no game at this address: it was never made, or it has been taken down.",
    broken: "This game cannot be played:",
    makeOwn: "Make a game",
    open: "Open in the browser",
    full: "Full screen",
    waiting: "Waiting for a game…",
    notShown: "The game was not shown.",
    madeWith: "A MulmoGameScript game: data, played by the MulmoGames engine",
    source: "See its data",
    hideSource: "Back to the game",
    copyData: "Copy the data",
    changing: "You are changing",
    changeIdea: "What should change?",
    changeHint: "Make it about the sea, and add a second level",
    changeHintStory: "Move it to a harbour town, and add one more ending",
    viaConnector: "With MulmoGames connected to ChatGPT (recommended)",
    connectorHint:
      "Paste this into a ChatGPT conversation that has the MulmoGames connector. It opens the work, keeps its pictures, voices and music, and shares the new version under your name. The connector's address:",
    copyConnector: "Copy the request for ChatGPT",
    connectorAsk:
      "With MulmoGames, make a new version of this work: {at}\nWhat to change: {wanted}\n(Open it with show_game, keep the pictures, voices and music the change does not touch, and show the result with play_game.)",
    withoutConnector: "Without the connector: copy, and paste the answer back",
    withoutConnectorHint: "For any assistant. Pictures attached to the work are kept only if the answer leaves their references as they are.",
  },
  ja: {
    make: "ゲームを作る",
    makeLead: "AI アシスタントに作りたいゲームを伝え、返ってきたものをここに貼ると遊べます。ゲームはコードではなくデータなので、誰に送っても安全です。",
    step1: "1. アシスタントに頼む",
    idea: "どんなゲームを作りますか",
    ideaHint: "猫が迷路で魚を集める。犬が追いかけてくる",
    copyPrompt: "依頼文をコピー",
    copyWhole: "説明書ごとコピー",
    copyWholeHint: "リンクを開けないアシスタント向け",
    copied: "コピーしました",
    step2: "2. 返事を貼る",
    pasteHint: '返事をそのまま貼ってください: { "game": …, "levels": [ … ] }',
    check: "検査して遊ぶ",
    step3: "3. 遊んで、シェアする",
    problems: "まだ動きません。これをアシスタントに返してください:",
    copyProblems: "アシスタント用にコピー",
    notJson: "貼られた文の中に JSON が見つかりません。",
    fine: "動きます。",
    share: "シェアする",
    name: "作者名(なくても可)",
    shared: "シェアしました。このアドレスを知っている人は誰でも遊べます:",
    copyLink: "アドレスをコピー",
    keyNote:
      "このブラウザがあなたの鍵を持ちました。ゲームを取り下げるとき、同じ名前で次を出すときに使います。別の端末で使うには、このリンクを保存してください:",
    mine: "あなたがシェアしたゲーム",
    signIn: "X でログイン",
    signOut: "ログアウト",
    signedIn: "ログイン中:",
    pointsCreator: "クリエイターポイント",
    pointsPlayer: "プレイヤーポイント",
    pointsSpendable: "使える",
    pointsWaiting: "待機中",
    pointsWait: "いいねとコメントで得たポイントは、{days} 日たつと使えるようになります。",
    pointsAsk: "交換する:",
    pointsSure: "「{label}」を {points} ポイントで申し込みますか？ ポイントはすぐに差し引かれます。",
    pointsAsked: "申し込んだもの",
    pointsRequested: "対応待ち",
    pointsApproved: "承認済み",
    pointsFulfilled: "完了",
    pointsRejected: "見送り: ポイントは戻りました",
    signInFirst: "シェアするには X でログインしてください。シェアしたゲームは X の名前であなたのものになり、あなた専用のアドレスで公開されます。",
    sharingClosed: "このサイトではまだシェアを受け付けていません。ゲームのチェックとプレイはここでできます。",
    takeDown: "取り下げる",
    sure: "このゲームを取り下げますか。アドレスは使えなくなります。",
    by: "作:",
    said: "自己申告の名前",
    userMade: "MulmoGames の利用者が作成したゲームです。MulmoGames が作ったものではありません。",
    from: "元の作品:",
    remix: "これを元に作る",
    report: "通報",
    reportAsk: "このゲームのどこに問題がありますか",
    reported: "ありがとうございます。確認します。",
    send: "送る",
    like: "いいね",
    comments: "コメント",
    noComments: "まだコメントはありません。",
    say: "作者にひとこと",
    post: "投稿",
    remove: "削除",
    close: "閉じる",
    signInToTalk: "X でログインして、いいねとコメントを",
    signInToReport: "通報するには X でログインしてください",
    reportWhat: "どこに問題がありますか",
    reportMore: "補足(任意)",
    inappropriate: "不適切な内容",
    spam: "スパム",
    harassment: "嫌がらせ",
    copyright: "他人の作品",
    other: "その他",
    cancel: "やめる",
    gone: "このアドレスにゲームはありません。作られていないか、取り下げられました。",
    broken: "このゲームは遊べません:",
    makeOwn: "ゲームを作る",
    open: "ブラウザで開く",
    full: "全画面",
    waiting: "ゲームを待っています…",
    notShown: "ゲームは表示されませんでした。",
    madeWith: "MulmoGameScript のゲーム: データだけでできていて、MulmoGames のエンジンが動かしています",
    source: "データを見る",
    hideSource: "ゲームに戻る",
    copyData: "データをコピー",
    changing: "元にするゲーム:",
    changeIdea: "どう変えますか",
    changeHint: "海の話にして、2 面を足す",
    changeHintStory: "舞台を港町に変えて、結末をもう一つ足す",
    viaConnector: "ChatGPT に MulmoGames をつないでいる場合（おすすめ）",
    connectorHint:
      "MulmoGames のコネクタをつないだ ChatGPT の会話に貼ってください。作品を開き、絵・声・音楽を引き継いだまま作り直して、あなたの名前で新しい版を共有できます。コネクタのアドレス:",
    copyConnector: "ChatGPT 用の依頼文をコピー",
    connectorAsk:
      "MulmoGames で、この作品を元に新しい版を作ってください: {at}\n変えたいところ: {wanted}\n（show_game で開き、変更に関わらない絵・声・音楽はそのまま生かして、できたら play_game で見せてください。）",
    withoutConnector: "コネクタなしで: 依頼文をコピーして、返事を貼り戻す",
    withoutConnectorHint: "どのアシスタントでも使えます。作品に付いた絵は、返事が絵の参照をそのまま残した場合だけ引き継がれます。",
  },
} as const;
export type Word = keyof (typeof WORDS)["en"];
const language = (): "en" | "ja" => (/^ja\b/i.test(new URLSearchParams(location.search).get("lang") ?? navigator.language) ? "ja" : "en");
/** A phrase of these pages in the reader's language. */
export const t = (word: Word): string => WORDS[language()][word];

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** A button that copies what `words` gives when pressed, and says so for a moment. */
export function copier(label: string, words: () => string | Promise<string>, className = "sh-button"): HTMLButtonElement {
  const button = el("button", className, label);
  button.type = "button";
  button.onclick = async () => {
    const text = await words();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // A page not allowed the clipboard: the text is selected in a box to copy by hand.
      const box = el("textarea");
      box.value = text;
      document.body.append(box);
      box.select();
      document.execCommand("copy");
      box.remove();
    }
    button.dataset.copied = text;
    button.textContent = t("copied");
    setTimeout(() => (button.textContent = label), 1400);
  };
  return button;
}

export type Bundle = { game: unknown; levels: unknown[]; assets?: Record<string, string> };
/** The `{ game, levels }` in what somebody pasted: an assistant's whole answer, fences and words round it and all. */
export function bundleIn(pasted: string): Bundle | null {
  const from = pasted.indexOf("{");
  const to = pasted.lastIndexOf("}");
  if (from < 0 || to <= from) return null;
  try {
    const parsed = JSON.parse(pasted.slice(from, to + 1)) as { game?: unknown; levels?: unknown };
    if (typeof parsed.game !== "object" || parsed.game === null || !Array.isArray(parsed.levels)) return null;
    return { game: parsed.game, levels: parsed.levels };
  } catch {
    return null;
  }
}

// The key a maker holds, kept by this browser; `/make#key=…` hands it to another.
const KEY = "mulmogames.key";
export const heldKey = (): string | null => {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
export const holdKey = (key: string): void => {
  try {
    window.localStorage.setItem(KEY, key);
  } catch {
    // A browser that keeps nothing: the link is what there is.
  }
};

export async function api(method: string, path: string, body?: unknown, key?: string | null): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(key ? { authorization: `Bearer ${key}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const answer = (await response.json().catch(() => ({ error: `the site answered ${response.status}` }))) as Record<string, unknown>;
  return { status: response.status, body: answer };
}

/** What is wrong with a game somebody wrote, in the words its author is to be given; empty when it loads. */
export function problemsOf(bundle: Bundle): string[] {
  const told = (error: unknown, where: string): string[] =>
    error instanceof MulmoGameScriptError && error.problems.length > 0
      ? error.problems.map((p) => `${where}${p.path || "(document)"}: ${p.message}`)
      : [`${where}${error instanceof Error ? error.message : String(error)}`];
  try {
    const game = loadGame(bundle.game);
    if (bundle.levels.length === 0) return ["levels: a game needs at least one level"];
    return bundle.levels.flatMap((level, index) => {
      try {
        loadLevel(game, level);
        return [];
      } catch (error) {
        return told(error, `levels[${index}]: `);
      }
    });
  } catch (error) {
    return told(error, "game: ");
  }
}

/**
 * Puts a game somebody wrote on the page. It is checked here whoever checked it before, and no picture is fetched
 * for it — a stranger's game shows its shapes and colours, and asks nothing of any other site.
 */
export function playBundle(container: HTMLElement, bundle: Bundle): Player {
  const game = loadGame(bundle.game);
  const levels = bundle.levels.map((level) => loadLevel(game, level));
  // Retain fetched server-signed assets as local blob URLs for the player's lifetime so long play sessions
  // outlive the short-lived HMAC URLs, while arbitrary external URLs remain blocked.
  const retained: Record<string, string> = {};
  const createdUrls: string[] = [];
  let disposed = false;
  if (bundle.assets && typeof fetch === "function" && typeof URL.createObjectURL === "function") {
    for (const [ref, url] of Object.entries(bundle.assets)) {
      void fetch(url)
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => {
          if (!blob || disposed) return;
          const objectUrl = URL.createObjectURL(blob);
          createdUrls.push(objectUrl);
          retained[ref] = objectUrl;
        })
        .catch(() => undefined);
    }
  }
  const player = mountGame(container, game, levels, 0, (src) => retained[src] ?? bundle.assets?.[src], {});
  const originalDispose = player.dispose.bind(player);
  player.dispose = () => {
    disposed = true;
    for (const objectUrl of createdUrls) URL.revokeObjectURL(objectUrl);
    createdUrls.length = 0;
    originalDispose();
  };
  return player;
}

/** Somebody signed in, as the site answers. */
export type Account = { id: string; handle: string; displayName: string };

/**
 * Who is signed in, and a line of the page for it: a way to sign in with X, or who it is and a way out. On a site
 * that has no signing in (or cannot be asked) there is no line, and nobody is signed in.
 */
export async function account(): Promise<{ user: Account | null; line: HTMLElement | null; needed: boolean }> {
  const answer = await api("GET", "/auth/me").catch(() => null);
  // A site with no signing in that shares nothing says so in the place of the way in: there is nothing to press.
  if (answer?.status === 200 && answer.body.signIn === false && answer.body.sharing === false) {
    const closed = el("p", "sh-hint sh-account", t("sharingClosed"));
    closed.id = "account";
    return { user: null, line: closed, needed: true };
  }
  if (answer?.status !== 200 || answer.body.signIn === false) return { user: null, line: null, needed: false };
  const user = (answer.body.user as Account | null) ?? null;
  const line = el("p", "sh-hint sh-account");
  line.id = "account";
  if (!user) {
    const go = el("a", "sh-button", t("signIn"));
    go.id = "sign-in";
    // Back to this very page afterwards.
    go.href = `/api/auth/x/start?next=${encodeURIComponent(location.pathname + location.search)}`;
    // A site with signing in shares for nobody else.
    line.append(go, " ", t("signInFirst"));
    return { user, line, needed: true };
  }
  // (No handle: theirs went to another account, and signing in again gives them their present one.)
  const who = el(user.handle ? "a" : "span", "", user.handle ? `@${user.handle}` : user.displayName);
  if (who instanceof HTMLAnchorElement) {
    who.href = `https://x.com/${user.handle}`;
    who.target = "_blank";
    who.rel = "noopener";
  }
  const out = el("button", "sh-button sh-quiet", t("signOut"));
  out.id = "sign-out";
  out.onclick = async () => {
    await api("POST", "/auth/logout").catch(() => null);
    location.reload();
  };
  line.append(`${t("signedIn")} `, who, " ", out);
  return { user, line, needed: false };
}
