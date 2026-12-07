-- Blindspot: a move that leaves the player 4 pawns or more ahead (or with a forced mate) is no
-- longer a mistake (STILL_WINNING_CP in src/lib/analysis/eval.ts). New games use the rule as
-- they are analysed; this removes the stored mistakes it no longer counts, instead of
-- re-running Stockfish over every game. Attempts and reviews of those positions go with them
-- (on delete cascade).

delete from mistakes
where eval_after_mate > 0
   or eval_after_cp >= 400;

-- The weakness trends were built from the old mistakes. With no rows left, the next daily
-- analysis run fills them in again, one point a week, from the remaining mistakes.
delete from weakness_history;
