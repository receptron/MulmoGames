import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../src/language.ts";
import { SHELL_WORDS, type ShellWords } from "../src/shell-words.ts";

// Each word of the shell, said with arguments a caller gives, beside the English that src/player.ts said before it had
// a dictionary: pages, browser tests and players read that English, so it must not move.
const SAYINGS: [keyof ShellWords, (words: ShellWords) => string, string][] = [
  ["back", (w) => w.back, "Back to the games"],
  ["howToPlay", (w) => w.howToPlay, "How to play"],
  ["best", (w) => w.best, "Best"],
  ["levelComplete", (w) => w.levelComplete, "Level complete"],
  ["gameOver", (w) => w.gameOver, "Game over"],
  ["tryAgain", (w) => w.tryAgain, "Try again"],
  ["bestNow", (w) => w.bestNow(true, true), "Today's new best"],
  ["bestNow", (w) => w.bestNow(true, false), "Today's best"],
  ["bestNow", (w) => w.bestNow(false, true), "New best"],
  ["bestNow", (w) => w.bestNow(false, false), "Best"],
  ["shareResult", (w) => w.shareResult, "Share result"],
  ["copied", (w) => w.copied, "Copied"],
  ["nextLevel", (w) => w.nextLevel, "Next level"],
  ["playAgain", (w) => w.playAgain, "Play again"],
  ["onePlayADay", (w) => w.onePlayADay, "One play a day — tomorrow's is another."],
  ["undoLastMove", (w) => w.undoLastMove, "Undo last move"],
  ["recordingClear", (w) => w.recordingClear, "Recording today's clear…"],
  ["signInToEarn", (w) => w.signInToEarn, "Sign in with X to earn +1 pt"],
  ["pointsEarned", (w) => w.pointsEarned(2, 7), "+2 pt (7 in all)"],
  ["clearedToday", (w) => w.clearedToday(7), "Cleared today (7 pt in all)"],
  ["yourName", (w) => w.yourName, "Your name"],
  ["yourNameOnBoard", (w) => w.yourNameOnBoard, "Your name on the board"],
  ["postScore", (w) => w.postScore, "Post score"],
  ["target", (w) => w.target(120), "Today's target: more than 120"],
  ["orSignIn", (w) => w.orSignIn, "or sign in with X"],
  ["signIn", (w) => w.signIn, "Sign in with X"],
  ["signInToPost", (w) => w.signInToPost, "Sign in to put your scores on the board:"],
  ["checkingPlay", (w) => w.checkingPlay, "Checking your play…"],
  ["boardUnreachable", (w) => w.boardUnreachable, "The board could not be reached."],
  ["siteUnreachable", (w) => w.siteUnreachable, "The site could not be reached."],
  ["putOnBoard", (w) => w.putOnBoard, "Put your score on the board:"],
  ["place", (w) => w.place("today", 3, 40), "#3 of 40 today"],
  ["place", (w) => w.place("all", 12, 400), "#12 of 400 all time"],
  ["boardTitle", (w) => w.boardTitle(true), "Today's board"],
  ["boardTitle", (w) => w.boardTitle(false), "All-time board"],
  ["signOut", (w) => w.signOut, "Sign out"],
  ["signOutAgain", (w) => w.signOutAgain, "Sign out (try again)"],
  ["dailyName", (w) => w.dailyName(8), "Daily #8"],
  ["dailyName", (w) => w.dailyName("–"), "Daily #–"],
  ["undo", (w) => w.undo(true), "Undo"],
  ["undo", (w) => w.undo(false), "Undo (Z)"],
  ["restart", (w) => w.restart(true), "Restart"],
  ["restart", (w) => w.restart(false), "Restart (R)"],
  ["sound", (w) => w.sound(true), "Sound off"],
  ["sound", (w) => w.sound(false), "Sound on"],
  ["loadingModel", (w) => w.loadingModel(42), "Loading model… 42%"],
  ["generatingVoices", (w) => w.generatingVoices(3, 9, " (GPU)"), "Generating voices… 3/9 (GPU)"],
  ["voiceFell", (w) => w.voiceFell, "Voice turned off: it stopped this page last time. Tap 🗣 to try again."],
  ["voiceOff", (w) => w.voiceOff, "Voice off"],
  ["voiceGettingReady", (w) => w.voiceGettingReady(42), "Voice: getting ready (42%)"],
  ["voiceUnavailable", (w) => w.voiceUnavailable, "Voice: not available here"],
  ["voiceOn", (w) => w.voiceOn, "Voice on"],
  ["auto", (w) => w.auto, "Auto"],
  ["autoTitle", (w) => w.autoTitle(true), "Reading on by itself: on"],
  ["autoTitle", (w) => w.autoTitle(false), "Read on by itself after each line"],
  ["daily", (w) => w.daily, "Daily"],
  ["dailySignIn", (w) => w.dailySignIn, "Daily: sign in"],
  ["heldSignInTitle", (w) => w.heldSignInTitle, "Today's, the same for everyone, is played signed in: one play a day"],
  ["heldOnTitle", (w) => w.heldOnTitle("Daily #8"), "Daily #8: today's, the same for everyone, played once. Press for a free play."],
  ["heldOffTitle", (w) => w.heldOffTitle, "Today's, the same for everyone: one play a day"],
  ["dailyOnTitle", (w) => w.dailyOnTitle("Daily #8"), "Daily #8: today's board, the same for everyone. Press for a free play."],
  ["dailyOffTitle", (w) => w.dailyOffTitle, "Today's board, the same for everyone"],
  ["dailyOnLabel", (w) => w.dailyOnLabel("Daily #8"), "Daily #8, on"],
  ["dailyOffLabel", (w) => w.dailyOffLabel, "Daily board, off"],
  ["picturesLost", (w) => w.picturesLost(1), "A picture could not be loaded."],
  ["picturesLost", (w) => w.picturesLost(3), "3 pictures could not be loaded."],
  ["dayPoints", (w) => w.dayPoints(1, 5), "+1 point — 5 in all"],
  ["dayPoints", (w) => w.dayPoints(2, 5), "+2 points — 5 in all"],
];

const JAPANESE = /[぀-ヿ一-鿿]/;

describe("the shell's English is what it always said", () => {
  it.each(SAYINGS)("%s", (_key, say, before) => expect(say(SHELL_WORDS.en)).toBe(before));
});

describe("every language says every word", () => {
  it("these sayings reach every word", () => expect([...new Set(SAYINGS.map(([key]) => key))].sort()).toEqual(Object.keys(SHELL_WORDS.en).sort()));

  it.each(LANGUAGES)("%s has the same words as English", (language) =>
    expect(Object.keys(SHELL_WORDS[language]).sort()).toEqual(Object.keys(SHELL_WORDS.en).sort()),
  );

  it.each(SAYINGS)("Japanese says %s in Japanese", (_key, say) => expect(say(SHELL_WORDS.ja)).toMatch(JAPANESE));

  it("Japanese keeps the numbers and names it is given", () => {
    const ja = SHELL_WORDS.ja;
    expect(ja.pointsEarned(2, 7)).toMatch(/\+2 pt.*7/);
    expect(ja.place("today", 3, 40)).toMatch(/40.*3/);
    expect(ja.dailyName(8)).toContain("#8");
    expect(ja.target(120)).toContain("120");
    expect(ja.generatingVoices(3, 9, " (GPU)")).toContain("3/9 (GPU)");
    expect(ja.heldOnTitle("デイリー #8")).toContain("デイリー #8");
    expect(ja.dailyOnTitle("デイリー #8")).toContain("デイリー #8");
    expect(ja.dailyOnLabel("デイリー #8")).toContain("デイリー #8");
  });
});
