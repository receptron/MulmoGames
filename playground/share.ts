// What the pages about shared games have in common: their words in two languages, the service they ask, the key a
// maker holds, and how a game somebody wrote is put on the page.
import { loadGame, loadLevel, MulmoGameScriptError } from "../src/index.ts";
import { mountGame, type Player } from "../src/player.ts";
import { language } from "./language.ts";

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
    moreBy: "More by {who}",
    said: "name as given",
    userMade: "Made by a user of MulmoGames, not by MulmoGames.",
    from: "made from",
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
    more: "More",
    startNovel: "Make a sound novel with ChatGPT",
    startRpg: "Make a role-playing game with ChatGPT",
    startGame: "Make a game with ChatGPT",
    startLead:
      "All it takes is a ChatGPT account. You say what you want; ChatGPT writes it, paints its pictures, shows it to you in the conversation, and shares it under your X name at an address of its own.",
    kindNovel: "Sound novel",
    kindRpg: "Role-playing game",
    kindGame: "Any game",
    startStep1: "Copy this address",
    startStep2: "Add it to ChatGPT as a connector",
    startStep2Hint:
      "In ChatGPT on a computer: Settings → Connectors → add a custom connector, and paste the address (it may ask you to turn on Developer mode first). You are asked to sign in with X: that is how what you make is shared under your name. Once added, the connector is there in ChatGPT on your phone too.",
    startStep3: "Say what you want",
    startStep3Hint: "In a new conversation with the connector turned on. Change the words to your own idea.",
    askNovel:
      "With MulmoGames, make a sound novel: a lighthouse keeper finds a letter in a bottle, and must choose whether to answer it. Show me the story in words first; make it when I say it is fine, and share it when I say so.",
    askRpg:
      "With MulmoGames, make a small role-playing game: a village whose well has run dry, a cave in the hills, and something living in it. Show it to me when it is ready, and share it when I say so.",
    askGame: "With MulmoGames, make a small puzzle game: a keeper lights lanterns in a cellar. Show it to me when it is ready, and share it when I say so.",
    copyAddress: "Copy the address",
    copyAsk: "Copy these words",
    openChatGPT: "Open ChatGPT",
    onPhone: "On a phone? The connector is added on a computer. Send yourself this page:",
    sendPage: "Send this page",
    copyPage: "Copy the link to this page",
    byHand: "With any other assistant: copy a request, paste its answer",
    topSignIn: "Sign in",
    myWorks: "My works",
    isNovel: "Sound novel",
    isRpg: "RPG",
    isGame: "Game",
    newsCount: "{n} new",
    makerOnX: "Profile on X",
    makerNone: "No work is shown here yet.",
    makerNobody: "Nobody here has that name.",
    makerWorks: "Works",
    mineLead: "Every work you share is on this page from the start, where anybody can find it. Take one off with its button: its address goes on working.",
    mineNone: "You have not shared a work yet.",
    updatedOn: "Updated {date}",
    sameTitle: "{count} works with this title, in the order they were shared",
    orderOf: "{n} of {count}",
    shownOn: "On my page",
    shownOff: "Not on my page",
    showIt: "Show on my page",
    hideIt: "Take off my page",
    shownNow: "It is on your page now.",
    hiddenNow: "It is off your page. Its address still works.",
    newsLine: "New since you last looked — likes: {likes}, comments: {comments}",
    likedTitle: "Works you liked",
    keeperPages: "Keeper's pages",
    listNovels: "Sound Novels",
    listRpgs: "RPGs",
    listLeadNovel: "Stories people made here, chosen by the site's keepers — each read aloud, with pictures and music.",
    listLeadRpg: "Small role-playing games people made here, chosen by the site's keepers.",
    listPicks: "Chosen",
    listNone: "Nothing has been chosen yet. Yours could be the first.",
    listMakeLead: "With a ChatGPT account you can make one too: say what it is about, and it is written, drawn and voiced for you.",
    makeAnother: "Make one with ChatGPT",
    makeYours: "Make your own with ChatGPT",
    makeYoursShort: "Make your own",
    shareOnX: "Share on X",
    shareWords: "{title} — {by} #MulmoGames",
    shareWordsNoMaker: "{title} #MulmoGames",
    ended: "You reached the end.",
    endedAsk: "Did you enjoy it? Tell its maker — and you can make one too: all it takes is a ChatGPT account.",
    readFirst: "Read it to the end to like it or comment.",
    playFirst: "Play it for a while to like it or comment.",
    likeIn: "Your like is in. Thank you for reading to the end.",
    likeSignIn: "Signing in with X comes first: you come straight back here.",
    remixThis: "Change this one",
    foldAway: "Close",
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
    moreBy: "{who} のほかの作品",
    said: "自己申告の名前",
    userMade: "MulmoGames の利用者が作成したゲームです。MulmoGames が作ったものではありません。",
    from: "元の作品:",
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
    more: "その他",
    startNovel: "ChatGPT でサウンドノベルを作る",
    startRpg: "ChatGPT で RPG を作る",
    startGame: "ChatGPT でゲームを作る",
    startLead:
      "必要なのは ChatGPT のアカウントだけです。作りたいものを伝えると、ChatGPT が書き、絵を描き、会話の中で見せて、あなたの X の名前で専用のアドレスに共有します。",
    kindNovel: "サウンドノベル",
    kindRpg: "RPG",
    kindGame: "その他のゲーム",
    startStep1: "このアドレスをコピーする",
    startStep2: "ChatGPT にコネクタとして追加する",
    startStep2Hint:
      "パソコンの ChatGPT で、設定 → コネクタ → カスタムコネクタを追加し、アドレスを貼ります（先に開発者モードをオンにするよう求められることがあります）。途中で X でのログインを求められます。作った作品があなたの名前で共有されるためです。一度追加すれば、スマートフォンの ChatGPT でも使えます。",
    startStep3: "作りたいものを伝える",
    startStep3Hint: "コネクタをオンにした新しい会話で。文面は自分のアイデアに書き換えてください。",
    askNovel:
      "MulmoGames でサウンドノベルを作ってください。灯台守が瓶に入った手紙を見つけ、返事を書くかどうか迷う話です。まず文章だけの下書きを見せてください。私がよいと言ったら作り、共有は私が言ってからにしてください。",
    askRpg:
      "MulmoGames で小さな RPG を作ってください。井戸が涸れた村と、丘の洞窟と、そこに棲む何かの話です。できたら見せてください。共有は私が言ってからにしてください。",
    askGame:
      "MulmoGames で小さなパズルゲームを作ってください。番人が地下室のランタンに火を灯します。できたら見せてください。共有は私が言ってからにしてください。",
    copyAddress: "アドレスをコピー",
    copyAsk: "この文面をコピー",
    openChatGPT: "ChatGPT を開く",
    onPhone: "スマートフォンですか？コネクタの追加はパソコンで行います。このページを自分に送っておけます:",
    sendPage: "このページを送る",
    copyPage: "このページのリンクをコピー",
    byHand: "ほかのアシスタントで作る: 依頼文をコピーして、返事を貼る",
    topSignIn: "ログイン",
    myWorks: "自分の作品",
    isNovel: "サウンドノベル",
    isRpg: "RPG",
    isGame: "ゲーム",
    newsCount: "新着 {n}",
    makerOnX: "X のプロフィール",
    makerNone: "公開されている作品はまだありません。",
    makerNobody: "その名前の人はいません。",
    makerWorks: "作品",
    mineLead: "共有した作品は、はじめからこのページに並び、誰でも見つけられます。外したい作品はボタンで外せます。外してもアドレスはそのまま使えます。",
    mineNone: "まだ作品をシェアしていません。",
    updatedOn: "{date} 更新",
    sameTitle: "同じタイトルの作品が {count} つ（共有した順）",
    orderOf: "{count} 作中 {n} 作目",
    shownOn: "ページに載せている",
    shownOff: "載せていない",
    showIt: "自分のページに載せる",
    hideIt: "自分のページから外す",
    shownNow: "あなたのページに載せました。",
    hiddenNow: "ページから外しました。アドレスはそのまま使えます。",
    newsLine: "前回見てから: いいね {likes}、コメント {comments}",
    likedTitle: "いいねした作品",
    keeperPages: "運営のページ",
    listNovels: "サウンドノベル",
    listRpgs: "RPG",
    listLeadNovel: "ここで作られた物語から、運営が選んだものです。どれも絵と音楽があり、声で読まれます。",
    listLeadRpg: "ここで作られた小さな RPG から、運営が選んだものです。",
    listPicks: "おすすめ",
    listNone: "まだ選ばれた作品はありません。あなたの作品が最初になるかもしれません。",
    listMakeLead: "ChatGPT のアカウントがあれば、あなたも作れます。どんな話かを伝えると、文も絵も声もできあがります。",
    makeAnother: "ChatGPT で作る",
    makeYours: "ChatGPT で自分でも作る",
    makeYoursShort: "自分でも作る",
    shareOnX: "X でシェア",
    shareWords: "{title} — {by} #MulmoGames",
    shareWordsNoMaker: "{title} #MulmoGames",
    ended: "最後まで到達しました。",
    endedAsk: "楽しめましたか？作者に伝えましょう。ChatGPT のアカウントがあれば、あなたも作れます。",
    readFirst: "いいねとコメントは、最後まで読んだ人ができます。",
    playFirst: "いいねとコメントは、しばらく遊んだ人ができます。",
    likeIn: "いいねしました。最後まで読んでくれてありがとう。",
    likeSignIn: "先に X でログインします。終わるとここへ戻ります。",
    remixThis: "この作品を変える",
    foldAway: "閉じる",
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
  const player = mountGame(container, game, levels, 0, (src) => retained[src] ?? bundle.assets?.[src], { language: language() });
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
