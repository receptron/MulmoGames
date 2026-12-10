-- A work is on its maker's page from the start, and its maker takes it off (PLAY_MAKE_SHARE_PLAN.md, decision
-- changed 2026-12-10): a work's page names its maker with a link to their page, which showed nothing.

-- Every work written down so far. 0 was how each began, a day before this, so nearly none was a choice — and one
-- that was is on its maker's page again, to be taken off there. (A row is written with 1 from now on: `stand`.)
UPDATE game_stats SET shown = 1 WHERE shown = 0;
