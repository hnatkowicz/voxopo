-- ============================================================================
-- on_the_spectrum_affirmative.sql -- On the Spectrum statements reworded
-- in the affirmative (Randy, Nov 29 2026: the family found statements like
-- "Money can't buy happiness" hard to process -- agreeing with a "can't" is
-- a double negative. "Money can buy happiness" is easier).
--
-- 17 statements. Some flip their meaning ("Spoilers don't ruin a good
-- movie" -> "Spoilers ruin a good movie"); that's fine, the slider just runs
-- the other way. Left as they are: the "overrated"/"underrated" ones ("Sushi
-- is overrated") and "Fruitcake deserves its bad reputation", which are
-- already plain claims, not negatives.
--
-- SAFE TO RE-RUN: each line changes a statement only if the old wording is
-- still there. The check at the bottom lists any statement still worded in
-- the negative (some may have been added in Neon and aren't in the repo's
-- files) -- send Claude what it shows.
-- ============================================================================

BEGIN;

UPDATE on_the_spectrum_statements SET statement_text = 'Banksy is a great artist.' WHERE statement_text = 'Banksy is not a good artist.';
UPDATE on_the_spectrum_statements SET statement_text = 'Money can buy happiness.' WHERE statement_text = 'Money can''t buy happiness.';
UPDATE on_the_spectrum_statements SET statement_text = 'Trump is better than people give him credit for.' WHERE statement_text = 'Trump isn''t THAT bad.';
UPDATE on_the_spectrum_statements SET statement_text = '"Love at first sight" is real.' WHERE statement_text = '"Love at first sight" is not a ''thing.''';
UPDATE on_the_spectrum_statements SET statement_text = 'The toilet paper roll should hang over the top.' WHERE statement_text = 'The toilet paper roll should hang over, not under.';
UPDATE on_the_spectrum_statements SET statement_text = 'You should always tip at least 20%.' WHERE statement_text = 'You should tip at least 20%, no matter the service.';
UPDATE on_the_spectrum_statements SET statement_text = 'Multitasking makes you more productive.' WHERE statement_text = 'Multitasking makes you less productive, not more.';
UPDATE on_the_spectrum_statements SET statement_text = 'Religion should play a role in public policy.' WHERE statement_text = 'Religion should have no role in public policy.';
UPDATE on_the_spectrum_statements SET statement_text = 'Grilled cheese needs tomato soup.' WHERE statement_text = 'Grilled cheese is incomplete without tomato soup.';
UPDATE on_the_spectrum_statements SET statement_text = 'Christmas decorations can go up before Thanksgiving.' WHERE statement_text = 'Christmas decorations shouldn''t go up before Thanksgiving.';
UPDATE on_the_spectrum_statements SET statement_text = 'Spoilers ruin a good movie.' WHERE statement_text = 'Spoilers don''t ruin a good movie.';
UPDATE on_the_spectrum_statements SET statement_text = 'Karaoke is fun even for bad singers.' WHERE statement_text = 'Karaoke is fun even if you can''t sing.';
UPDATE on_the_spectrum_statements SET statement_text = 'Elementary schools should give homework.' WHERE statement_text = 'Elementary schools shouldn''t give homework.';
UPDATE on_the_spectrum_statements SET statement_text = 'Smartphones have made us smarter.' WHERE statement_text = 'Smartphones have made us less smart.';
UPDATE on_the_spectrum_statements SET statement_text = 'Kids should wait until high school for a smartphone.' WHERE statement_text = 'Kids shouldn''t have a smartphone before high school.';
UPDATE on_the_spectrum_statements SET statement_text = 'Waking up naturally is the greatest luxury.' WHERE statement_text = 'Waking up without an alarm is the greatest luxury.';
UPDATE on_the_spectrum_statements SET statement_text = 'Disney vacations are just for families with kids.' WHERE statement_text = 'Vacationing at Disney as an adult without children is a red flag.';

COMMIT;

-- Check: anything still worded in the negative?
SELECT id, statement_text FROM on_the_spectrum_statements
 WHERE statement_text ~* '(n''t|\mnot\M|\mnever\M|\mno\M|\mnobody\M|\mnothing\M|\mnone\M|\mwithout\M|\mless\M)'
 ORDER BY id;
