// "Find the move" positions from the user's own games (SPEC.md -> "Training modes").
// For each stored mistake, Stockfish's top few moves in the position before it decide which
// answers are accepted: any move the game analysis wouldn't call a mistake (it loses less
// winning chance against the best than MISTAKE_THRESHOLD, or still leaves the player at least
// STILL_WINNING_CP ahead), never the move played in the game.
// Pure functions; the engine runs in scripts/find-moves.ts.

import { centipawns, MISTAKE_THRESHOLD, STILL_WINNING_CP, winProbability, type Score } from "./eval";

/** How many top moves Stockfish lists for each position (enough to see most sound moves). */
export const TOP_MOVES = 15;
/** A move is accepted when it loses less than this much winning chance against the best (0..1). */
export const ACCEPT_MARGIN = MISTAKE_THRESHOLD;
/** A first rejected move losing this much winning chance (or more) makes a position as subtle as it gets. */
const FULL_GAP = 0.3;
/** MultiPV shares the search between lines, so the job gives it this many times the usual budget. */
export const TOP_MOVES_NODES_FACTOR = 3;
/**
 * Bump when the method changes, so every position is worked out again.
 * 2 (Dec 2026): margin 3 → 10 points of winning chance, top 5 → 15 moves, played move never accepted.
 * 3 (Dec 2026): a move that keeps the player 4 pawns or more ahead is accepted too.
 */
export const POSITIONS_VERSION = 3;

export interface TopMove {
  move: string; // UCI
  score: Score; // from the side to move
}

/** Reads one MultiPV "info" line: the line number, its first move and score. Null for anything else. */
export function parseMultiPv(line: string): { multipv: number; depth: number; move: TopMove } | null {
  const t = line.split(/\s+/);
  if (t[0] !== "info") return null;
  const at = (k: string) => t.indexOf(k);
  const s = at("score");
  const pv = at("pv");
  if (s < 0 || pv < 0 || !t[pv + 1]) return null;
  if (t[s + 3] === "lowerbound" || t[s + 3] === "upperbound") return null;
  const value = Number(t[s + 2]);
  if (!Number.isFinite(value)) return null;
  const multipv = at("multipv") >= 0 ? Number(t[at("multipv") + 1]) : 1;
  const depth = at("depth") >= 0 ? Number(t[at("depth") + 1]) : 0;
  return { multipv, depth, move: { move: t[pv + 1], score: t[s + 1] === "mate" ? { mate: value } : { cp: value } } };
}

export interface AcceptedMoves {
  accepted: string[];
  /** 0 (many good moves, or little at stake) to 1 (one move, and everything else loses badly). */
  subtlety: number;
}

/**
 * The accepted moves and how subtle the position is, from the engine's top moves (best first).
 * `played` (UCI), the move from the game, is never accepted, even if a different search rates
 * it close to the best. Subtlety grows with how much the first rejected move loses beyond the
 * margin; when every listed move is accepted, that is unknown, so it counts as small.
 */
export function acceptedMoves(top: TopMove[], played?: string): AcceptedMoves {
  if (top.length === 0) return { accepted: [], subtlety: 0 };
  const best = winProbability(top[0].score);
  const loss = (m: TopMove) => best - winProbability(m.score);
  const ok = (m: TopMove) => m.move !== played && (loss(m) < ACCEPT_MARGIN || centipawns(m.score) >= STILL_WINNING_CP);
  const accepted = top.filter(ok).map((m) => m.move);
  if (accepted.length === 0) return { accepted: [], subtlety: 0 };
  const firstRejected = top.find((m) => !ok(m));
  const beyond = firstRejected ? Math.max(0, loss(firstRejected) - ACCEPT_MARGIN) : 0;
  const fewer = accepted.length === 1 ? 1 : accepted.length === 2 ? 0.75 : 0.5;
  return { accepted, subtlety: Math.round(1000 * fewer * Math.min(1, beyond / (FULL_GAP - ACCEPT_MARGIN))) / 1000 };
}

/**
 * A stand-in puzzle rating for a position, so the mixed modes can order it among Lichess
 * puzzles: from 400 below the user's level (obvious) to 400 above (subtle).
 */
export function approxRating(level: number, subtlety: number): number {
  return Math.round(level - 400 + 800 * subtlety);
}
