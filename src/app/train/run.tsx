"use client";

// A Rush or Survival run (SPEC.md -> "Training modes"). Puzzles come one after another;
// a wrong move ends the puzzle and costs a life. Both end when the lives are used up, and
// Rush also when the clock runs out. Every finished puzzle is saved as an attempt.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { attemptRef, type ClientPuzzle } from "@/lib/training/client-puzzle";
import { CHUNK } from "@/lib/training/run";
import type { RunStats } from "@/lib/training/stats";
import { LOAD_TIMEOUT_MS, withTimeout } from "@/lib/with-timeout";
import { moreRunPuzzles, saveAttempt } from "./actions";
import { AnalysisBoard } from "./analysis-board";
import { PuzzleBoard, type PuzzleResult } from "./puzzle-board";

interface Props {
  mode: "rush" | "survival";
  profileKey: string;
  weaknessKeys: string[];
  initial: ClientPuzzle[];
  rushMs: number;
  lives: number;
  /** What the mode is, shown only before the run starts. */
  intro: string;
  /** Past runs of this mode, shown before the run starts. */
  stats: RunStats;
  /** Engine on when an own position is opened on the analysis board afterwards. */
  engineDefault: boolean;
}

type Done = { puzzle: ClientPuzzle; correct: boolean };
const NEXT_DELAY_MS = 600;

export function Run({ mode, profileKey, weaknessKeys, initial, rushMs, lives, intro, stats, engineDefault }: Props) {
  /** An own position opened from the results, on the analysis board. */
  const [reviewing, setReviewing] = useState<ClientPuzzle | null>(null);
  const [phase, setPhase] = useState<"ready" | "playing" | "over">("ready");
  const [queue, setQueue] = useState(initial);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<Done[]>([]);
  const [livesLeft, setLivesLeft] = useState(lives);
  const [now, setNow] = useState(0);
  const [endReason, setEndReason] = useState("");
  // Why the last fetch brought nothing (none left, or it failed); null if it did or is under way.
  const [noMore, setNoMore] = useState<string | null>(null);
  const [deadline, setDeadline] = useState(0);
  const sessionId = useRef<number | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve()); // saves run one after another
  const nextChunk = useRef(Math.ceil(initial.length / CHUNK));
  const fetching = useRef(false);
  const puzzle = queue[index];
  const score = done.filter((d) => d.correct).length;

  const end = useCallback((reason: string) => {
    setPhase("over");
    setEndReason(reason);
  }, []);

  // The Rush clock.
  useEffect(() => {
    if (phase !== "playing" || mode !== "rush") return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= deadline) end("Time's up.");
    }, 200);
    return () => clearInterval(id);
  }, [phase, mode, end, deadline]);

  function start() {
    setDeadline(Date.now() + rushMs);
    setNow(Date.now());
    setPhase("playing");
  }

  async function topUp(currentIndex: number, current: ClientPuzzle[]) {
    if (fetching.current || current.length - currentIndex > 3) return;
    fetching.current = true;
    setNoMore(null);
    try {
      const more = await withTimeout(
        moreRunPuzzles(mode, weaknessKeys, nextChunk.current, current.map((p) => p.id)), LOAD_TIMEOUT_MS);
      if (!more.ok) {
        setNoMore(more.message);
        return;
      }
      const fresh = more.value.filter((p) => !current.some((x) => x.id === p.id));
      nextChunk.current += 2;
      if (fresh.length === 0) setNoMore("You've run out of puzzles for now.");
      else setQueue((q) => [...q, ...fresh.filter((p) => !q.some((x) => x.id === p.id))]);
    } catch {
      setNoMore("Couldn't load more puzzles.");
    } finally {
      fetching.current = false;
    }
  }

  // Ran past the end of the queue and nothing more is coming.
  useEffect(() => {
    if (phase === "playing" && !puzzle && noMore) queueMicrotask(() => end(noMore));
  }, [phase, puzzle, noMore, end]);

  function onFinish(r: PuzzleResult) {
    if (phase !== "playing") return;
    const p = puzzle;
    saving.current = saving.current.then(async () => {
      const saved = await saveAttempt({
        ...attemptRef(p), sessionId: sessionId.current, mode, profileKey,
        solved: r.solved, solveMs: r.solveMs, wrongMoves: r.wrongMoves, revealed: false,
      });
      if (saved.ok) sessionId.current = saved.value.sessionId;
    }).catch(() => {}); // one lost save mustn't stop the later ones
    setDone((d) => [...d, { puzzle: p, correct: r.correct }]);
    let over = false;
    if (!r.correct) {
      const left = livesLeft - 1;
      setLivesLeft(left);
      if (left <= 0) {
        over = true;
        end("Out of lives.");
      }
    }
    if (!over) {
      setTimeout(() => setIndex((i) => i + 1), NEXT_DELAY_MS);
      void topUp(index + 1, queue);
    }
  }

  if (phase === "ready") {
    return (
      <>
        <p className="small muted">{intro}</p>
        {stats.runs > 0 ? (
          <div className="stats run-stats">
            <div className="stat"><div className="stat-value">{stats.best}</div><div className="stat-label">best ever</div></div>
            <div className="stat"><div className="stat-value">{stats.bestThisWeek ?? "–"}</div><div className="stat-label">best this week</div></div>
            <div className="stat"><div className="stat-value">{stats.last}</div><div className="stat-label">last run</div></div>
            <div className="stat"><div className="stat-value">{stats.runs}</div><div className="stat-label">runs played</div></div>
          </div>
        ) : (
          <p className="small muted">Your first {mode === "rush" ? "rush" : "survival run"}: your best scores will show here.</p>
        )}
        <div className="save-bar" style={{ margin: "0.5rem 0 1rem" }}>
          <button type="button" className="button" onClick={start} disabled={!puzzle}>
            {mode === "rush" ? `Start the ${Math.round(rushMs / 60_000)}-minute rush` : "Start"}
          </button>
          {!puzzle && <span className="small muted">No unseen puzzles for your weaknesses right now.</span>}
        </div>
      </>
    );
  }

  if (phase === "over" && reviewing?.position) {
    const pos = reviewing.position;
    return (
      <div style={{ margin: "0.5rem 0 1rem" }}>
        <AnalysisBoard
          fen={reviewing.fen}
          line={pos.accepted.slice(0, 1)}
          orientation={reviewing.fen.split(" ")[1] === "w" ? "white" : "black"}
          startPly={0}
          gameMove={{ uci: pos.playedUci, san: pos.playedSan, refutation: pos.refutation }}
          engineDefault={engineDefault}
        />
        <button type="button" className="button" style={{ marginTop: "0.75rem" }} onClick={() => setReviewing(null)}>
          Back to results
        </button>
      </div>
    );
  }

  if (phase === "over") {
    return (
      <div style={{ margin: "0.5rem 0 1rem" }}>
        <p className="muted" style={{ marginBottom: "0.25rem" }}>
          {endReason}
          {score > 0 && score > (stats.best ?? 0) && <strong className="message-ok"> New best!</strong>}
        </p>
        <div className="stats">
          <div className="stat"><div className="stat-value">{score}</div><div className="stat-label">solved</div></div>
          <div className="stat"><div className="stat-value">{done.length}</div><div className="stat-label">attempted</div></div>
        </div>
        {done.length > 0 && (
          <ol className="run-results small">
            {done.map((d) => (
              <li key={d.puzzle.id}>
                <span className={d.correct ? "check" : "cross"}>{d.correct ? "✓" : "✗"}</span>{" "}
                {d.puzzle.position ? (
                  <span>
                    <button type="button" className="link-button inline-link" onClick={() => setReviewing(d.puzzle)}>Your game: {d.puzzle.position.bestSan}</button>{" "}
                    <span className="muted">(you played {d.puzzle.position.playedSan})</span>
                  </span>
                ) : (
                  <>
                    <a href={`https://lichess.org/training/${d.puzzle.id}`} target="_blank" rel="noreferrer">{d.puzzle.id}</a>{" "}
                    <span className="muted">{d.puzzle.rating}</span>
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
        <div className="save-bar" style={{ marginTop: "0.75rem" }}>
          <button type="button" className="button" onClick={() => window.location.reload()}>Play again</button>
          <Link href="/" className="small">Home</Link>
        </div>
      </div>
    );
  }

  const left = Math.max(0, deadline - now);
  return (
    <>
      <div className="run-head">
        <span><strong>{score}</strong> <span className="muted">solved</span></span>
        {puzzle?.review && <span className="pill" title="A puzzle you missed before, back for review">Review</span>}
        <span aria-label={`${livesLeft} ${livesLeft === 1 ? "life" : "lives"} left`} className="run-lives">
          {"♥".repeat(livesLeft)}<span className="muted">{"♡".repeat(Math.max(0, lives - livesLeft))}</span>
        </span>
        {mode === "rush" && (
          <span className={`run-clock${left < 30_000 ? " over" : ""}`}>
            {Math.floor(left / 60_000)}:{String(Math.floor((left % 60_000) / 1000)).padStart(2, "0")}
          </span>
        )}
      </div>
      {puzzle ? (
        <PuzzleBoard key={puzzle.id} fen={puzzle.fen} moves={puzzle.moves} accepted={puzzle.position?.accepted}
          targetMs={puzzle.targetMs} onWrong="end" onFinish={onFinish} />
      ) : (
        <p className="muted">Loading more puzzles…</p>
      )}
    </>
  );
}
