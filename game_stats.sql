-- game_stats.sql (Dec 1 2026): anonymous counts about the game's content,
-- read on /admin "Game stats". How often each question is asked and
-- answered right, which Medium Rare answers get picked, how close Pin Drop
-- pins land, which modes get played to the end. Never who: no player names,
-- no room codes, no access codes (the /info privacy section says so).
-- The server adds to these rows once a minute (src/services/gameStats.js);
-- until this file is run it simply doesn't count.
-- Safe to re-run: it only creates what isn't there.
--
-- kind:    q (a questions id), fw (a Final Wager answer), mr (a Medium Rare
--          question id), mrpick (id|answer), lr (a Letter Rip phrase),
--          pd (a Pin Drop place id), fmd (a Flag Me Down country),
--          mode (MODE|YYYY-MM)
-- plays:   times played (asked; for a mode, games started)
-- answers: answers given (for a mode, games the room voted to end early)
-- hits:    right answers (solved, inside the circle; for a mode, finished)
-- total:   a running sum to average (Pin Drop miles, Letter Rip pot, minutes)

CREATE TABLE IF NOT EXISTS game_stats (
    kind       TEXT NOT NULL,
    item       TEXT NOT NULL,
    label      TEXT,
    plays      INTEGER NOT NULL DEFAULT 0,
    answers    INTEGER NOT NULL DEFAULT 0,
    hits       INTEGER NOT NULL DEFAULT 0,
    total      DOUBLE PRECISION NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, item)
);

-- To check it afterwards:
-- SELECT kind, COUNT(*), SUM(plays) FROM game_stats GROUP BY kind;
