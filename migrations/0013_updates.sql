-- A work can be updated in place: the same address, likes and comments, with new documents (share/api.ts).

-- When its documents were last replaced; NULL for a work as it was first shared.
ALTER TABLE game_stats ADD COLUMN updated_at TEXT;
-- 1: a keeper had picked it and its maker updated it since, which took the pick away — it waits to be looked at
-- again. 0 once a keeper picks it again.
ALTER TABLE game_stats ADD COLUMN repick INTEGER NOT NULL DEFAULT 0;
