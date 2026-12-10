// The user's first attempts (puzzles and own-game positions), oldest first, in one database
// call. Ratings, theme ratings, the "already seen" lists and the profile's puzzle scores are
// all worked out from these, so they used to be read 1,000 rows at a time, one request after
// another, which slowed every page as attempts piled up. The first_attempts() function
// (migration 0010) returns them all as one JSON value; until it exists, the old paged read
// is used instead.

import type { Db } from "../db";
import { readAll } from "../read-all";

export interface FirstAttemptRow {
  id: number;
  puzzle_id: string | null;
  mistake_id: number | null;
  labels: string[];
  /** Lichess rating at the time; null for an own-game position. */
  puzzle_rating: number | null;
  correct: boolean;
  solve_ms: number;
  target_ms: number;
  attempted_at: string;
  /** The own-game position's subtlety (null for puzzles, or not yet worked out). */
  subtlety: number | null;
}

type PagedRow = Omit<FirstAttemptRow, "subtlety"> & { mistakes: { subtlety: number | null } | null };

/** "Function not found" from PostgREST: migration 0010 hasn't been applied yet. */
const isMissingFunction = (e: { code?: string; message: string }) =>
  e.code === "PGRST202" || /first_attempts/.test(e.message) && /find|exist/i.test(e.message);

/**
 * Every first attempt, oldest first. Every attempted puzzle or position has exactly one first
 * attempt (attempts.ts marks the earliest), so these also give the full "already attempted" sets.
 */
export async function loadFirstAttempts(db: Pick<Db, "from">, userId: string): Promise<FirstAttemptRow[]> {
  const rpc = (db as Partial<Pick<Db, "rpc">>).rpc;
  if (rpc) {
    const { data, error } = await rpc.call(db, "first_attempts", { p_user_id: userId });
    if (!error) return (data ?? []) as FirstAttemptRow[];
    if (!isMissingFunction(error)) throw new Error(`Could not read attempts: ${error.message}`);
  }
  const rows = await readAll<PagedRow>((from, to) =>
    db.from("puzzle_attempts")
      .select("id, puzzle_id, mistake_id, labels, puzzle_rating, correct, solve_ms, target_ms, attempted_at, mistakes(subtlety)")
      .eq("user_id", userId).eq("first_attempt", true)
      .order("id").range(from, to), "read attempts");
  return rows.map(({ mistakes, ...r }) => ({ ...r, subtlety: mistakes?.subtlety ?? null }));
}

