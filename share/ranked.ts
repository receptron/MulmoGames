// The games the site keeps boards of scores of, as the service is given them: the same documents the playground
// plays. A game is here once its competing is in good order (LEADERBOARD_PLAN.md); the page offers a board for
// exactly these.
import groveDoubles from "../games/grove-doubles/game.json" with { type: "json" };
import groveDoubles1 from "../games/grove-doubles/levels/01.json" with { type: "json" };
import pebblePop from "../games/pebble-pop/game.json" with { type: "json" };
import pebblePop1 from "../games/pebble-pop/levels/01.json" with { type: "json" };
import pebblePop2 from "../games/pebble-pop/levels/02.json" with { type: "json" };
import pebblePop3 from "../games/pebble-pop/levels/03.json" with { type: "json" };
import pebblePop4 from "../games/pebble-pop/levels/04.json" with { type: "json" };
import pebblePop5 from "../games/pebble-pop/levels/05.json" with { type: "json" };
import type { Bundle } from "./replay.ts";

export const ranked: Record<string, Bundle> = {
  "grove-doubles": { game: groveDoubles, levels: [groveDoubles1] },
  "pebble-pop": { game: pebblePop, levels: [pebblePop1, pebblePop2, pebblePop3, pebblePop4, pebblePop5] },
};
