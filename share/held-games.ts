// The games whose day the site holds itself (share/held.ts), as the service is given them: the same documents the
// playground plays. Letter Loom's word of the day is chosen here and never sent to a page.
import letterLoom from "../games/letter-loom/game.json" with { type: "json" };
import letterLoom1 from "../games/letter-loom/levels/01.json" with { type: "json" };
import letterLoom2 from "../games/letter-loom/levels/02.json" with { type: "json" };
import letterLoom3 from "../games/letter-loom/levels/03.json" with { type: "json" };
import letterLoom4 from "../games/letter-loom/levels/04.json" with { type: "json" };
import letterLoom5 from "../games/letter-loom/levels/05.json" with { type: "json" };
import letterLoom6 from "../games/letter-loom/levels/06.json" with { type: "json" };
import letterLoom7 from "../games/letter-loom/levels/07.json" with { type: "json" };
import letterLoom8 from "../games/letter-loom/levels/08.json" with { type: "json" };
import letterLoom9 from "../games/letter-loom/levels/09.json" with { type: "json" };
import letterLoom10 from "../games/letter-loom/levels/10.json" with { type: "json" };
import letterLoom11 from "../games/letter-loom/levels/11.json" with { type: "json" };
import letterLoom12 from "../games/letter-loom/levels/12.json" with { type: "json" };
import letterLoom13 from "../games/letter-loom/levels/13.json" with { type: "json" };
import letterLoom14 from "../games/letter-loom/levels/14.json" with { type: "json" };
import letterLoom15 from "../games/letter-loom/levels/15.json" with { type: "json" };
import letterLoom16 from "../games/letter-loom/levels/16.json" with { type: "json" };
import letterLoom17 from "../games/letter-loom/levels/17.json" with { type: "json" };
import letterLoom18 from "../games/letter-loom/levels/18.json" with { type: "json" };
import letterLoom19 from "../games/letter-loom/levels/19.json" with { type: "json" };
import letterLoom20 from "../games/letter-loom/levels/20.json" with { type: "json" };
import letterLoom21 from "../games/letter-loom/levels/21.json" with { type: "json" };
import letterLoom22 from "../games/letter-loom/levels/22.json" with { type: "json" };
import letterLoom23 from "../games/letter-loom/levels/23.json" with { type: "json" };
import letterLoom24 from "../games/letter-loom/levels/24.json" with { type: "json" };
import type { Bundle } from "./replay.ts";

export const heldGames: Record<string, Bundle> = {
  "letter-loom": {
    game: letterLoom,
    levels: [
      letterLoom1,
      letterLoom2,
      letterLoom3,
      letterLoom4,
      letterLoom5,
      letterLoom6,
      letterLoom7,
      letterLoom8,
      letterLoom9,
      letterLoom10,
      letterLoom11,
      letterLoom12,
      letterLoom13,
      letterLoom14,
      letterLoom15,
      letterLoom16,
      letterLoom17,
      letterLoom18,
      letterLoom19,
      letterLoom20,
      letterLoom21,
      letterLoom22,
      letterLoom23,
      letterLoom24,
    ],
  },
};
