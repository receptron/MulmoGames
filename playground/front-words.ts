// The words of the front page and of its day held by the site, in each language the pages speak. Games' own titles and
// descriptions are theirs.
import type { Language } from "../src/language.ts";

type BySlug = Record<string, string>;
const EN_SUBTITLES: BySlug = {
  "letter-loom": "Word of the day · 1 attempt",
  "pebble-pop": "Beat today's target score",
  "lantern-keeper": "Today's lantern puzzle",
  "mosaic-drop": "Today's mosaic puzzle",
};
const JA_SUBTITLES: BySlug = {
  "letter-loom": "今日の単語 · 挑戦は 1 回",
  "pebble-pop": "今日の目標スコアを超える",
  "lantern-keeper": "今日のランタンパズル",
  "mosaic-drop": "今日のモザイクパズル",
};

const EN = {
  tagline: "Games written as data, played by one engine.",
  makeYourOwn: "Make your own",
  source: "Source on GitHub",
  todaysChallenges: "Today's Challenges",
  scoreChallenge: "Score Challenge",
  allGames: "All Games",
  community: "Community",
  madeByPeople: "Made by people",
  soundNovels: "Sound Novels",
  soundNovelsSub: "Stories with pictures, music and a voice — read one, then make your own",
  rpgs: "RPGs",
  rpgsSub: "Small role-playing games — play one, then make your own",
  scriptOfGame: "MulmoGameScript of this game",
  dailySubtitles: EN_SUBTITLES,
  signedIn: "Signed in",
  signIn: "Sign in with X",
  points: (points: number): string => `${points} pt`,
  streakShort: (days: number): string => `🔥 ${days}d`,
  streak: (days: number): string => `🔥 ${days} ${days === 1 ? "day" : "days"}`,
  todayDone: (done: number, of: number): string => `Today: ${done} / ${of}`,
  cleared: "✓ Cleared",
  playToday: "Play today →",
  practice: (levels: number): string => (levels > 1 ? `Practice (${levels} levels)` : "Practice"),
  doublesGoal: "Reach 2048 for +5 pt · High-score board",
  doublesReached: "✓ 2048 Reached (+5 pt)",
  play: "Play →",
  nextDaily: (title: string): string => `Next daily: ${title} →`,
  allDailiesDone: "All daily challenges done · Back to Home",
  backToChallenges: "Back to Today's Challenges",
  levels: (levels: number): string => `${levels} levels`,
  by: (author: string): string => `by ${author}`,
  siteUnreachable: "The site could not be reached.",
  siteRefused: "The site did not take that.",
};

export type FrontWords = typeof EN;

const JA: FrontWords = {
  tagline: "データとして書かれたゲームを、ひとつのエンジンで遊ぶ。",
  makeYourOwn: "自分で作る",
  source: "GitHub のソース",
  todaysChallenges: "今日のチャレンジ",
  scoreChallenge: "スコアチャレンジ",
  allGames: "すべてのゲーム",
  community: "みんなのゲーム",
  madeByPeople: "みんなの作品",
  soundNovels: "サウンドノベル",
  soundNovelsSub: "絵と音楽と声のある物語。読んだら、自分でも作れます",
  rpgs: "RPG",
  rpgsSub: "小さな RPG。遊んだら、自分でも作れます",
  scriptOfGame: "このゲームの MulmoGameScript",
  dailySubtitles: JA_SUBTITLES,
  signedIn: "サインイン中",
  signIn: "X でサインイン",
  points: (points) => `${points} pt`,
  streakShort: (days) => `🔥 ${days} 日`,
  streak: (days) => `🔥 ${days} 日連続`,
  todayDone: (done, of) => `今日：${done} / ${of}`,
  cleared: "✓ クリア済み",
  playToday: "今日の問題に挑戦 →",
  practice: (levels) => (levels > 1 ? `練習（${levels} レベル）` : "練習"),
  doublesGoal: "2048 に届くと +5 pt · ハイスコアランキング",
  doublesReached: "✓ 2048 達成（+5 pt）",
  play: "遊ぶ →",
  nextDaily: (title) => `次のデイリー：${title} →`,
  allDailiesDone: "今日のデイリーはすべて完了 · ホームに戻る",
  backToChallenges: "今日のチャレンジに戻る",
  levels: (levels) => `${levels} レベル`,
  by: (author) => `${author} 作`,
  siteUnreachable: "サイトに接続できませんでした。",
  siteRefused: "サイトがその操作を受け付けませんでした。",
};

export const FRONT_WORDS: Record<Language, FrontWords> = { en: EN, ja: JA };
