import { describe, expect, it } from "vitest";
import { loadFirstAttempts } from "../src/lib/training/history";
import { fakeDb } from "./fake-db";

const row = (id: number, o: Record<string, unknown> = {}) => ({
  id, user_id: "u1", puzzle_id: `p${id}`, mistake_id: null, labels: ["fork"], puzzle_rating: 1500, first_attempt: true,
  correct: true, solve_ms: 5000, target_ms: 15000, attempted_at: "2026-12-01T10:00:00Z", ...o,
});

/** A fake database that also answers rpc(), as Supabase does for the first_attempts() function. */
function withRpc(tables: Record<string, Record<string, unknown>[]>, answer: { data: unknown; error: { code?: string; message: string } | null }) {
  const { db, log } = fakeDb(tables);
  const calls: unknown[] = [];
  const rpc = (name: string, args: unknown) => { calls.push([name, args]); return Promise.resolve(answer); };
  return { db: Object.assign(db, { rpc }), calls, log };
}

describe("loadFirstAttempts", () => {
  it("reads everything in one call when migration 0010 is applied", async () => {
    const all = [{ ...row(1), subtlety: null }, { ...row(2, { puzzle_id: null, mistake_id: 9, puzzle_rating: null }), subtlety: 0.4 }];
    const { db, calls, log } = withRpc({ puzzle_attempts: [] }, { data: all, error: null });
    expect(await loadFirstAttempts(db, "u1")).toEqual(all);
    expect(calls).toEqual([["first_attempts", { p_user_id: "u1" }]]);
    expect(log).toHaveLength(0); // no paged reads
  });

  it("falls back to the paged read, first attempts only and oldest first, before the migration", async () => {
    const tables = { puzzle_attempts: [row(3), row(1), row(2, { first_attempt: false }), row(4, { user_id: "u2" })] };
    const { db } = withRpc(tables, { data: null, error: { code: "PGRST202", message: "Could not find the function public.first_attempts" } });
    expect((await loadFirstAttempts(db, "u1")).map((a) => a.id)).toEqual([1, 3]);
    // Without rpc at all (the plain fake database), the same.
    expect((await loadFirstAttempts(fakeDb(tables).db, "u1")).map((a) => a.id)).toEqual([1, 3]);
  });

  it("stops with a clear error for any other failure", async () => {
    const { db } = withRpc({ puzzle_attempts: [] }, { data: null, error: { code: "57014", message: "statement timeout" } });
    await expect(loadFirstAttempts(db, "u1")).rejects.toThrow("Could not read attempts: statement timeout");
  });
});
