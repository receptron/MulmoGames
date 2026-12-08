// The boards' database for a test: SQLite as Node has it, behind the few calls of D1 the service uses, with the
// tables of migrations/ made in it.
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Database, Statement } from "../share/leaderboard.ts";

export function database(): Database & { raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  const folder = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(folder).sort()) raw.exec(readFileSync(new URL(name, folder), "utf8"));
  // Values are plain `?`s: the SQLite of the oldest Node the tests run on takes none by number (`?3`), and this says
  // so on every Node, not on that one alone.
  const plain = (sql: string): string => {
    if (/\?\d/.test(sql)) throw new Error(`a value named by number reached the database: ${sql.slice(0, 80)}`);
    return sql;
  };
  const statement = (given: string, values: unknown[], sql = plain(given)): Statement => ({
    bind: (...next) => statement(sql, next),
    first: async <T>() => (raw.prepare(sql).get(...(values as never[])) ?? null) as T | null,
    all: async <T>() => ({ results: raw.prepare(sql).all(...(values as never[])) as T[] }),
    run: async () => raw.prepare(sql).run(...(values as never[])),
  });
  return { raw, prepare: (sql) => statement(sql, []) };
}
