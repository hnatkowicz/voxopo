-- cleanup_dec_2026.sql (Dec 2 2026; Randy: "Yes once more!")
-- Retires things nothing reads any more:
--   1. The old general Trivi-yeah! decks (game_mode = 'TRIVIA'). Trivi-yeah!
--      has played the Thinking Pants categories since Nov 2026. The rows are
--      COPIED into questions_trivia_archive first, then removed from
--      questions, so nothing is lost: they can be looked at, or put back.
--   2. access_codes.profile (HOME/PUB): unread since the HOME/PUB split
--      ended (Nov 2026). The site stopped writing it on Dec 2.
--   3. access_codes.theme, theme_starts, theme_ends: TV themes were dropped
--      (Nov 2026) and the columns have been unread since.
--
-- Run it AFTER the Dec 2 update is live on the site (the old code still
-- wrote the profile column). All in one transaction: it all happens or none
-- of it does. Safe to re-run (a second run finds nothing to do).

BEGIN;

-- 1. Keep a copy of the old decks, then take them out of play.
CREATE TABLE IF NOT EXISTS questions_trivia_archive AS
    SELECT * FROM questions WHERE game_mode = 'TRIVIA';

DELETE FROM questions
WHERE game_mode = 'TRIVIA'
  AND id IN (SELECT id FROM questions_trivia_archive);

-- 2 and 3. The unread columns.
ALTER TABLE access_codes DROP COLUMN IF EXISTS profile;
ALTER TABLE access_codes DROP COLUMN IF EXISTS theme;
ALTER TABLE access_codes DROP COLUMN IF EXISTS theme_starts;
ALTER TABLE access_codes DROP COLUMN IF EXISTS theme_ends;

COMMIT;

-- To check afterwards (expect: archived = the old deck count, left = 0):
-- SELECT (SELECT COUNT(*) FROM questions_trivia_archive) AS archived,
--        (SELECT COUNT(*) FROM questions WHERE game_mode = 'TRIVIA') AS left;
