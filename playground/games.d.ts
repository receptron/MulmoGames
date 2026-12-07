// What `virtual:games` gives (playground/games-plugin.ts makes it for each build).
declare module "virtual:games" {
  /** A game's document, its levels in order, and the address the build gave each of its pictures (by `assets/<file>`). */
  export const games: { doc: unknown; levels: unknown[]; assets: Record<string, string> }[];
}
