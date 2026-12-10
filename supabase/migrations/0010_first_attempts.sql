-- Blindspot: read the user's first attempts in one call.
--
-- Ratings, theme ratings, the "already attempted" lists and the profile's puzzle scores are
-- all worked out from every first attempt. The API returns at most 1,000 rows per request,
-- so they were read a page at a time, one request after another, and pages got slower as
-- attempts piled up. This function returns them all as one JSON value (one request), with
-- an index matching the read. src/lib/training/history.ts uses it, and falls back to the
-- paged read until this migration is applied.

create index puzzle_attempts_first on puzzle_attempts (user_id, id) where first_attempt;

create or replace function first_attempts(p_user_id uuid)
returns json
language sql
stable
set search_path = public
as $$
  select coalesce(json_agg(json_build_object(
    'id', a.id, 'puzzle_id', a.puzzle_id, 'mistake_id', a.mistake_id, 'labels', a.labels,
    'puzzle_rating', a.puzzle_rating, 'correct', a.correct, 'solve_ms', a.solve_ms,
    'target_ms', a.target_ms, 'attempted_at', a.attempted_at, 'subtlety', m.subtlety
  ) order by a.id), '[]'::json)
  from puzzle_attempts a
  left join mistakes m on m.id = a.mistake_id
  where a.user_id = p_user_id and a.first_attempt;
$$;

-- Only the server-side key may call it (functions are callable by everyone by default).
revoke execute on function first_attempts(uuid) from public, anon, authenticated;
grant execute on function first_attempts(uuid) to service_role;
