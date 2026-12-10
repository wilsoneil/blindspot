// The Blindspot rating with its week / month / all-time chart (SPEC.md -> "Progress and
// headline metrics"). Shown on the Settings page; the home page leads with the Blitz gap.

import type { Db } from "@/lib/db";
import { chartSeries } from "@/lib/progress/series";
import { loadFirstAttempts } from "@/lib/training/history";
import { isFullySolved, MIN_RD, replay } from "@/lib/training/rating";
import { CompactTrend } from "./trend-chart";

/** The Blindspot rating and its chart series, replayed from the rated first attempts (Lichess puzzles only). */
export async function loadRatingCard(db: Pick<Db, "from">, userId: string) {
  const rated = (await loadFirstAttempts(db, userId))
    .filter((a) => a.puzzle_id !== null && a.puzzle_rating !== null)
    .map((a) => ({ puzzleRating: a.puzzle_rating!, fullySolved: isFullySolved(a), at: new Date(a.attempted_at).getTime() }));
  const history = replay(rated);
  const points = history.map((h, i) => ({ t: rated[i].at, v: Math.round(h.rating) }));
  return { last: history.at(-1), count: history.length, series: chartSeries(points, Date.now()) };
}

export function RatingCard({ rating }: { rating: Awaited<ReturnType<typeof loadRatingCard>> }) {
  const { last, count, series } = rating;
  if (!last) {
    return (
      <section className="card compact-card">
        <div className="headline-label">Blindspot rating</div>
        <p className="small muted" style={{ margin: "0.25rem 0 0" }}>
          Your rating appears after your first puzzles in Drill, Rush or Survival.
        </p>
      </section>
    );
  }
  // Glicko-2 is unsure of a new rating; say so until it has settled a little.
  const provisional = last.rd > 2 * MIN_RD;
  return (
    <section className="card compact-card">
      <CompactTrend
        title={<>Blindspot rating <span className="muted">· {count.toLocaleString()} puzzle{count === 1 ? "" : "s"}</span></>}
        value={<>{Math.round(last.rating)}{provisional && <span className="small muted" style={{ fontWeight: 400 }}> provisional</span>}</>}
        series={series} label="Blindspot rating"
        footnote="Your rating on puzzles from your weaknesses, solved within the target time. It sets how hard training puzzles are." />
    </section>
  );
}
