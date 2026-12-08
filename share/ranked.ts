// The games the site keeps boards of scores of, as the service is given them: the same documents the playground
// plays. A game is here once its competing is in good order (LEADERBOARD_PLAN.md); the page offers a board for
// exactly these. tests/featured.test.ts holds every level on disk to be here.
import groveDoubles from "../games/grove-doubles/game.json" with { type: "json" };
import groveDoubles1 from "../games/grove-doubles/levels/01.json" with { type: "json" };
import lanternKeeper from "../games/lantern-keeper/game.json" with { type: "json" };
import lanternKeeper1 from "../games/lantern-keeper/levels/01.json" with { type: "json" };
import lanternKeeper2 from "../games/lantern-keeper/levels/02.json" with { type: "json" };
import lanternKeeper3 from "../games/lantern-keeper/levels/03.json" with { type: "json" };
import lanternKeeper4 from "../games/lantern-keeper/levels/04.json" with { type: "json" };
import lanternKeeper5 from "../games/lantern-keeper/levels/05.json" with { type: "json" };
import lanternKeeper6 from "../games/lantern-keeper/levels/06.json" with { type: "json" };
import lanternKeeper7 from "../games/lantern-keeper/levels/07.json" with { type: "json" };
import lanternKeeper8 from "../games/lantern-keeper/levels/08.json" with { type: "json" };
import lanternKeeper9 from "../games/lantern-keeper/levels/09.json" with { type: "json" };
import lanternKeeper10 from "../games/lantern-keeper/levels/10.json" with { type: "json" };
import lanternKeeper11 from "../games/lantern-keeper/levels/11.json" with { type: "json" };
import lanternKeeper12 from "../games/lantern-keeper/levels/12.json" with { type: "json" };
import lanternKeeper13 from "../games/lantern-keeper/levels/13.json" with { type: "json" };
import lanternKeeper14 from "../games/lantern-keeper/levels/14.json" with { type: "json" };
import lanternKeeper15 from "../games/lantern-keeper/levels/15.json" with { type: "json" };
import lanternKeeper16 from "../games/lantern-keeper/levels/16.json" with { type: "json" };
import lanternKeeper17 from "../games/lantern-keeper/levels/17.json" with { type: "json" };
import lanternKeeper18 from "../games/lantern-keeper/levels/18.json" with { type: "json" };
import lanternKeeper19 from "../games/lantern-keeper/levels/19.json" with { type: "json" };
import lanternKeeper20 from "../games/lantern-keeper/levels/20.json" with { type: "json" };
import mosaicDrop from "../games/mosaic-drop/game.json" with { type: "json" };
import mosaicDrop1 from "../games/mosaic-drop/levels/01.json" with { type: "json" };
import mosaicDrop2 from "../games/mosaic-drop/levels/02.json" with { type: "json" };
import mosaicDrop3 from "../games/mosaic-drop/levels/03.json" with { type: "json" };
import mosaicDrop4 from "../games/mosaic-drop/levels/04.json" with { type: "json" };
import mosaicDrop5 from "../games/mosaic-drop/levels/05.json" with { type: "json" };
import mosaicDrop6 from "../games/mosaic-drop/levels/06.json" with { type: "json" };
import mosaicDrop7 from "../games/mosaic-drop/levels/07.json" with { type: "json" };
import mosaicDrop8 from "../games/mosaic-drop/levels/08.json" with { type: "json" };
import mosaicDrop9 from "../games/mosaic-drop/levels/09.json" with { type: "json" };
import mosaicDrop10 from "../games/mosaic-drop/levels/10.json" with { type: "json" };
import mosaicDrop11 from "../games/mosaic-drop/levels/11.json" with { type: "json" };
import mosaicDrop12 from "../games/mosaic-drop/levels/12.json" with { type: "json" };
import mosaicDrop13 from "../games/mosaic-drop/levels/13.json" with { type: "json" };
import mosaicDrop14 from "../games/mosaic-drop/levels/14.json" with { type: "json" };
import mosaicDrop15 from "../games/mosaic-drop/levels/15.json" with { type: "json" };
import mosaicDrop16 from "../games/mosaic-drop/levels/16.json" with { type: "json" };
import mosaicDrop17 from "../games/mosaic-drop/levels/17.json" with { type: "json" };
import mosaicDrop18 from "../games/mosaic-drop/levels/18.json" with { type: "json" };
import mosaicDrop19 from "../games/mosaic-drop/levels/19.json" with { type: "json" };
import mosaicDrop20 from "../games/mosaic-drop/levels/20.json" with { type: "json" };
import mosaicDrop21 from "../games/mosaic-drop/levels/21.json" with { type: "json" };
import mosaicDrop22 from "../games/mosaic-drop/levels/22.json" with { type: "json" };
import mosaicDrop23 from "../games/mosaic-drop/levels/23.json" with { type: "json" };
import mosaicDrop24 from "../games/mosaic-drop/levels/24.json" with { type: "json" };
import mosaicDrop25 from "../games/mosaic-drop/levels/25.json" with { type: "json" };
import mosaicDrop26 from "../games/mosaic-drop/levels/26.json" with { type: "json" };
import mosaicDrop27 from "../games/mosaic-drop/levels/27.json" with { type: "json" };
import mosaicDrop28 from "../games/mosaic-drop/levels/28.json" with { type: "json" };
import mosaicDrop29 from "../games/mosaic-drop/levels/29.json" with { type: "json" };
import mosaicDrop30 from "../games/mosaic-drop/levels/30.json" with { type: "json" };
import pebblePop from "../games/pebble-pop/game.json" with { type: "json" };
import pebblePop1 from "../games/pebble-pop/levels/01.json" with { type: "json" };
import pebblePop2 from "../games/pebble-pop/levels/02.json" with { type: "json" };
import pebblePop3 from "../games/pebble-pop/levels/03.json" with { type: "json" };
import pebblePop4 from "../games/pebble-pop/levels/04.json" with { type: "json" };
import pebblePop5 from "../games/pebble-pop/levels/05.json" with { type: "json" };
import type { Bundle } from "./replay.ts";

export const ranked: Record<string, Bundle> = {
  "grove-doubles": { game: groveDoubles, levels: [groveDoubles1] },
  "lantern-keeper": {
    game: lanternKeeper,
    levels: [
      lanternKeeper1,
      lanternKeeper2,
      lanternKeeper3,
      lanternKeeper4,
      lanternKeeper5,
      lanternKeeper6,
      lanternKeeper7,
      lanternKeeper8,
      lanternKeeper9,
      lanternKeeper10,
      lanternKeeper11,
      lanternKeeper12,
      lanternKeeper13,
      lanternKeeper14,
      lanternKeeper15,
      lanternKeeper16,
      lanternKeeper17,
      lanternKeeper18,
      lanternKeeper19,
      lanternKeeper20,
    ],
  },
  "mosaic-drop": {
    game: mosaicDrop,
    levels: [
      mosaicDrop1,
      mosaicDrop2,
      mosaicDrop3,
      mosaicDrop4,
      mosaicDrop5,
      mosaicDrop6,
      mosaicDrop7,
      mosaicDrop8,
      mosaicDrop9,
      mosaicDrop10,
      mosaicDrop11,
      mosaicDrop12,
      mosaicDrop13,
      mosaicDrop14,
      mosaicDrop15,
      mosaicDrop16,
      mosaicDrop17,
      mosaicDrop18,
      mosaicDrop19,
      mosaicDrop20,
      mosaicDrop21,
      mosaicDrop22,
      mosaicDrop23,
      mosaicDrop24,
      mosaicDrop25,
      mosaicDrop26,
      mosaicDrop27,
      mosaicDrop28,
      mosaicDrop29,
      mosaicDrop30,
    ],
  },
  "pebble-pop": { game: pebblePop, levels: [pebblePop1, pebblePop2, pebblePop3, pebblePop4, pebblePop5] },
};
