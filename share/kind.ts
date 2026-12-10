// What kind of work a game is, by what its documents hold: the makers' templates keep a story, or maps and foes, in
// `data`. Read by the page that plays a work (which maker to send somebody to) and by the service (a maker's page).
export type Kind = "novel" | "rpg" | "game";

export function kindOf(game: unknown): Kind {
  const data = (game as { data?: Record<string, unknown> } | null)?.data;
  if (data && typeof data.story === "object" && data.story !== null) return "novel";
  if (data && typeof data.maps === "object" && data.maps !== null && typeof data.foes === "object" && data.foes !== null) return "rpg";
  return "game";
}
