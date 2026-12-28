"use client";

import { useRef, useState } from "react";
import type { AttemptOutcome } from "@/lib/training/attempts";
import { attemptRef, type ClientPuzzle } from "@/lib/training/client-puzzle";
import { LOAD_TIMEOUT_MS, withTimeout } from "@/lib/with-timeout";
import { morePuzzles, saveAttempt } from "../actions";
import { AnalysisBoard } from "../analysis-board";
import { PuzzleBoard, type PuzzleResult } from "../puzzle-board";
import type { ReviewChange } from "@/lib/training/review";

/** When a puzzle comes back, in words. */
function reviewNote(r: ReviewChange): string {
  switch (r.kind) {
    case "added":
    case "reset":
      return "It comes back for review tomorrow.";
    case "advanced": {
      const days = Math.round((new Date(r.dueAt).getTime() - Date.now()) / 86_400_000);
      return `Next review in ${days} days.`;
    }
    case "graduated":
      return "Learned: off the review list.";
    default:
      return "";
  }
}

/** Drill: one weakness, own pace, with retries, Show solution and analysis. */
export function Drill({ weaknessKey, profileKey, initial, engineDefault }: {
  weaknessKey: string; profileKey: string; initial: ClientPuzzle[]; engineDefault: boolean;
}) {
  const [queue, setQueue] = useState(initial);
  const [index, setIndex] = useState(0);
  const [round, setRound] = useState(0); // bumps to replay the same puzzle
  const [outcome, setOutcome] = useState<AttemptOutcome | null>(null);
  const [result, setResult] = useState<PuzzleResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // How the last request for more puzzles went; shown only once the queue runs out.
  const [more, setMore] = useState<{ kind: "loading" | "done" } | { kind: "failed"; message: string }>({ kind: "done" });
  const fetching = useRef(false);
  const [analysing, setAnalysing] = useState(false);
  // Once the analysis has been opened the answer is known: no "Try again" for that puzzle.
  // A missed puzzle still comes back later through the review queue.
  const [analysed, setAnalysed] = useState(false);
  const sessionId = useRef<number | null>(null);
  const seen = useRef(new Set(initial.map((p) => p.id)));
  const puzzle = queue[index];

  /** Fetches more puzzles. Always ends in "done" or "failed", so the page can't wait for ever. */
  async function topUp() {
    if (fetching.current) return;
    fetching.current = true;
    setMore({ kind: "loading" });
    try {
      const got = await withTimeout(morePuzzles(weaknessKey, [...seen.current]), LOAD_TIMEOUT_MS);
      if (got.ok) {
        const fresh = got.value.filter((p) => !seen.current.has(p.id));
        for (const p of fresh) seen.current.add(p.id);
        setQueue((q) => [...q, ...fresh]);
        setMore({ kind: "done" });
      } else {
        setMore({ kind: "failed", message: got.message });
      }
    } catch {
      setMore({ kind: "failed", message: "Couldn't load more puzzles." });
    } finally {
      fetching.current = false;
    }
  }

  async function onFinish(r: PuzzleResult) {
    setResult(r);
    const saving = saveAttempt({
      ...attemptRef(puzzle), sessionId: sessionId.current, mode: "drill", profileKey, weaknessKey,
      solved: r.solved, solveMs: r.solveMs, wrongMoves: r.wrongMoves, revealed: r.revealed,
    }).catch(() => ({ ok: false as const, message: "Couldn't save this attempt." }));
    // Keep a few puzzles ahead, whether or not the save works.
    if (queue.length - index <= 2) void topUp();
    const saved = await saving;
    if (saved.ok) {
      sessionId.current = saved.value.sessionId;
      setOutcome(saved.value);
    } else {
      setMessage(saved.message);
    }
  }

  function reset() {
    setAnalysing(false);
    setAnalysed(false);
    setOutcome(null);
    setResult(null);
    setMessage(null);
  }

  function next() {
    reset();
    setIndex((i) => i + 1);
  }

  if (!puzzle) {
    if (more.kind === "failed") {
      return (
        <div className="save-bar" style={{ margin: "0.5rem 0 1rem" }}>
          {/* A reload rather than another request: requests queue behind one that is stuck. */}
          <button type="button" className="button" onClick={() => window.location.reload()}>Try again</button>
          <span className="small message-error">{more.message}</span>
        </div>
      );
    }
    return <p className="muted">{more.kind === "loading" ? "Loading more puzzles…" : "No more unseen puzzles right now."}</p>;
  }

  return (
    <>
      {analysing && (
        <AnalysisBoard
          fen={puzzle.fen}
          line={puzzle.position ? puzzle.position.accepted.slice(0, 1) : puzzle.moves}
          // A puzzle's FEN is before the opponent's setup move, so the user plays the other side;
          // an own position's FEN is the user's move.
          orientation={(puzzle.fen.split(" ")[1] === "w") === !puzzle.position ? "black" : "white"}
          startPly={puzzle.position ? 0 : 1}
          gameMove={puzzle.position
            ? { uci: puzzle.position.playedUci, san: puzzle.position.playedSan, refutation: puzzle.position.refutation }
            : undefined}
          engineDefault={engineDefault}
        />
      )}
      <div hidden={analysing}>
      <PuzzleBoard
        key={`${puzzle.id}-${round}`}
        fen={puzzle.fen}
        moves={puzzle.moves}
        accepted={puzzle.position?.accepted}
        tag={puzzle.position ? <span className="pill own" title="A position from one of your own games">Your game</span> : undefined}
        targetMs={puzzle.targetMs}
        onWrong="retry"
        allowReveal
        onFinish={onFinish}
      />
      </div>
      {result && (
        <div className="save-bar" style={{ marginTop: "0.75rem", flexWrap: "wrap" }}>
          <button type="button" className="button" onClick={next}>Next puzzle</button>
          {/* Only after a wrong move, and not once the answer has been seen (shown solution or analysis). */}
          {!result.correct && !result.revealed && !analysed && (
            <button type="button" className="link-button" onClick={() => { reset(); setRound((n) => n + 1); }}>Try again</button>
          )}
          <button type="button" className="link-button" onClick={() => { setAnalysed(true); setAnalysing((a) => !a); }}>
            {analysing ? "Close analysis" : "Analyse"}
          </button>
          <span className="small muted">
            {outcome && !outcome.firstAttempt ? "Repeat: trains, but doesn't count. " : ""}
            {outcome ? reviewNote(outcome.review) + " " : ""}
            {outcome ? `Session: ${outcome.session.solved} of ${outcome.session.attempted} solved.` : ""}
          </span>
        </div>
      )}
      {message && <p className="small message-error" style={{ marginTop: "0.5rem" }}>{message}</p>}
      {puzzle.position ? (
        // Afterwards, what happened in the game (the "Your game" tag marks it before then).
        result && (
          <p className="small muted" style={{ marginTop: "0.75rem" }}>
            From your game on {new Date(puzzle.position.playedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}:
            you played {puzzle.position.playedSan}; the engine&rsquo;s choice was {puzzle.position.bestSan}.
          </p>
        )
      ) : (
        <p className="small muted" style={{ marginTop: "0.75rem" }}>
          Lichess puzzle{" "}
          <a href={`https://lichess.org/training/${puzzle.id}`} target="_blank" rel="noreferrer">{puzzle.id}</a>, rated {puzzle.rating}.
        </p>
      )}
    </>
  );
}
