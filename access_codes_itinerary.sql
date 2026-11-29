-- access_codes_itinerary.sql
-- Adds a night's lineup to access codes (Randy, Nov 29 2026), set on /admin
-- under a code's Venue settings ("Lineup"). A crowd of newcomers stalls in
-- front of a dozen game tiles, so a venue can line up the first stretch of
-- the night: games in order, with a break after any of them. The room plays
-- the list, then goes back to voting for the rest of the night.
--
--   itinerary   a list like
--               [{"mode": "TRIVI_YEAH_II", "breakAfter": true},
--                {"mode": "COUNTRY_MONKEY", "breakAfter": false}]
--               empty (the default) = no lineup, the room votes as always
--
-- Every existing code starts with no lineup, so nothing changes until one is
-- set. Until this runs, /admin hides the Lineup setting. Safe to re-run.

ALTER TABLE access_codes ADD COLUMN IF NOT EXISTS itinerary JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Check: every code should show [] until a lineup is saved on /admin.
SELECT code, label, itinerary FROM access_codes ORDER BY created_at DESC;
