# RandoMania! (repo: voxopo)

A party-game platform where any TV becomes the shared big screen and every
player's phone becomes their controller. One person hosts, and everyone plays
live at the same time, so nobody waits for a turn. It's built by Randy H.,
with Claude as a co-developer. It's played for real, mostly with family, and
playtest feedback drives most changes.

## Why it exists

It started at home. Our family watched geography and trivia quizzes on
YouTube, TikTok quizzes, and Jeopardy! together, and RandoMania! was a way to
*play* those things instead of passively watching them. It was also a chance to
build better versions of the party apps we already played. The core idea:
**phones are the controllers, and the TV stays the center of the room.**

From there it grew into something that could run in pubs, libraries, PTO
meetings and similar places, hosting general trivia or trivia built for the
event, for a small fee. That's why hosting is gated behind access codes.

### Design principles

- **The TV is the focus.** Phones are for input. The shared moment happens on
  the big screen, with everyone looking up together.
- **No game leader.** Proctoring is democratic: the room votes, the clock
  runs, and the server decides. The host's only job is opening the room. They
  aren't a game master and don't get extra powers mid-game. New features
  shouldn't sneak a "someone has to run this" role back in.
- **Everyone plays at once.** No hot seat, no waiting for your turn.
- **Two audiences.** It has to be fun around the family TV *and* hold up when
  a stranger runs it at a pub night. That means clear on-screen instructions,
  no insider knowledge, and robust handling of reconnects and stragglers.

## How it fits together

- **Server:** Node (ES modules) + Express + `ws`, entry point `src/server.js`.
  Run with `npm start`. There's no build step, no framework, and no test suite,
  but there is a **bot smoke test** (Nov 2026): `scripts/smoke-test.mjs`
  plays one room per mode at once, sped up 8x, through the real server,
  and fails if a room breaks, sticks for a minute, or never reaches Game
  Over. Every room also gets the venue's announcement partway in (it
  must freeze, then finish). It forces the rare screens too: all three Thinking Pants traps
  (one bot answers everything right, so it sweeps alone), Doublers, the
  Final Wagers with clues bought, the Spotlight, a pub room's break and
  night tally, and a vote to end early. About 2 minutes. **Run it before
  merging any engine change.** Local test database only (it refuses
  anything but localhost); `SHOTS=folder` saves a TV screenshot of every
  new screen, `MODES=` limits the rooms.
- **Game logic:** almost all of it is in `src/services/gameEngine.js` (a large
  file). Live room state lives in the in-memory `activeRooms` object. Nothing
  about players or games is persisted. That's deliberate and is promised on the
  Privacy section of `/info`, so don't add persistence of player data.
- **Database:** Neon Postgres via `DATABASE_URL`. It holds only game content
  (the `questions` table, polymorphic on `game_mode`) and `access_codes`
  (with each code's venue profile).
- **Access control:** `src/services/accessControl.js` provides host access
  codes, an admin password (`ADMIN_PASSWORD`), cookie sessions, and per-IP rate
  limits. **Revoking** a code on /admin switches it off but keeps its whole
  setup (venue, house column, breaks, category dial), so a returning venue
  is one click from back; revoked codes sit in a closed "Revoked (n)"
  section, and a search box appears past 10 codes (Randy, Nov 2026: the
  list would grow forever). There's **no delete button** on purpose (it
  can't be undone, and /admin is often used from a phone): permanent
  deletion is `delete_access_code.sql`, run by hand in Neon. A code's
  category settings go with it (`ON DELETE CASCADE`); its house questions
  don't, since they have their own SQL file.
- **One kind of access code** (Randy, Nov 2026: no more HOME vs PUB --
  "the access code defines the room"; the family wanted the pub tally in
  the living room without the pub limits). A code is the room's recipe:
  venue name, tagline, logo (`public/venues/`, 2:1, see its README), the
  list of modes it plays, house set, breaks, board rules, category dial
  and announcement, all set on `/admin` (`access_codes_venue_profiles.sql` added
  the columns; the old `profile` column stopped being written Dec 2 2026 and
  `cleanup_dec_2026.sql` drops it). A room copies
  its code's settings when it opens, and the host's session remembers
  which code it used. **A code with a venue name or logo** gets the venue
  banner in the lobby, the venue in the top bar and a medium QR code during
  play (`has-venue` on the TV's body). **The lobby QR code is the same
  everywhere** (10u; was 13u until 8 modes began to scroll, Randy, Nov
  2026: the mode tiles get the attention, and every phone's Room page
  shows the code too). **The mode list is the only limit** on what a room plays
  (nothing ticked = everything), enforced by the server, not just hidden
  on screens; one allowed mode skips the choice; a code with house
  questions always keeps Trivi-yeah!. **"Fill in pub defaults"** on /admin
  is a shortcut, not a mode: it ticks Thinking Pants, Flag Me Down,
  Country Monkey (Randy's pub list, Oct 2026) and sets 10-minute breaks. **House column** (`access_codes_house_column.sql`):
  a code (HOME or PUB) can put its own question set, a `HOUSE_<NAME>`
  category in `questions` (game_mode `TRIVI_YEAH_II`, all 4 tiers), as the
  left column of the Thinking Pants board in rounds 1 & 3 (pub nights: the
  venue opens and closes the night, round 2 stays general) or all 3 rounds
  (one-off events: weddings, showers, PTA nights), titled with the venue
  name unless set otherwise. House sets aren't in `TRIVI_YEAH_II_CATEGORIES`,
  so they never appear on ordinary boards; a game never repeats a house
  question; an incomplete set means a normal board. Pub house questions
  should mostly be themed trivia anyone can play (the "two audiences"
  rule); insider questions suit one-off events. Each house SQL file ends
  with a commented-out DELETE for cleaning up after the event
  (`pickles_and_pins_house.sql`, 16 questions, is the example). **Board
  rules** (`access_codes_board_rules.sql`): a code's Thinking Pants board is
  CLASSIC (column sweeps +400 and traps) or PLAIN (no sweep bonus, so no
  traps; Doublers and the Final Wager stay). Plain came from a one-on-one
  family game: with two players a lone sweep, and the trap it earns, happens
  constantly and piles on the only other player (Randy's call: a per-code
  setting rather than a rule tied to player count). **A pub night's running
  tally** (Randy, Nov 2026: "That could differentiate this platform from
  others"; every room since the family "was playing MORE to change their
  tally score"): every game played to the end adds placement
  points -- 10, 7, 5, 3, 2 for the top five, 1 for everyone else who
  finished (`NIGHT_TALLY_POINTS`) -- since raw scores aren't comparable
  across modes. A game ended early by the room's vote doesn't count.
  Between games the TV's rail is titled "Tonight" and ranks by those
  points; the phone's Info page says "Tonight: 17 points, 2nd of 9". **The
  phone's Tonight page** (Randy, Nov 30 2026: "something a pub crowd
  might like"): a fifth page past Info (swipe once more) with the whole
  night's tally, everyone in it (the TV's rail stops at 8 and shows the
  game's scores mid-game), your row gold, the hat trick icon, and on a
  team night the teams first. Hidden, dot and all, until a game has
  finished tonight (Randy's pick); the Info one-liner stays. Sent only
  when a game ends (`nightBoardFor`, versioned by `nightGames`), so it
  costs a crowded room almost nothing. Room
  memory only (`room.nightTally`), gone when the room closes. **Easter eggs**
  (Nov 28 2026; Randy's oldest daughter's idea, and Randy is "tuned in" to
  the rare ~5% moments that could earn one, without becoming a parody game):
  **the title** -- in the TV's lobby only, the last game's winner takes over
  the wordmark: a name of 3-6 letters drops a final vowel or y and adds
  "o" (Laura → LauroMania!, Tom → TomoMania!, Randy → RandoMania!, so the
  title stays put when Randy wins), every room, pubs included (Randy:
  adjust if anyone complains); **the hat trick** -- three wins in a row
  earns the muscle-3 icon beside the name in the lobby's "Tonight" rail
  for the rest of the night (a crown on the avatar "doesn't fit the
  vibe"); **Hometown heroes** -- see PIN_DROP. Room memory only
  (`room.lastWinner`, `room.winStreak`, `room.hatTricks`). Pickles & Pins is the test venue
  (Randy's logo `pickles-pins.svg`: the pickle-jar-and-pin mark, no
  lettering, since the banner prints the name beside it).
- **Teams** (Nov 27 2026; Randy's son asked, for the living room; designed
  pub first; `access_codes_teams.sql`; the code in `gameEngine.js` under
  "Teams"). Everyone still plays on their own phone. **A code's setting**
  (/admin): *The room decides* (default: a **Solo / Teams switch** on every
  phone in the lobby; more than half saying Teams turns them on, and it
  sticks until the room votes it off), *Always teams* (team nights) or *No
  teams*, plus **most players on a team** (default 7 -- Randy: "lucky").
  **Forming teams:** "Start a team" gives a random two-word name ("Velvet
  Walrus", family-safe; 100 x 100 words since Nov 29 2026, ~10,000 names,
  much sillier: "Caffeinated Toasters", "Nervous Dumplings" -- the family
  wanted "more variety and much more silliness") and a **team badge**: a
  colored shape, not one of Randy's drawings (Nov 29 2026: beside the
  players' avatars a drawn team avatar pulled the eye the wrong way). Six
  colors that read on denim and are never red or green (orange, blue,
  purple, pink, cyan, cream; gold is the leader's) times six shapes
  (circle, square, triangle, diamond, hexagon, star): 36, colors first, no
  two teams alike (`pickTeamBadge`; drawn by `avatarHtml` from
  `tb:<color>-<shape>`); team names stay cream;
  **no rerolls** (Randy: "that would take the fun out of it"); others tap
  a team to join; a lone player is a team of one. Switching is free in
  the lobby and locked during a game; anyone without a team when a game
  starts, or who joins mid-game, goes to the smallest team with room.
  Shuffled teams: skipped for now (Randy). **Scoring:** at every scoreboard
  update a team adds the **average of the members who took part** (their
  score moved, or they sent the game an answer), so "if you don't know,
  don't answer": a wrong answer pulls the team down, sitting it out
  doesn't. Profiler, EmpossDurr and On the Spectrum stay individual.
  **Points belong to the team** (it keeps them when a member leaves or
  switches; an emptied team keeps its place in tonight's standings); each
  player's own score and tally go with them (Randy: "very sound"). Team
  placements add to a **team tally** (10, 7, 5...), room memory only.
  **Screens:** the TV's rail ranks teams (avatar, name, members' small
  avatars, score; "Tonight" in the lobby once a game has finished), with
  a quiet "Teams 3 / 8" beside the rail title while the room is voting;
  the winning team takes the podium. Phones: the switch and team list in
  the lobby; the Info page shows your team and its place tonight. The
  smoke test plays two team games (Pin Drop, Trivi-yeah!: three bots vote
  teams on, two share a team, one never picks and gets placed).
- **A night's lineup** (Nov 29 2026; `access_codes_itinerary.sql`, one
  JSONB column; the code is "lineup" in `gameEngine.js`). Newcomers stalled
  in front of a dozen tiles while the family has "analysis paralysis", so a
  code can line up the first stretch of a night on /admin (**Lineup**):
  games in order, a break after any of them (the code's break length, 10
  minutes if breaks are Off), **Fill in a typical night** (Thinking Pants,
  break, Country Monkey, Trivi-yeah!, Pin Drop, break, Flag Me Down,
  Letter Rip: about two hours; a rough running total shows). The lineup
  isn't limited by the ticked mode list; a game that can't play (Double
  Take with no Ready photos) is skipped. **The room:** the lobby shows "Up
  first / Up next" big with tonight's list under it (played dimmed, next
  gold) instead of the tiles, and the phones show the next game instead of
  "Pick a game". The first game starts like any lobby (everyone taps
  Start, or the 300s clock); between games it's a 30s "Up next" beat.
  Game Over shows "Up next: X" instead of the Play again / Main menu vote
  and moves on after 45s, or once every phone taps **Next game**; then the
  break, if ticked, then the next game's lobby. **No skip vote** (Randy:
  "I don't want to lose people, and I don't want to force people";
  newcomers won't know what they're missing), so the phones show none.
  Vote to end still works and moves to the next game. While the lineup
  runs, breaks come only where it puts them (none between Thinking Pants
  rounds, none after Trivi-yeah!). When it's done the room votes as usual
  for the rest of the night. A plain home code can have one too (no venue
  name needed). **The lineup is the official night** (Randy, Nov 30 2026:
  a league would need a defined end of the evening): after its last game
  (and its break), **the finale**: "Tonight's winners" on the TV (the top
  3 of the night's tally, teams on a team night, the venue's thanks; the
  rail shows the whole tally), held 30s. Phones say "That's the night!",
  your place, and **Keep playing**, a roll call: whoever doesn't tap in
  the 30s is moved out of the room (Rejoin brings them back), which clears
  phones left in pockets without a re-scan (a second room was weighed:
  someone would have to open it, and everyone re-scans). Then **after
  hours**: normal voting, same room, with a **fresh tally** titled "After
  hours" on the TV and phones, which never counts toward the night (no
  padding a league standing at 11 pm). Nobody stays: the room closes like
  any empty room. Rooms without a lineup: unchanged, one running tally.
  The smoke test plays a lineup room (Country Monkey, break, Trivi-yeah!,
  the finale with one bot not tapping, then after hours).
- **The scheduled announcement** (Randy, Nov 2026, from a Legion trivia
  night where the host stopped at 8:00 pm for the post charter and a
  moment of silence: "a selling point"; `access_codes_announcement.sql`,
  one JSONB column). Per code on /admin: time and the venue's **time
  zone**, days (none = every day) or one date, title, words, background
  (none / the built-in `public/announcement/us-flag.svg`, drawn to the
  official proportions / a picture in `public/venues/`), the venue's
  **recorded narration** (an MP3 in `public/venues/`; /admin reads its
  length on save; no computer voice, no popular music -- licensing), how
  long the words show without narration, and seconds of silence. At the
  time, the room **waits for the question on screen to finish** (the next
  moment no answer clock runs, `announcementGoodMoment`; after 75s it
  pauses anyway, answers kept), then **pauses every timer in the room**
  (`pauseRoomTimers`: the shadowed `setTimeout`/`setInterval` remember
  each room's timers, so every mode freezes and resumes exactly where it
  was without knowing about it). The TV shows the words over the flag,
  plays the narration after 3s, then "A moment of silence"; all game
  sounds are paused and resume after. Phones show the same over
  everything; game input waits ("One moment..."). No game leader: the
  clock starts it and it ends on its own. /admin's **Play it now** runs
  the saved one in the code's open rooms (testing, or the evening ran
  late), and a saved change reaches open rooms. A room plays each day's
  showing once, up to 10 minutes late (a room opened at 8:05 still gets
  it). The smoke test gives every room one partway in and fails if
  anything moves while it's on.
- **One room's bug stays in that room** (Nov 2026): every timer in
  `gameEngine.js` runs through `guardTimer` (the file shadows
  `setTimeout`/`setInterval`), and each phone message runs inside its
  room's context (`runInRoom`, Node's AsyncLocalStorage), so an error is
  pinned to its room: logged, and that room goes back to its lobby
  (roster and pub tally kept) with "Something went wrong with that
  game. Back to the lobby." on the TV (`handleRoomCrash`). Three breaks
  in 10 minutes closes the room instead. `server.js` also catches any
  leftover error or stray promise and keeps running. Before this, one
  error crashed the server and ended every live room. Tested with a
  booby-trapped room next to a healthy one.
- **The site starts without the database** (Nov 2026): `startServer`
  listens first and checks the database in the background (every 30s
  until it answers). While it's away, live rooms and TVs carry on; host
  login says "Couldn't check your code right now. Try again in a minute."
  and a game that can't load its questions goes back to the lobby with
  "Couldn't reach the questions..." (`isDatabaseDownError` in
  `src/config/database.js`), not counted toward a room's three breaks.
  Connections give up after 10s instead of waiting forever. Tested in
  every mode with the database stopped mid-lobby.
- **Venue memory** (Nov 22 2026; `src/services/venueMemory.js`,
  `venue_memory.sql`): an access code remembers what its rooms played for
  **28 days** -- Thinking Pants / Trivi-yeah! questions, Letter Rip
  phrases, On the Spectrum statements -- so regulars (a pub's weekly
  crowd, a family on its home code) don't get repeats night to night.
  A room's three "already played" lists (`seenQuestionIds`,
  `letterRipPlayed`, `otsSeen`) start pre-filled with the venue's window,
  and new items are written in a batch once a minute. Question numbers
  and phrases only, nothing about players (the /info privacy paragraph
  says so). Rows past the window are deleted by the server. Without the
  table it does nothing. Not covered yet: Country Monkey, Flag Me Down,
  the house set. **Profiler questions and EmpossDurr words joined Nov
  23** (the family noticed repeats over a full game night): both modes
  now draw what the room and venue haven't played first (they used to
  reshuffle everything each game), and their memory kinds (`pf`, `ed`)
  need `venue_memory_more_kinds.sql`; until it's run they're skipped
  and the rest carries on. Groundwork for a possible league (Randy is
  weighing the privacy side: opt-in, nickname only, auto-deleted).
- **Game stats** (Dec 1 2026; Randy: "Should we have any notes/data/stats
  from games?"; `src/services/gameStats.js`, `game_stats.sql`): counts
  about the content, **never who** -- no names, room codes or access
  codes (the /info privacy paragraph says so). One table, a row per
  (kind, item) added to in place: plays, answers, hits, total. Counted at
  each reveal through `setPhoneRecap`'s `stat` field (a question asked,
  how many answered, how many right), plus Medium Rare's picks per answer,
  Pin Drop miles, Letter Rip solves and pot, Flag Me Down flags, Final
  Wagers, and each mode per month (started, finished, ended early,
  minutes). Batched once a minute like venue memory; does nothing until
  the table exists. Read on **/admin "Game stats"** (`/admin/stats`):
  questions playing out of their tier (8+ answers, 30 points off the
  four-choice rates 90/75/55/35%), categories by tier, Medium Rare picks
  (a trap nobody picks), Letter Rip categories, Pin Drop's farthest
  places, the hardest flags and maps, and **Download everything (CSV)**,
  which Randy can hand to Claude for a re-tier. A new reveal gets a
  `stat` line in its recap. Not counted: the social modes, Double Take.
- **`render.yaml`** is the voxopo service written down (Ohio, Node,
  `starter` plan, health check `/api/live-counts`, the two domains;
  secrets typed into Render). The running service wasn't made from it, so
  it changes nothing until someone builds a Blueprint from it; check the
  plan matches Render's first.
- **Hosting:** Render (a paid plan, Nov 2026), which terminates TLS. That's
  why `trust proxy` is set. **Every deploy restarts the server and ends
  every live game** (rooms live in memory), so nothing is merged during a
  venue event -- Randy says when events are.
- **Load and bandwidth (Nov 2026 load test, one 80-player room):** phones
  don't use WebSockets (only the TV does); each phone polls
  `/api/room-status` once a second. Replies took ~1-4 ms, so CPU isn't the
  limit -- bandwidth was: ~1.6 GB/hour, mostly the scoreboard inside every
  reply (it grows with the room, so traffic grew with the square of the
  players). Now replies are gzipped (`compression`), and the scoreboard
  is sent only when it changed (`phoneStandingsVersion`; the phone sends
  back the version it holds and reuses its copy): ~330 MB/hour for the
  same room, headers included. The database is read only when a game or
  board starts and at host login -- never per tap. **/admin "Live
  health"** (`src/services/serverHealth.js`, `/api/admin/health`): rooms,
  phones connected, TVs, requests/second, phone reply time, bandwidth
  this hour, memory, time since the last restart. Counts only, nothing
  about players, nothing saved.
- **Colors live in `public/theme.css`** (Nov 2026): every color the pages
  use is a named variable there (`var(--rm-green)`, or with transparency
  `rgba(var(--rm-green-rgb), 0.15)`), linked first in every page's head.
  Never type a hex color into a page again -- add or reuse a name. The
  first version copied the old ~900 hand-typed colors exactly (checked
  pixel for pixel), so near-identical shades are still separate names,
  to merge when the palette changes. Map, flag and state pictures have
  their colors drawn in and aren't affected.
- **The look (Phase 1 rebrand, Randy, Nov 2026):** **Denim & Gold** --
  deep denim backgrounds, cream text, gold (`--rm-brand`) as the brand
  color for buttons, highlights and the wordmark. **Green means only
  right/correct and red only wrong** (or a destructive "yes"); a timer or
  a mode color is never red or green. Fonts are self-hosted in
  `public/fonts/` (OFL, credited on `/info`): **Bricolage Grotesque** for
  headings and big names (`--rm-font-display`; Randy: "Bricolage FTW!",
  after Fredoka felt too "Comic Sans"), **DM Sans** for everything else
  (`--rm-font-body`). The wordmark (`randomania-logo.svg`, "Rando" cream,
  "Mania!" gold) and the **R!** icon (`r-icon.svg`, favicon, apple-touch
  icon) are drawn from Bricolage -- Randy: "the R! in the right font with
  the right background color is enough." Copy is plain voice ("Join",
  "Pick a game", "Couldn't reach the room. Try again."), no jargon.
  **Phase 2 (built Nov 2026): the read-along TV for Thinking Pants**
  (Randy: "we all wear glasses begrudgingly"). While a Thinking Pants
  game is on, `body.tp-layout` sizes everything to the screen (`--u` =
  1% of the width, or of a 16:9 frame on taller screens), drops the
  boxes, and makes the question about 2.3x its old size (2.6u, 50px on a
  1080p TV; was 22px; the first build's 3.6u was "about 30% too big" on
  Randy's Fire Stick test). The scoreboard is a 30%-wide rail that's
  always on screen: emojis and every badge kept (badges right after the
  name), ▲▼ after a score change, top 8 + "+N more playing", and the
  name is the only thing that shortens. The screens use the `tp-*` pieces
  in `styles.css`; `updateTpLayout` in `app.js` turns the layout on for
  Thinking Pants' broadcasts and off for anything else. The Final Wager
  is shared, so in Country Monkey and Flag Me Down it uses the same
  pieces inside the old boxed layout. **Phase 3** (the other screens)
  started with **the lobby** (Nov 2026): on Randy's Fire Stick the old one
  overflowed, and on a laptop over HDMI it filled half the TV. Now it uses
  the same layout (`ROOM_VENUE` and `RETURN_TO_LOBBY` turn it on): no
  boxes, the mode tiles (`lobby-*`, built by `renderModeElectionTiles` in
  `modes.js`; the phones' tiles are separate) (with 5 or more modes they become a
  grid of cards, icon over name over byline, `.lobby-cards`: 3 wide for a
  9th mode, then **4 wide, filled left to right, top to bottom, the last
  row not centered** (Randy, Nov 24 2026: 3 rows of 4 hold up to 12; it
  brought Double Take back beside Pin Drop; checked at 960x540 and 1080p,
  home and pub, no scrolling; Flag Me Down's byline gets an ellipsis at
  that size); 1-4 modes keep the 2-wide list) with a vote bar and no vote
  count (Randy, Nov 2026: the bar is enough), the scoreboard rail, and a bigger
  QR code (10u, 13u at a pub, where the venue's banner replaces "What
  should we play?"). After several TVs (Randy, Nov 2026: the lobby felt crowded, the
  QR code squeezed) the venue banner is 30% smaller, the mode tiles 10%
  smaller, and the footer sits a little up from the bottom edge (some TVs
  trim the picture's edges). Checked at 960x540 and 1080p, home and pub. **Country
  Monkey** followed (Nov 2026), and with it **Trivi-yeah!**, which shares
  its screens (`switchToQuestionUI`, `switchToCategoryVotingUI`): the
  region vote uses the lobby's tiles; questions use the `tp-*` pieces, with
  the deck (or the venue's logo and name) and "3 / 20" in the small line
  above the question; the picture gets the larger share of the stage
  (Randy: what's crucial to play gets room to breathe; what's only
  informative, like the top bar and scores, stays minimal). Game Over and
  the Final Wager reveal were trimmed to fit 960x540 (no "Game over" line,
  no "-0"). **Flag Me Down** next (Nov 2026): the flag and map in two
  same-size boxes side by side (the map's box holds its place until the
  last clue), the region and capital clues, and the answers get the room;
  "Flag 3 / 15" and the points ladder share one small line on top; no
  "Whose flag is this?" or "Lock in on your phone" (said once). The clock
  stays blank during the clues, as before (a countdown after the map clue
  is parked -- Randy, Nov 2026). **The TV's start screen** and **the venue
  break** followed (Nov 2026): the start screen uses the same top bar,
  footer and right-hand rail (live counts) as the game, with a big code
  box and Show button for a remote (Enter/Go on the stick's keyboard
  presses Show), and the page starts in the new layout (`class="tp-layout"`
  on `<body>`; `ROOM_CLOSED` keeps it on). The break shows the venue's
  logo, "Break time" (the venue's name is already in the top bar), the
  notes big and gold, the heads-up, and a small "x of n are back".
  **Next up (Randy, Nov 2026: pivoting to the streaming device in the
  living room):** the home modes in the new layout. **Profiler** is done
  (Nov 2026): the question and its options, the posted answer ("2 of you
  said"), who said it and the "Who Knows Who" awards get the room; the
  round and the answered/locked-in/ready counts stay small; the phones'
  instructions aren't repeated, except "nobody sees it yet" (that promise
  is what gets honest answers). Awards sit in one row so 8 players fit at
  960x540. **EmpossDurr** done (Nov 2026): who starts the clues (big),
  the accuse vote and the declaration (Randy's vote/declare art kept --
  families missed the switch into a vote before it had its own icon and
  sound), results; the ready/skip counts small and blank until the first
  real count; the clock only in the top bar; no "Active Deck", no how-to
  lines. Also: join announcements ("New player joined") used to queue up
  and run well into a game; now anything over 10s old in the lobby, or
  over 2s old once a game is running, is dropped. **On the Spectrum**
  done (Nov 2026), the last mode: whose answer it is (big) and the
  statement; on the reveal, the bars without boxes (the real answer
  outlined, on top, up to 6 guesses and "+N more"); the round and the
  locked-in/ready counts small, blank until the first count; the clock
  only in the top bar. **Every TV screen is now in the new layout.**
  **The phone pass** (Nov 2026) found the phones holding up at 360x740:
  Thinking Pants' answers had lost their gap (fixed), and the copy got
  tidied -- no "--" in anything players read (a period instead, Randy's
  pick), no "+0" on a Flag Me Down miss, "ready" on both screens for On
  the Spectrum, no "s" on phone countdowns, Country Monkey's vote says
  "Pick a region". Kept on purpose: the card frame around each phone
  screen (Randy: leave for now) and Flag Me Down's map below the clues
  (Randy scrolls). **Avatars** (Nov 2026): Randy's drawings in
  `public/avatars/` replaced the 24-emoji join grid ("my drawn avatars
  only"; no tally of picks). **How many: whatever Randy comes up with**
  (Nov 2026: "the scrolling has emboldened me to continue creating"); he
  adds them in sixes. **Uploading the SVG is all it takes** (Nov 28
  2026, after six uploads sat unused because the list had to be edited:
  "I want to continue adding until I'm blue in the face"): the server
  adds every drawing in `public/avatars/` that isn't written into
  `AVATARS` to its end, A to Z (`src/services/avatarList.js`, which serves
  `/avatars.js` and gives teams their avatars), and the thumbnail Action
  makes its small copy. 40 in the game (Nov 28). **Held back**
  (`AVATARS_HELD_BACK`, files kept): pants (came off at 24), genie (reads
  as Disney's) and fawkes (Randy drew it from a reference and would like to keep it;
  on hold by his choice, Nov 28, until he's drawn a few more -- "maybe I
  won't mind not having it". The mask's design is Warner Bros.' whoever
  draws it, so it's the genie's question if it comes back).
  Randy: the big avatar on the podium "means a lot when it's yours up
  there", which is why the ones that are so-so small stay. The list is
  `AVATARS` in `public/avatars.js` (writing a name there only sets its
  place; any uploaded file joins anyway). **A bigger
  list** (Randy, Nov 2026: growing in sixes; one list for everyone, no
  rotating sets, duplicates allowed since a venue may hope for 100+
  players, and no changing your pick after joining): the join grid
  scrolls in its own box (3.5 rows, so Join stays in view), and tapping an
  avatar picks it, outlined in gold. **No tap-to-enlarge** (removed Nov
  28 2026: the big copy over the screen left players stuck, not sure
  whether it would go away or where to tap; Randy: remove it entirely,
  not on a timer). Small
  places (grid, scoreboards, strips) use a few-KB WebP from
  `public/avatars/thumbs/` (24 drawings: 244 KB instead of 1.2 MB), made
  by `scripts/avatar-thumbs.mjs` and a GitHub Action whenever an SVG is
  uploaded; the full SVG loads only where an avatar is big (the TV
  podium, the Champion card), and a missing thumb falls back to
  it. **Arrivals** (Randy, Nov 2026): a new player in the lobby gets a quiet
  line beside the QR code ("Ace joined", "Eve and Fay joined"), and the
  rail shows them with their avatar. The big avatar "entrance" over the
  stage was built and cut after real rooms: nobody looked at it or
  remarked on it. Mid-game it's the old quiet note.
  A pick travels as `av:<name>` in the old
  emoji slot, and `avatarHtml` draws it everywhere a player's emoji was
  (TV scoreboard, join toast, Profiler names, the phone's strip, badge and
  scores). Anything else in that slot shows as text, so an old phone
  still sending an emoji works. **Game Over: the top 3 as stacked bars**
  (Nov 29 2026; the podium with the winner's big glowing avatar was
  tried and dropped -- Randy: "I thought the avatars need a big show at
  the end... I was wrong. People are indifferent"): three equal bars,
  gold, silver and bronze fills with dark text, each with avatar, name and
  final score, differing only in order and color, nothing flashing,
  glowing or larger. **The winner's real prize is the air horn** on their
  phone ("such a coveted prize in our house"). No "Final scores" title or
  list; the rail has every score. A venue keeps its logo and
  "Thanks for playing at..." line under the podium. No ties: the ranking
  breaks them. The winner's phone shows their avatar big above the
  Champion card. Waiting: a forced test of the trap screens (Randy hasn't
  played them yet; keep it on the list). The scoreboard width is staying
  as is (Randy, Nov 2026: "I wouldn't change a thing"), and the Flag Me
  Down countdown is tabled ("doesn't seem to be necessary").
- **TV design rules (Randy, Nov 2026, after the Fire Stick test) -- apply
  to every TV screen from here on:**
  1. **Say it once.** Don't add information: where something sits, how
     it looks and the data itself say what it is. So the top bar is just
     the logo (plus a pub's name), "Room 1234" (not "Room code") and the
     clock. There's no "Players joined", no game/state pill (the phones'
     side pages have that) and no "Time's up" (the clock at 0 says it).
     The footer is "Scan to join / randomania.tv/play". On the Doubler,
     the wager screen ends at the amount, nobody's "passed", and there's
     no "-0 points".
  2. **Airy.** Text takes no more than ~70% of its container; pictures and
     the board no more than ~70% of the space they have (the board is 84%
     wide and centered, pictures max 28u tall).
  3. **Two sizes of moment.** Splash moments ("Up next / Art &
     Architecture", "Starting Round 2 of 3", DOUBLER!) stay big (5.2u):
     "clean, bold, right-sized". Reading moments are calmer: question
     2.6u, answers 1.7u, tile values 2.5u, scoreboard rows 1.55u.
  4. **Nothing jumps.** The top bar never wraps or shifts. It's small on
     purpose (wordmark 2.2u tall, was 2.8u until the lobby began to
     scroll with 8 modes, Randy, Nov 2026).
  5. **The clock is informational** (Randy, Nov 2026): a number only (no
     "s"), about 80% of the wordmark's height, quiet denim gray
     (`--rm-text-soft`), turning cream for the last 3 seconds with the TV's
     warning tone (never red). One function sets it (`setClock` in
     `app.js`), and its slot is a fixed size, so it appearing or clearing
     never moves the screen (it used to push Country Monkey down).
  6. **No cute filler.** No generic "Thanks for playing!" (TV or phones); a
     venue's Game Over keeps its name and tagline, since that's branding
     the venue pays for. **Emojis** (Randy went through the list, Nov 2026):
     clean, not frivolous. Cut from labels, buttons and status lines
     (end-vote pill, break, sweep and warning toasts, trap result lines
     and the phone's trap banner, Flag Me Down's lock/region/capital
     lines, the Info card's fastest/best, the pun buttons' decorations --
     the puns themselves stay). **Kept:** players' own emojis (and 👤),
     🤫 Shhh while a trap is set, 📍 before a venue's name on phones, the
     sound buttons' speaker icons, Profiler's award emojis (🎯 🔍 📖 🌀
     💞), the Game Over medals 🥇🥈🥉, ⚠️/❌ on error messages (the phone
     also uses ⚠️ to spot an error reply), EmpossDurr's designed silly
     moments, and emoji fallbacks that show only when an SVG is missing.
     New emojis need a reason to exist.
  7. **One centered column** when a screen stacks pictures over answers
     (Flag Me Down): every row shares the same edges.
- **Env vars:** `DATABASE_URL`, `ADMIN_PASSWORD`, `PORT`.

### The three devices

| Route | File | Role |
|---|---|---|
| `/` | `public/landing.html` | Role picker hub |
| `/host` | `public/host.html` | Host enters an access code and gets a room code |
| `/tv` | `public/index.html` + `public/app.js` | The shared TV screen |
| `/play` | `public/play.html` | Each player's phone |
| `/info` | `public/info.html` | Rules, TV setup, privacy, about |
| `/admin` | `public/admin.html` | Manage access codes, reset rooms |

**TV hardening (Nov 2026; Fire TV sticks are common, and hotels, schools
and libraries can block things):**
- **Fallback connection.** The TV normally gets everything over a live
  connection (WebSocket). Before this, if it dropped, the TV froze until
  someone reloaded. Now every TV message is numbered, and the room keeps
  the last 150 (`room.tvLog`, `broadcastToRoom`). If the live connection
  never opens (5s) or drops, the TV checks in twice a second at
  `/api/tv-events` with the last number it saw, and retries the live
  connection every 15s, which picks up from that number. If it falls too
  far behind, it gets a fresh snapshot (`tvSnapshotMessages`, shared with
  `REGISTER_SCREEN`). A TV on the fallback counts as connected for the
  phones' sounds and /admin health (`tvIsConnected`). Tested: a fully
  blocked network, a mid-game drop and recovery (no message missed or
  repeated), and a normal network (the fallback never fires).
- **Full screen and staying awake.** Pressing Show on the TV goes full
  screen and asks the device to stay awake (Wake Lock, taken back when
  the page returns). A Full screen button in the top bar gets back in
  after Back/Esc; it's hidden while full screen.
- **Installable.** `public/tv.webmanifest` (TV page only, opens `/tv`
  full screen): Chrome/Edge on a laptop offer to install it as an app.
  There's no service worker and no offline copy on purpose, since a TV
  running an old page against a new server would break.
- **Parked:** the TV shows its own code and the host's phone links it (no
  typing on a remote), and a Fire TV app (a wrapper around the website),
  pending Randy's Fire Stick test. Raspberry Pi box: dropped (Randy wasn't
  impressed with the family's). Hosting at a hotel: bring a laptop plus
  HDMI, and a phone hotspot as backup. Phones don't need the venue's
  Wi-Fi at all.

The TV's start screen shows live counts (rooms open, people playing) from
`/api/live-counts` -- numbers only, never room codes, since a code is the
only lock on a room (Randy chose counts over a list of lobbies).

The flow: access code → host's phone → room code → typed into the TV → players
join on their phones via the TV's QR code or `/play`. **Joining and voting
are separate** (Randy, Nov 2026): the join screen is just room code, name,
emoji and Join (the phone sends `NONE` as its vote); the lobby is "Pick a
game" (a tap is your vote, shown on the TV right away) and Start. One game
on offer is still picked for you. **The lobby clock is 300s** (restarted by
every join; was 60s -- Randy, Nov 28 2026: players joining needed more
time; Start still moves the room along). **Vote dots** (Nov 29 2026): in the lobby the TV rail puts a yellow dot
beside everyone who has voted, like the answered dots in a game, so the
room sees who's holding things up (`voters` on `VOTE_UPDATE`).
**Nobody picks, nothing starts:** if the
lobby clock runs out with no votes, the room waits (`lobbyWaitingForVote`,
the TV says "Pick a game on your phone"), and the first vote restarts a
15s clock so others can weigh in (`lobbyVoteCast`); Start with no votes
answers "Pick a game first." Before this, a room with no votes started
whichever game came first in the list. The in-room QR code is
drawn on the TV for that room (`/play?room=1234`), which fills the room code
in on the phone (still editable). It's drawn by `public/vendor/qrcode.js`
(qrcode-generator 1.4.4, MIT -- keep `public/vendor/qrcode-LICENSE.txt`;
credited on `/info`), copied into the repo so nothing is fetched from outside.

**Phone side pages** (Randy, Oct 2026): kids on a school trip played with
no TV at all, so the phone grew a page on each side of the game, in the
order How to play | Room | Game | Info. **How to play** (Nov 2026, Randy:
"Let's build this. I love it.") is past Room: three or four plain lines
for the game on right now (the lobby gets "How RandoMania! works"),
`HOW_TO_PLAY` in `play.html` -- a new mode needs its card there. Swipe left (or tap the dots in the top strip)
for **Info**: where we are (mode, question/round/flag x of y, tiles left),
a **last question** card in the quiz modes (the answer, "2 of 5 got it",
who was fastest -- Flag Me Down names the earliest-clue scorer -- and how
you did; Doubler/Hot Seat tiles say how the picker did), set by
`setPhoneRecap` at the same moment the TV reveals, tagged with
`room.gameEpoch` so a new game starts clean; your own stats (right x/y and hit rate in every quiz mode -- "out of" is
the server's `questionsFaced`, a Doubler/Hot Seat counting only for its
picker -- answered first / fastest right,
people found, bullseyes -- they only change when an answer is scored), and
the scores, showing the standings the TV was last sent
(`room.phoneStandings`, captured in `broadcastToRoom`), never live scores,
so they can't give away who's right before a reveal. Those counters and the
mode titles used to sit atop each game screen ("Active Match Question" was
dropped outright). Swipe right for
**Room**: the room's QR code and code (a friend scans in from your phone)
the Sound setting, **Vote to end this game** and Leave Room, which asks first (it used to sit under the answers on every
screen and got bumped in fast play). The final "yes" of leaving or voting
to end is solid red (`.btn-danger`), unlike the outlined button that opens
it (Randy, Nov 2026: the two looked alike). Vote to end (Randy, Oct 2026): no
game leader, so ending early is a room vote -- more than half the players
(`endGameVoteFor`), votes can be taken back, and it goes straight to the
lobby. **After Game Over** the TV shows how the room is leaning, Play
again vs Main menu, as two gold bars stacked on one edge, each with its
count, and "x of n voted" under them (Randy, Nov 2026: in a bigger room
people can't tell each other what they want; stacked so they compare at a
glance, and here the counts matter as much as the bars); the TV shows a small "x of n needed" pill while votes are in. The game page keeps only what changes
what you'd tap; a thin strip on top keeps your emoji, name and score.
Swipes starting within 30px of either edge are ignored (iPhone Safari's
Back/Forward), and a side page closes itself whenever the player has
something to do (`scoresActionKeyFor` in `play.html`; a new phone-input
moment needs a line there). Rule of thumb: **the phone tells you about
you; the TV tells everyone about everyone** (the scores page is the one
tucked-away exception). **Final Wager on the phone** follows the TV's
reveal: the answer when the TV shows it, your answer, and your own result
once the TV reaches you (`finalWagerRevealFor`); the same line sits on the
Game Over card (the leader is revealed last, just before Game Over) and the
Info card gets the Final Wager once every result is out. A full phone-only room
(reveals on phones, no TV page) is not planned. Answer picks show white
until the reveal paints them green/red, with no right/wrong text under
them (`.picked`; votes keep green; Doubler and trap lines stay). **Phone
sounds** (Randy, Oct 2026: phone-only play "feels too quiet"; then "should
always be on" with a way to turn them down): your right/wrong sting at the
reveal and a ping for your turn (pick, Doubler wager, trap, On the Spectrum
target) always play; the last-3-seconds warning and the break's return
chime play only with no TV (the TV already plays them for the room). Each
phone picks Off / Low / High on the Room page (localStorage
`randomania_sound`). The server sends `tvConnected` and
`clock`. The sting/ping are short tones made in the page (no downloads on
mobile data); uploading `public/audio/phone-right.mp3`, `phone-wrong.mp3`
or `phone-turn.mp3` replaces them, no code change. The warning is the TV's
`answer-warning.wav`. iPhones in silent mode stay silent.

## Game modes

**Adding a mode to the lobby:** one entry in `public/modes.js` (name, short
blurb, tag, color, emoji, icon file) plus its key in `GAME_MODE_KEYS` in
`gameEngine.js`. The TV and phones both build their 2-column mode tiles from
that one list. Mode icons are Randy's art at `public/modes/mode-*.svg`, with
the emoji as a fallback until a file exists.

Mode keys are used in room votes and in `gameEngine.js`:

- **Game length: 12 rounds for every quick quiz mode** (Randy, Nov 29
  2026: "a clean rule to govern all"; it was 16 for two days, then Dec 1:
  "I was wrong about 16 being the perfect number... 12 is the right
  number" -- he'd been chasing more Pin Drop photos, and 16 made the quick
  modes feel "LOOONG"; don't move it again without him): Trivi-yeah! (3
  per tier), Country Monkey, Flag Me Down (4 easy, 4 medium, 4 hard),
  Medium Rare (4/4/4) and Pin Drop (world 4/4/4 with a landmark photo
  every third round; local maps 3 per difficulty, and a local map needs 12
  places to be offered). Profiler plays 12 too.
- **MEDIUM_RARE** (Medium Rare, no hyphen; built Dec 1 2026; Randy:
  "Social meets trivia?! Lovely"): right, and rare. A question with many
  right answers ("Name a country that borders Germany") shows **8 answers,
  5 right and 3 wrong** (Randy chose 8 over 10 or 12: it reads on the TV
  and a phone, and three good traps a question keeps the writing honest),
  and everyone taps one, locked in. **Scoring: the rarer, the riskier.**
  A right answer is worth 1,000 split among everyone who picked it; a
  wrong answer costs -1,000 split the same way (Randy: "I like punishing
  wrong answers. It keeps us honest. If you want to just play trivia, we
  have Trivi-yeah!"); no answer scores 0; scores can go below zero. A
  30s backstop, and the round ends 1s after everyone has picked (Randy).
  The reveal (8s): the wrong ones dim with a red edge, the right ones show
  who picked them and their points, and a lone find gets a gold line
  ("Only Bea found Kumquat"). 12 rounds, 4 per difficulty, unseen
  questions first (`room.mediumRareSeen`, room memory only so far). The
  lobby offers it once every difficulty has 4 questions
  (`src/services/mediumRare.js`). **Content:** `content/medium_rare.csv`
  (difficulty, topic, question, right and wrong separated by `|`, added,
  retired, notes), checked by `content/build.mjs` (exactly 5 and 3,
  answers up to 24 characters, no answer in its question) into
  `content/sql/medium_rare.sql` (its own table). **Writing rules**
  (Randy: "I don't want to start fights"): facts that won't change; wrong
  answers that stay wrong forever (another artist's real album -- the
  Gorillaz question's traps are Damon Albarn's Blur and solo albums --
  never a made-up title); finished things only ("the six stars of
  Friends"); no water borders or contested records. Titles, names and cast
  lists are facts (no album art, photos of people or lyrics). Later: map
  rounds from the maps already drawn. Bylined "Right, and rare, pays most";
  no icon yet (🥩 until `public/modes/mode-medium-rare.svg` exists).
- **TRIVI_YEAH** (Trivi-yeah!): **pick a topic, 12 questions** (Randy,
  Nov 2026: "the module that started it all" had been lost; revived, with
  the house set folded in). The topics are the Thinking Pants categories
  with at least 3 questions at every tier and not switched Off (the
  venue's dial wins, as on the board), so the mode grows with them. The
  list, top to bottom: the venue's house set (if the code has one,
  titled with the venue's name), **"Surprise me"** (Randy: "you surprise
  me!"), then the rest **A to Z** (Randy, Nov 28 2026). Phones pick from a
  list (40s, was 20 -- Randy: "We need more time"; changeable; it
  closes 2s after everyone has picked); the TV shows only the topics
  someone picked, with gold bars, then "Up next: <topic>" big. Ties and
  no votes are broken at random, and "Surprise me" lands on a random
  topic. 16 questions, 4 per tier, easy to hard, never two with the same
  answer or picture; no Final Wager (Randy: a quick round). **Play
  Again keeps the topic** (`room.triviaReplayTopic`) with fresh
  questions. A room remembers the Thinking Pants questions it has seen
  (`room.seenQuestionIds`, shared with the Thinking Pants board), so a
  topic game and a board don't repeat each other while fresh ones last.
  Every code gets the topic pick, its house set first if it has one
  (the pub-only "house set, no topic pick" rule was dropped with the
  HOME/PUB split, Nov 2026: a venue that shouldn't have general topics
  leaves Trivi-yeah! off its mode list). **The house set as a topic** (the venue's own
  game, Oct 2026's "1.0" pub-test build) keeps its own rules: the
  `HOUSE_<NAME>` category, the same questions as the Thinking Pants house
  column, available even with the house column Off. Easy to hard by
  tier, up to 20 a game
  (`HOUSE_TRIVIA_MAX_QUESTIONS`, about 8-10 minutes); Play Again picks up
  the questions this room hasn't played (`room.houseTriviaPlayed`, room
  memory only), then starts over. The Thinking Pants house column keeps its
  own count, so a question can come up in both (Randy: fun to watch someone
  miss it twice). Branding (`venueBrand`, only when the house set is the
  topic, `isHouseTopic`): the venue's logo on its tile with
  "at <venue>" as the byline, logo + "Trivi-yeah! at <venue>" atop each TV
  question, a big logo and "Thanks for playing at <venue>!" (+ tagline) on
  the TV's Game Over, and the thanks on the phones. No venue banner during
  play (Randy). /admin shows how a set plays ("plays all 16 in one game")
  and warns under 8. The old general decks (`game_mode = 'TRIVIA'`, kept as
  a legacy name) stay in the database but are no longer played.
  **Venue breaks** (`access_codes_breaks.sql`; Randy, Oct 2026): a code can
  set breaks of 2, 5 or 10 minutes (Off by default; "Fill in pub defaults" sets 10) with up to 10 one-line
  notes (deals, event news, facts about the bride). A break comes between
  Thinking Pants rounds and after a Trivi-yeah! game (once the room has
  voted what's next) -- never mid-game, and no venue banner during play.
  TV: the venue's big logo and the notes, big, rotating every 10s (no QR
  block -- Randy: the messages get the space), who's back; phones: the
  clock and an "I'm back" button. At 30s left the TV and phones say "Back
  in 30 seconds" with a chime (`break-return.mp3`, cut from
  `cat-select.wav`, Randy's pick). No game
  leader: it ends on its own clock, or as soon as everyone taps I'm back
  (`runVenueBreak` / `endVenueBreak`, game state `VENUE_BREAK`).
- **TRIVI_YEAH_II** (shown to players as **Thinking Pants**, renamed from
  "Trivi-Yeah II"; the internal key and `game_mode` value kept the old name):
  a Jeopardy-style board with 3 rounds, the Doubler
  (wagering + side bets), column-sweep bonuses, and a Final Wager closer.
  The picker gets 30s to choose a tile, then a random one is picked; a
  picker who leaves hands the pick to someone still in the room. The answer
  clock grows with the tile, 12/14/16/18s (Randy, Oct 2026: room to
  deliberate), and ends as soon as everyone has answered.
  **Column sweep:** every tile in a category right, speed doesn't matter;
  a winning Doubler side bet counts as right, passing or not betting
  doesn't, and a Hot Seat you were locked out of is skipped (still need the
  other 3). +400 to every sweeper.
  **Traps:** a *lone* column sweep in round 2 or 3, with tiles left on the
  board, lets the sweeper secretly hide one trap (Pants on Fire / Hot Seat /
  Wedgie) or decline; 30s, then no trap. Secret by design: nobody learns
  whether or where until it's picked. No carry-over, and a trap on a
  Doubler fizzles silently, as does one picked by its own setter (Nov
  2026, caught by the bot test: Wedgie read "if Ace misses it, Ace
  collects the points"; mostly the 30s auto-pick landing on it). Trap
  names and the setter's tile grid are gold, not red: a trap is a
  twist, not a wrong answer. Trap icons are Randy's art in `public/traps/`
  (`trap-setting`, `trap-pants-on-fire`, `trap-hot-seat`, `trap-wedgie`
  .svg), used on the TV and phones, with emoji fallbacks if one's missing.
  **Risk It All** (Randy's son's idea, Oct 2026): the Final Wager's wager
  box has a pun button per mode ("Bet Your Pants!", "Go Bananas!", "All
  Flags Flying!") that only *fills in* your whole score -- you still press
  Lock In and can type over it -- with campy quips and a "Right: x · Wrong:
  y" line; an all-in wager gets an "ALL IN!" stamp on the TV reveal and
  its own result line on the phone. **Max Bet** on a Doubler (Randy, Oct
  2026): "Pants on the Line!" fills in the most you can wager, same rules.
  **Round 3 Doublers double the side bets**, win or lose: each bettor
  stakes 2x the tile (`multiplier` on `ty2.doubler`). A leveler, so the
  rest of the room can catch up on someone else's Doubler; the picker's
  own wager is never doubled (Randy, Oct 2026 -- the first build doubled
  the picker's wager, a misunderstanding).
  The answer clock is 40s (Randy: "needs 10 more seconds"), music over the
  last 30. **Final Wager questions** (`trivi_yeah_ii_final_wager_content.sql`,
  133; 46 added Nov 2026): typed answers, each with a **"second-cousin" clue** -- one that
  takes knowledge and reasoning to turn into the answer, never the answer
  itself (Randy, Nov 2026: "...also names the top bone of your spine" for
  Atlas, "the same Latin word as the chemical symbol Ag" for Argentina).
  Aim for 250-350 difficulty on average; a famous fact alone (the painter
  who cut off his ear) is too easy, and a capital city is never the clue
  unless it's the point. 17 of them (about 1 in 8) are **picture
  questions** -- a flag, landmark, painting or logo (`visual_asset`),
  shown once answering opens, still with a knowledge clue. No guard
  against a picture that was on the board earlier (Randy: rare by
  definition, "and fun if encountered").
  Categories are listed in `TRIVI_YEAH_II_CATEGORIES`. Every category needs a
  full pool for every tier (the engine fails fast if one is incomplete).
  **Board draw:** deeper categories come up more often (Randy, Oct 2026).
  Depth = questions at a category's thinnest tier; weight = its square root,
  so 4x the depth shows up about 2x as often (a nudge, not a takeover). No
  general category appears twice in one game, and no two tiles on one
  board share an answer or a picture (two Apple logos, an Art picture's
  artist and title questions). Growing a category raises its
  share on its own, with no setting to touch.
  **Category dial** (Randy, Oct 2026): on /admin each category is
  **Off / Normal / Boost** (`thinking_pants_category_settings`, from
  `thinking_pants_category_settings.sql`; no row = Normal). Boost doubles
  the draw weight on top of the depth rule -- for a new category, to get
  the family's verdict fast (Art), or one that rarely turns up (Logo My
  Eggo starts on Boost: Randy's youngest had found one logo in several
  games). Off keeps the questions but never draws the category. Three
  settings on purpose, not a slider. **Per venue** (Randy, Nov 2026:
  boosting state capitals for his youngest boosted them at every venue
  too): each access code's **Categories** button on /admin sets Default
  (follow the global dial) / Off / Normal / Boost for that code's rooms
  only (`access_code_category_settings`, from
  `access_code_category_settings.sql`; no row = Default). The room
  remembers which code opened it (`room.accessCode`) and the board reads
  the venue's settings live, so a change applies from the next board.
  /admin warns under 9 categories on (a game uses 9, so some repeat); a
  venue whose settings can't fill a board falls back to the global dial
  rather than breaking the game. Main use is Off (no College Athletics at
  a library night).
  **Regional categories** (Nov 2026): a category marked `regional: true`
  in `TRIVI_YEAH_II_CATEGORIES` is **Off everywhere** (no global dial row
  = Off, not Normal) **until an access code's Categories button turns it
  on**, so a local category never lands on a board in another state (the
  "no insider knowledge" rule); Trivi-yeah!'s topics follow the same dial.
  The first is **"We Are..."** (`content/we_are.csv`, key `WE_ARE`, 120,
  30 per tier; Randy: "where everyone bleeds blue and white"): Penn State
  -- the university and its campuses, football and other sports, THON and
  the Creamery, alumni with second-cousin hooks, Happy Valley and around.
  **The 2011 scandal is off limits** (Randy agreed); Paterno's coaching
  stays. Rows Claude was less than sure of say "Verify" in `notes`.
  Name options Randy was offered: Happy Valley, Nittany Knowledge, Blue &
  White, Lion Pride.
  **Direction (Randy, Oct 2026):** new general trivia goes into Thinking
  Pants categories, which Trivi-yeah!'s topics now draw on too. The old
  general decks (`game_mode = 'TRIVIA'`) aren't played.
- **COUNTRY_MONKEY**: **maps only again, 16 a game** (Randy, Nov 29 2026:
  "Family wanted a certain thing, and I messed it up with 'upgrades'";
  `COUNTRY_MONKEY_MIX = { COUNTRY: 16 }`), and the **Final Wager is a map or
  a body of water** (`COUNTRY_MONKEY_FINAL_WAGER_TYPES`). The flag, water
  and landmark questions stay in the database and in Thinking Pants. What
  follows is the history: a geography quiz for the geography nut, built from
  question *types* (the row's `subcategory`) mixed by `COUNTRY_MONKEY_MIX`
  in `gameEngine.js`: 12 maps (`COUNTRY`), 3 flags (`FLAG`), 2 landmarks
  (`LANDMARK`), 3 water (`WATER`) per 20-question game (the game's length
  is the sum of the mix). History: Randy's 15-question start was 10/3/2
  ("my hunch is more countries"), then a flag slot became a landmark test.
  Future types (capitals, skylines) are a new subcategory plus a number in
  the mix. A type a region lacks is topped up with maps; a game never
  repeats an answer.
  - Maps: 1200x900 WebP (quality 85) in `public/maps/`, from one SVG master
    Randy keeps on his computer (only the WebPs go in the repo);
    `country_monkey_new_maps.sql`, 6 hand-picked wrong answers each
    (neighbors, look-alike names).
  - Flags: `public/flags/` is the flag-icons set (MIT -- keep
    `public/flags/LICENSE`; credited on `/info`); `country_monkey_flags.sql`.
    All flags are fair game (territories, regional flags, organizations);
    files that are just a parent country's flag are left out. Wrong answers
    are look-alike flags, never a near-twin (Chad/Romania, Monaco/Indonesia).
  - Water: `public/water/` (same recipe as the maps);
    `country_monkey_water.sql`, wrong answers of the same kind of water.
  - Landmarks: `public/structures/`, Randy's 132 photos of buildings and
    natural wonders, 1500x1000 WebP (quality 85). `content/landmarks_source.py`
    is the master list (answer, regions, difficulty 1-4, 6 look-alike wrong
    answers, alternate names) and writes both `country_monkey_landmarks.sql`
    and the Thinking Pants sheet `content/landmarks.csv`. Asks for the
    landmark, not its country (the country is nearly free points and would
    block that country's map). Africa (16) and the Middle East (22) are the thinnest regions.
  - Each SQL file only replaces its own subcategory, so they run
    independently. 5 regions + World Wide (Africa, Europe, Asia & Pacific,
    Middle East, Americas); `WORLD` rows (UN, Antarctica) are World Wide only.
  Every game closes on a **Final Wager**
  (shared with Thinking Pants): an unseen map, flag, water feature or landmark
  (equally likely) from the region played, answered by typing. Every type draws from the
  easier half of the middle difficulty levels (Randy's call: the easiest
  are a flat finale, the hardest too obscure to type, and "I want all to
  have a chance at glory!"). Typos are forgiven, `accepted_answers` holds alternate
  names (Swaziland, Burma, ...), and a near-miss that is really a different
  country ("Niger" for Nigeria) is never accepted. **One clue** can be
  bought on your phone for half the winnings (`COUNTRY_MONKEY_CLUE_COST`):
  map or flag -> the capital (from `flag_me_down_countries`), landmark ->
  where it is (`hint` column, written by `landmarks_source.py`), water -> a
  place it touches (`country_monkey_clues.sql`, re-run after the water
  SQL). No clue on file (a territory's flag) -> no button. Clues are data
  (`hints: [{ kind, label, cost, text | imageUrl }]`), shared with Flag Me
  Down's Final Wager. The same maps power the **Country Monkey** category
  in Thinking Pants (`trivi_yeah_ii_country_monkey.sql`, 120 maps, 30 per tier;
  grown from 80 in Nov 2026 with maps already in the repo).
- **The answer spread** (Randy, Oct 2026, after his brother said the
  phones made the TV easy to ignore): when time's up in Trivi-yeah!,
  Country Monkey, Thinking Pants and Flag Me Down, the TV's answer buttons
  fill to show how the room split -- **fills only, no names or counts**
  (Randy's call) -- and a one-second beat later the right answer lights
  up (`answerSpreadFirst`, `ANSWER_SPREAD`, `drawAnswerSpread`). Answers
  are locked during the beat, and phones learn the answer only at the
  reveal. A Doubler or Hot Seat's spread is out of one (the picker).
- **Question pictures** (any mode) are shown on the TV *and* phones, fetched in
  the background before they're needed, and served under a disguised address
  (`/q-img/<random>`) so a filename like `nigeria.webp` never reaches a phone.
  A Thinking Pants board only picks categories that have every tier in the
  database, so a category's code can ship before its SQL is run.
- **EMPOSSDURR**: impostor social deduction. Impostor selection is
  *intentionally* pure random every round, not a rotation. Don't "fix" it.
  Words, unlike impostors, avoid repeats: a room (and its venue, the
  last 28 days) gets words it hasn't played first (`room.empossdurrSeen`,
  Nov 23). **Deck cleanup** (Nov 25, `empossdurr_cleanup.sql`; Randy:
  about 15% "aren't that great"): 29 words out (live: 580 after the
  dedupe; the live deck had ~80 words the repo's files don't). Out: words with
  nothing to hold on to (BIG BROTHER, WINNER), insider or room-souring
  ones (TRUMP and CLOSET -- Randy: drop them -- SPRING GROVE, HEISENBERG),
  ones too hard to clue aloud (DEJA VU, YAWN) and near-twins (MITTENS
  beside MITTEN). New clues for words whose clues pointed to another
  meaning (DOCTOR "pepper, house, strange", ICE CUBE "rapper"): the
  impostor sees one clue, so a pun clue leaves them lost, not bluffing.
  BIGFOOT had BACKPACK's clues by mistake. The words are re-read at each
  game start (like On the Spectrum's), so Neon changes need no restart.
  The removed words and their clues are listed in the file's header.
  **Ideas after Thanksgiving (Claude, Nov 25; pinned Dec 2 -- Randy: "I
  think not, but I don't want to forget previous notes"):** a typed
  declare the server checks (typo-forgiving, like the Final Wager) in
  place of the room's yes/no vote on it -- "the server decides" -- with
  the guess and the word big on the TV; the clue order on the TV; the deck
  in a spreadsheet with a retired column like the trivia sheets; maybe,
  later, a category hint for the impostor instead of one random clue.
- **ON_THE_SPECTRUM**: guess where a player landed on a slider. Its
  judgment-call statements include political ones ("Ronald Reagan was a
  good president", "Labor unions are good for workers") **on purpose**
  (Randy, Nov 2026): in families they've been funny and informative, part
  of healthy conversation. Unlike Profiler, there's no no-politics rule
  here, so don't retire them. It's a home mode, not a pub one.
  **The subject scores too** (Randy, Nov 29 2026, after family pushback
  that being read well earned nothing): the average of what the guessers
  scored that round, a miss counting 0, rounded -- tops out at 7 like a
  bullseye and doesn't grow with the room. The TV shows "Anna +5 · the
  room read you"; only the subject's phone says it. **Statements are worded
  in the affirmative** (`on_the_spectrum_affirmative.sql`, 17 rewrites,
  Randy runs it: "Money can't buy happiness" -> "Money can buy happiness";
  agreeing with a "can't" was a double negative the family found hard;
  "overrated/underrated" left as is). New statements: affirmative only.
  The phone's Disagree/Agree labels are brighter and bigger (most of the
  family hadn't noticed them).
  Statements: 80, then +119 (`on_the_spectrum_statements_batch_3.sql`,
  Nov 2026, after Randy saw repeats). A room doesn't repeat a statement
  until it has seen them all (`room.otsSeen`; picks used to be random
  every round), and the list is re-read at each game start, so new rows
  show up without a restart.
- **PROFILER**: home mode, 4+ players. Each round everyone privately answers
  a question about themselves, the TV posts the rarest answer given ("2 of
  you said X"), and everyone picks who said it. Questions live in their own
  `profiler_questions` table (`profiler_questions_seed.sql`), not in
  `questions`. Scoring: a perfect read is 6 points split across the people
  to find (+2 bonus when there were 2+), and +2 open-book for each person who
  found you. Each reveal waits for everyone to tap Continue (60s backstop),
  so the room can talk it over. Ends on a "Who Knows Who" awards screen
  before Game Over. The pool is 390 questions (`profiler_questions_seed.sql`
  + `profiler_questions_batch_2.sql` + `profiler_questions_batch_3.sql`,
  Nov 23 after a full family game night showed repeats), balanced
  130/130/130 across intensity 1/2/3 because each game cycles light ->
  medium -> deep. A room asks questions it (and its venue, the last 28
  days) hasn't seen first (`room.profilerSeen`). The coffee question
  has "Black with an ice cube" (Randy's order).
- **Thinking Pants geography categories:** Country Monkey (maps), **Flag Me
  Down** (flags, `trivi_yeah_ii_flag_me_down.sql`, 120), **Wet Pants**
  (water, `trivi_yeah_ii_wet_pants.sql`, 112) and **Wish You Were Here**
  (landmarks, `content/landmarks.csv`, 132; a postcard name because it has
  natural wonders too) -- the cross-play with Country Monkey is deliberate.
- **LETTER_RIP** (Letter Rip; the name is final -- Randy: "Oh, it's
  perfect. Keep!"; built Nov 2026): a phrase-solving race. Randy wanted Wheel of Fortune,
  RandoMania!-style; the wheel was dropped on purpose (wheel + letter
  board + phrase is that show's format) and a **shrinking pot** replaced
  it. 6 puzzles a game, one per category. Puzzles live in a spreadsheet,
  `content/letter_rip.csv` (Randy: "This one has legs"). `build.mjs` checks
  it and writes `content/sql/letter_rip.sql` (its own table): 2,770 puzzles
  in 79 categories (Nov 2026: 102, then 600, then 1,200 after the family
  played four games in a row, then +300 in 10 new categories -- Deep Blue
  Sea, Wild West, Under the Hood, Toolbox, Getting Dressed, Science Lab,
  Strike Up the Band, Pirate's Life, Farm Fresh, Prime Time; "Easily a
  Mom favorite" -- then +500: those 10 topped up to 40 and 15 more,
  Creepy Crawlies, Head to Toe, Jet Set, Squeaky Clean, Lights Out, Rise
  and Shine, Winter Wonderland, Castle Life, Shop Till You Drop, Dino
  Mite at 30, Pet Shop, Bake Sale, Say Ahh, Movie Night, Money Talks at
  20; then, Nov 25, those five topped up to 30 and 12 more at 30:
  Bundle of Joy, Wedding Bells, Grandma's House, Rainy Day, Hometown
  Diner, Lost and Found, Mail Call, Junk Drawer, Garage Sale, Gone
  Fishing, Going for Gold, Arts and Crafts -- "a favorite, and we can't
  have too many"); then, Dec 1, 12 more at 30 (2,770 in 79): Coffee Break,
  Spa Day, Fire Up the Grill, Signs of the Times, Tech Support, All
  Aboard, Fall Harvest, Pizza Night, Gym Rats, Spooky Season, Spring
  Fling, Sleepover). New categories freshen games most, since a game draws 7 different
  ones. 2,000 was the aim; more is always welcome. Play Again avoids
  puzzles this room has played (`room.letterRipPlayed`). Each round,
  everyone secretly picks one letter on their phone at once, and **can
  change it until the round closes** (Randy's son, Nov 2026: a second
  chance for a mis-key, no confirm step; a change in the 2s all-picked
  beat restarts the beat). The phone and TV boards break lines by one
  rule (12 letters and spaces a line, a longer word on its own;
  `letterRipLines` in `app.js`, `lrLines` in `play.html`), so they always
  match, and blank tiles were lifted a shade (family: "a touch dim"). The pick
  clock is 15s and the reveal holds 6s (Randy: "pace is VERY fast" at
  12s/4s; the reveal is when people think about solving). A round ends
  early once everyone has picked. Every hit scores 100 per time it appears, **split among
  everyone who picked it**. Only the **2 most-picked hits** light on the TV
  each round (more players would empty the board too fast), with "E 3
  picked"; if nobody hits, one free letter. Your own picks stay on your
  phone as a bank: green (with x2 for repeats), red, gold outline once on
  the TV. The pot starts at 1000 and **holds until the first letters
  drop** (Randy, Nov 2026: "No one can guess from blank tiles alone"),
  then shrinks with the share still hidden after that first reveal
  (rounded to 50, min 100). **One solve a puzzle**, typed,
  spelled exactly (no typo forgiveness; capitals, spaces and punctuation
  don't matter). There's no confirm step (Randy cut it: "an extra step in a
  FAST game"). A wrong solve costs the current pot (never below 0), and the
  TV says who guessed wrong. The game doesn't pause while someone types,
  since a pause would hand one player control of the room. Pot and letter
  points stay as built (Randy: no bigger pots per puzzle, and no target
  for total points; the pub tally will use placements).
  **The Spotlight** (built Nov 2026; answers Randy's wish for "an input
  mechanic to move something on the screen") is a 7th, wager puzzle after
  the six. Its phrase is a long one (14+ letters, 3+ words) from a category
  the game hasn't used.
  - **Wager:** everyone wagers up to their own score or the room's
    **floor**, whichever is bigger. The floor is half the average score,
    to the nearest hundred, at least 100 (Randy: "Let them play!"). It
    counts for everyone, so a player at 100 is never worse off than one at
    0, and a wrong answer never drops anyone below 0.
  - **Tap rounds:** 4 rounds of 10s. Each phone taps a hidden tile, and
    that player's avatar jumps onto it on the TV. A tap, not a drag, so
    phones still poll and nothing new is needed. **One tap a round, and
    it locks** (Randy, Nov 2026: when moving was allowed, "everyone is just
    spamming tiles").
  - **Flips:** every spotlighted tile flips, up to 3 a round, the most
    popular first (ties at random). With 2-3 players everyone gets their
    own pick; a crowd has to agree. A flip shows that one square, not
    every copy of the letter. If nobody taps, one random tile flips.
  - **Payout:** lock in a solve any time. The phone's answer box stays
    open from the first tap round, and what you've typed is saved as you
    go: if the clock runs out before you press Lock in, it counts at 1x
    (Randy, Nov 2026: answers seemed to get dropped, and it wasn't clear
    you could guess any time). Right pays 2x the wager before
    any flip, 1.5x after one, 1x after that. Wrong (or no answer) loses
    the wager. Answers stay secret until the results, which run lowest
    score first (the leader last), then Game Over.
  - **Pace:** a round ends early once everyone who hasn't locked in has a
    tile lit (after a 1s beat). A 45s last call follows the flips (was
    10s, then 25s; Thanksgiving 2026: +20 "to allow for typing and
    thinking"); it's skipped once everyone has locked in.
  - The numbers are `SPOTLIGHT_*` in `gameEngine.js`, first guesses.
  - **First family verdict (Nov 2026):** four games in a row; Randy's wife
    "said it's everything she'd want in a game." Randy's icon
    (`mode-letter-rip.svg`) is staying. **Top content need: many more
    phrases** (2,410 so far). **Tiles jumping** (fixed Nov 2026): the
    stage is centered top to bottom, so the line under the board changing
    height ("3 / 4 picked", the letter chips, the solver) moved the whole
    board; that line (`.lr-foot`) now keeps one height. After one-tap
    locks, the Spotlight "played better. Much better" (Randy).
  - **Open: green keys the player didn't pick** (Randy, Nov 2026: "some
    letters on the phone keypad were green when NOT selected"; he'll play
    more to pin it down). Green means "your pick, in the puzzle". Leading
    guess: a letter picked in an earlier round of the same puzzle that hit
    but wasn't one of the 2 the TV lit, so it stays green in the bank
    while the TV board doesn't show it, and reads as never picked. Each
    puzzle starts with a fresh bank (`lr.banks`), so it shouldn't carry
    over from the last puzzle. Check: which round, which letters, and
    whether those letters were on the TV.
- **PIN_DROP** (Pin Drop, a working name -- Randy will name it once he's
  seen it play; built Nov 24 2026): find it on the world map. **12 rounds**
  (8 until Nov 28 2026; Randy: "this could easily be 12"), easy to hard:
  8 cities by name and 4 of Randy's landmark photos. A local map plays 8
  until it has 60 places, then 12 (`pinDropTiersFor`).
  Everyone taps the map on their phone at once (40s since Thanksgiving
  2026, was 25s: "people were rushing and losing time"; move it as often
  as you like), then the room's first pins appear as **plain dots, no
  names** (Randy: don't give away too much too soon), then a 35s second
  chance (was 15s, same Thanksgiving note): **stay put for x1.5** (Randy: "REALLY fun") or move; no
  first-stage pin means sitting the round out, so nobody waits and
  copies. Points: 1000 x e^(-miles/1000) (about 900 at 100 miles, 370 at
  1,000). The reveal: every pin with its avatar, a line to the true spot,
  the miles. Clues (a zoom box, a line through your pin) were parked at
  first ("the game itself should be fun out of the box"); the line clue
  was built after the first family game (below). Replay
  worry (Randy: "doubtful of its replayability") is why it's the world
  edition first, on content that already existed; hand-drawn maps (a
  house, a town, a teacher's set) can come later. The numbers are
  `PIN_DROP_*` in `gameEngine.js`, first guesses.
  - **Local maps (Nov 27 2026; `src/services/localMaps.js`,
    `pin_drop_local.sql`):** Randy's own drawn maps, the first **Central
    PA** (`public/maps/central-pa-map-ii.svg`, his hometown area: Adams, York,
    Lancaster and up to Harrisburg; **4800x3600, 4:3** -- Randy, Nov 28
    2026: the first 2:1 drawing, `central-pa-map.svg`, was a thin strip on
    a phone and small beside a photo on the TV, so **every map is 4:3 from
    now on**; he zoomed in 1.49x to fill the taller canvas -- rendered to
    `public/pin-drop/central-pa.webp` and `-tv.webp` by
    `scripts/local-map-render.mjs`). Traced over an OpenStreetMap export
    (Web Mercator; credited on /info), which is still inside the SVG, so
    real coordinates land on it by a straight-line fit: ten towns within
    half a mile, ~61 map pixels a mile (the redraw's fit is the first one
    carried through Randy's zoom, which moved the OSM layer with the
    drawing; all 42 places checked on the new render). **A code turns a map on** (/admin,
    `pin_drop_maps`); its rooms then **vote The World or the map** when Pin
    Drop starts (Country Monkey's region screen; no votes = the world).
    **Each place has a circle** (Randy: a mall or a city has no single
    center): inside it is full points, and points fall off from its edge,
    e^(-miles / 5) on Central PA (the world's 1,000 scaled to the first
    map's ~117 miles; Randy's yes; the 4:3 map is ~78 miles across and
    kept 5): ~820 at a mile out, ~370 at 5. Circles: ~0.3
    mi for a bridge, dam or building, 0.4 a mall, 0.5-0.75 a small town,
    1-1.5 a city, lakes by size; drawn on the TV and phone at the reveal,
    "On it" inside. Distances in tenths of a mile. **Kinds:** PLACE (asked
    by name), CLUE (its prompt is the question; the name at the reveal),
    PHOTO. **Difficulty 1-4**, a game going easy to hard (1 cities, 2 on
    the river or a big road, 3 small towns and malls on a drawn road, 4
    lakes, which Randy left undrawn on purpose: no "find the blob"); no two
    places within 3 miles in one game (the Capitol and Harrisburg). The
    first 21 were placed by Claude from coordinates (memory, a first draft:
    Randy checks them). The smoke test plays a Central PA room.
    **Maps are now drawn from OpenStreetMap data** (Nov 28 2026; Randy:
    "That would have taken me hours"): `scripts/osm-local-map.mjs` turns an
    Overpass Turbo GeoJSON export into a 4:3 SVG in the RandoMania! colors
    (denim ground, **cream main roads -- gold is kept for the game's own
    marks**, quiet side roads, blue water, parks a lighter denim since green
    means right; only longer named creeks). Randy runs the query in his
    browser (overpass-api.de refuses this cloud's connections) and uploads
    the export to `content/maps/` (zip it when it's over GitHub's 25 MB).
    Central PA was redrawn this way (`central-pa-map-osm.svg`, region
    style: no side streets, county and state lines) **in its existing frame**
    (`fit:A,B,C,D`), so every place stayed put; Randy: "That. Is.
    Gorgeous." **Hanover** (`public/maps/hanover-map.svg`, town style, 7.7
    miles across, ~623 px a mile) is **in the game** (Nov 28 2026, to test before committing): 44 places from
    Randy's list (`pin_drop_hanover.sql`: his Hanover businesses -- a
    marketing angle -- landmarks, schools, parks, and three gone places as
    CLUE rounds, "Where was the old Anchor Inn?"; Hanover Shoe Farms left
    off, just south of the map), town-sized scoring (falloff 0.33 mi,
    circles 0.03-0.1 mi, places in one game at least 0.06 mi apart --
    `minApartMiles` per map in `localMaps.js`). **Coordinates are a first
    draft** from Randy's list: Moul Field sits ~1/3 mile from OSM's
    outline of it, so expect others off; the pin editor fixes them. A Snazzy
    Maps screen grab is Google's map and can't be used. On the TV, the
    first-pin dots and the true spot are a set size on screen with a dark
    edge (they had shrunk to a couple of pixels on the detailed map).
    **Street names** (Nov 29 2026; Randy's wife wouldn't play the
    town map without them, so "no road labels" was reversed): `LABELS=1`
    on `osm-local-map.mjs` names the motorway-to-secondary roads once along
    their longest stretch (twice if very long), upright, never overlapping,
    on a smoothed copy of the road so bends don't break the words, and only
    where the whole name fits; on the road, cream with a thin dark outline
    and slightly wide letter spacing (Randy found the first, heavy outline
    squished; names beside the road were tried, and he chose on the road).
    Side streets and smaller collectors stay unnamed, which keeps Moul
    Avenue and Eichelberger Street from giving rounds away. Redrawn in the
    same frame, so every pin stayed put (the roads were checked identical).
    Hanover has 15 names. **They're readable on phones once zoomed a little,
    not on the TV** (about 7 px tall on a 1080p TV's map box); bigger names
    on fewer roads for the TV is an open option for Randy.
    **The labeling rule (Randy, Nov 29 2026: "always approach it like
    this"): towns get street names, regions get route numbers.** On a
    region map the names change every few miles and many name a town
    (Carlisle Pike, Chambersburg Road), giving town rounds away; numbers
    stay put. Never town or place names on any map. **Central PA** got
    route numbers that day (`LABELS=refs`: 46 cream badges, I-83, US 30,
    PA 34..., about every 15 miles, interstates first, never crowding;
    same frame, roads checked identical, pins unchanged), which closes the
    pinned "road numbers" item. The same TV limit applies: readable on a
    zoomed phone, not on the TV.
    **Hometown heroes** (Nov 28 2026): on a local map, when everyone who
    pinned (2+) lands inside the circle, "This crowd CRUSHED it!" drops
    onto the TV's map with a shake, in the half away from the answer, and
    the reveal holds 3s longer (`PIN_DROP_CRUSHED_EXTRA_MS`).
  - **The map:** Randy's world map SVG (`public/maps/workd-map-complete.svg`,
    Wikipedia's blank world map in his colors), rendered to
    `public/pin-drop/world-map.webp` (2400x1253, 55 KB) by
    `scripts/pin-drop-map.mjs`. It's the **Robinson projection centered at
    9.6 E**, fitted against 15 small countries (within ~15 miles);
    `src/services/pinMap.js` turns places into pixels and pins back into
    places, and measures miles. Checked: 12 cities land on the image
    exactly, London-New York measures 3,461 miles.
  - **The places:** `pin_drop_places.sql` (generated by
    `content/pin_drop_source.py`): 321 cities from
    `content/pin_drop_cities.csv` (Natural Earth, public domain, credited
    on /info; every capital plus the best-known big cities, difficulty
    from Natural Earth's fame rank, hand-adjusted; US cities by state,
    "Jerusalem" with no country, "Tbilisi, Georgia (the country)") and
    the 132 landmarks with coordinates in the source file. A landmark's
    photo goes through a disguised address (its filename names it) and
    its name shows only at the reveal. A room plays places it hasn't
    seen first (`room.pinDropSeen`, room memory only so far). The lobby
    offers Pin Drop once the table has 8+ places.
  - **Phone:** the place on top, the world map below (to the card's
    edges), our own pinch-zoom up to 8x (Double Take's, with a tap that
    drops or moves your pin). **TV:** a city's name over the map, or a
    landmark's photo beside it.
  - **Double Take left the lobby for it** for a day (Randy, Nov 24: nine
    tiles fit the 3x3 grid), then came back with the 4-wide lobby (the
    family "were gravely disappointed with its removal").
  - **After the first family game (Nov 24: "supremely intuitive and
    enjoyed immensely by all"):** **Lock in** in the first stage and
    **Stay (x1.5)** / Lock in in the second (a locked pin can't move;
    once everyone still playing has locked in, the stage ends after
    0.8s; "the backstop timer is the right duration, but we wanted to
    move along"); **nudge arrows** under the map (4 screen pixels a
    press, finer as you zoom; in the second stage a nudge counts as
    moving; drawn triangles since Nov 28 -- the text arrows sat low on
    some phones); **16x zoom** on a map rendered twice as sharp (4800x2505,
    146 KB); the TV map **fills the room left above the QR code** on every
    Pin Drop screen, the same size while guessing and at the reveal (fixed
    sizes kept pushing the QR code down; Nov 24: "burn up some of that
    real estate"; beside a landmark photo it's limited by width); lines 1 px, solid and see-through on both screens
    (the phone's had been scaling with the zoom). **Decided against:**
    blocking the phone's pull-to-refresh, a PWA or in-app camera, and a
    smaller scoreboard (Randy). **The line clue, built Nov 24** (Randy:
    "Go ahead"): in the second stage, once a round, "Draw my line" (it
    cost half the round's points -- Randy: "kind of harsh" -- then 25%
    from Thanksgiving 2026: staying often helps more, "the penalty
    doesn't match the potential") draws a 1 px gold line through your pin and the true spot,
    edge to edge with neither marked, and zooms the map out to show it;
    the round's points drop 25% (after any x1.5). The server sends a
    phone only the line's two edge points (`pinDropLineThrough`); a pin
    right on the spot gets a random-angle line through it. Tested: the
    true spot sat 0.3 px off the drawn line. ****The TV's map** (Thanksgiving 2026: on 11 phones and cable Wi-Fi
    "the big map would not always show up near-instantly"): the TV keeps
    one loaded map and moves it into each new screen instead of reloading
    it, and uses its own 2400-wide copy, `world-map-tv.webp` (40 KB, made
    by `MAP_WIDTH=2400 node scripts/pin-drop-map.mjs`); the 4800-wide one
    is for the phones' zoom. **Older TV browsers** (Randy, Nov 28 2026: a
    smart TV's own browser showed no map at all): the map is sized with
    container units and aspect-ratio, which older browsers don't know, so
    it came out 0 x 0; there `sizePinDropTvMapForOldBrowsers` in `app.js`
    measures the room and sets the size in pixels (newer browsers are
    untouched). `OLD_TV=1` with `SHOTS=` makes the smoke test's TV act
    like one. **The landmark photo stays on the TV** (Randy, Nov 24: removing from
    the TV something the phone carries goes against the TV being the
    focus. "If I ever suggest this again, please remind me! We don't
    remove, and it stays put."). **Open:** a rejoin after a refresh Randy hit once that couldn't be
    reproduced (the server and a reloaded test phone both resume fine).
- **FLAG_ME_DOWN** (also a standalone mode, after the family asked where it
  went): 15 flags, 5 easy -> 5 medium -> 5 hard, each with 4 country choices
  (1 wrong answer from the same local region, 2 from the same continent).
  Clues unlock over time: flag alone 400, + local region 300, + capital 200,
  + map 100. One lock-in, no changing it (Randy: "Lock it and no changing
  back"); wrong = 0, no penalty; once everyone's locked in it skips to the
  reveal. A capital that contains the country's name is shown as "The
  capital shares the country's name". Its own table,
  `flag_me_down_countries` (`flag_me_down_countries.sql`, 180 countries
  that have both a flag and a map; countries only for now -- US states and
  Canadian/Mexican provinces maybe later). Nov 2026: Randy drew the last
  maps he felt were worth it (Burkina Faso, Djibouti, Luxembourg,
  Maldives, Monaco, San Marino, Tajikistan, Timor-Leste, Zambia, then
  Guatemala), which
  also joined Country Monkey's map questions. UN members still without a
  map, so not in Flag Me Down: 13 small island nations (Antigua and Barbuda, Barbados, Dominica, Grenada, Kiribati, Marshall
  Islands, Micronesia, Nauru, Saint Lucia, Saint Vincent and the
  Grenadines, Samoa, Seychelles, Tuvalu). Monaco is "hard" on purpose:
  its flag is Indonesia's, so it must never be a typed Final Wager
  (those use medium flags). Final Wager: a medium unused
  flag, typed; region/capital/map clues open privately on your phone,
  costing 10% / 25% / 50% of the winnings (`FLAG_ME_DOWN_HINT_COSTS`; was
  a flat 25% each until Randy: "I use map almost exclusively, and it should
  cost me more"), rounded up to a whole point; a wrong answer loses the
  full wager. The stage timings
  (`FLAG_ME_DOWN_STAGE_MS`) are first guesses, to be tuned in play.

## Content

- New or changed game content ships as `.sql` files Randy runs in Neon:
  standalone files at the repo root named for what they add (e.g.
  `country_monkey_water.sql`), or generated ones in `content/sql/`.
- **Thinking Pants text categories live in spreadsheets** (Randy, Oct
  2026): `content/<category>.csv` is the master copy of a category, and
  `node content/build.mjs` checks every sheet (give-aways, duplicate
  choices, missing tiers) and generates `content/sql/<category>.sql`, which
  replaces the whole category. A GitHub Action
  (`.github/workflows/build-content.yml`) runs the build on every push to
  `main` that touches a sheet and commits the SQL back, so Randy can upload
  an edited `.csv` and get SQL without Claude; a red X lists the problems.
  Claude still commits rebuilt SQL with its own sheet changes. Rows are
  retired, not deleted. **Facts** (Randy, Nov 2026: "a rare bonus"): the
  sheets' last column, `facts`, is one sentence the TV shows under the
  revealed answer in Thinking Pants and Trivi-yeah! (`showRevealFact`),
  also on the phone's Info card; the reveal holds 3s longer when there is
  one (`FACT_EXTRA_MS`). Up to 140 characters, only when genuinely
  interesting ("henceforth, only when interesting" as categories grow);
  `notes` stays private. The first category SQL run adds the column
  (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS facts`), and the engine reads
  questions without it until then. 112 facts to start (about 3%). See
  `content/README.md` for the columns and which old SQL files a moved
  category supersedes. **To retire a row, put `yes` in its retired
  column** (the build reads only yes/y/true/x/1; a date there leaves the
  row live -- Nov 22 slip) and the date and reason in `notes`. Every
  text category lives there now (Oct 2026);
  the old SQL that built them was removed Dec 2 2026 (git history only;
  never to be re-run -- `trivi_yeah_ii_prototype.sql` deleted every
  Thinking Pants question).
  Picture categories, the Final Wager and house sets still have their own
  root `.sql` files. Movies & TV, Music and Literature folded in Pop
  Culture's questions on their subject, Word Nerd grew from Primary
  School's word questions, Science/Space/Geography from its science ones
  (those Trivi-yeah! decks are left alone). **College Athletics** (Randy's
  idea): Heismans, coaches, mascots, rivalry trophies, athlete arcs.
- **Randy runs the content SQL** (back to the old way, Randy, Nov 22
  2026: "I like running the SQL. I get to actually see some code on
  occasion"). Claude writes and tests each file on the local test
  database, Randy runs it in Neon's SQL editor and reports what came back.
  A hookup for Claude to run it was built and parked: `scripts/neon-sql.mjs`
  plus the content-only login from `neon_claude_role.sql`
  (`claude_content`, which exists in Neon). It needs that login's
  connection string as `NEON_URL` in the voxopo environment; the runner
  refuses the owner login. Don't bring it back unless Randy asks. Not
  during a venue event (a board shouldn't change mid-night). Randy owns
  the owner login and Render's `DATABASE_URL` (the Nov 2026 password reset
  went into the wrong Render service and took the site down until it was
  found).
  Write SQL that a person can read and check: one statement per question,
  consistent column order, and a short header comment saying what the file
  adds and whether it's safe to re-run.
- `seed.js` is the original schema bootstrap. It **drops the `questions`
  table**, so never run it against the live database.
- Trivia quality bar: distractors should be plausible and shouldn't give away
  the answer (e.g. matching `faction`/`subcategory`), and a question must not
  contain its own answer. Recent fixes have targeted exactly these problems.
  Fact-check anything you write.
- **Difficulty benchmarks, every category** (Randy, Nov 22 2026; the
  pub crowd, not the family TV, is the yardstick): picture a high-school
  graduate in the top 25%, answering alone (no teams here), and ask what
  share would know it *without seeing the choices*. **100: ~90%. 200:
  60-70%. 300: 30-50%. 400: 10-20%.** Four choices lift the real hit rate
  (a 400 lands around 30-40% right), which is fine: a 400 should be a
  reach, not a coin toss. **300s and 400s are second-cousin questions**:
  an obscure name gets a hook you can reason from -- an everyday word, a
  planet, a brand, a movie ("...gives us the word *tantalize*", "...the
  colored part of your eye shares her name"). Pure name recall with no
  way in ("the eight-legged horse of Norse myth") is retired.
- **Similar questions in different categories are fine** (Randy, Nov 22
  2026: "some trivia is just simply similar. That's a feature, not a
  bug"). The board never shows one answer twice. Within a category, still
  no repeats, and no question naming another tile's answer.

## How we work

- Randy often uploads files (SVGs, audio, SQL edits) directly through the
  GitHub web UI ("Add files via upload"). Fetch and merge `origin/main` before
  starting so you don't clobber them.
- Changes come in small, focused commits, with messages that say what changed
  and why (see `git log`).
- Comments in this codebase explain *why*, often citing a real playtest
  ("doubled per family feedback"). Keep that habit: when a constant or behavior
  was tuned through play, say so next to it so nobody "fixes" it back later.
- There are no automated tests, so verify by reasoning carefully and, where
  possible, by running the server and exercising the flow. Say plainly what
  you did and didn't verify.
- Timing, sounds, and pacing matter a lot here. They're tuned by feel during
  real play, so change them only when asked.

### Working together

Randy's style is to brain-dump an idea, get honest pushback, and refine it back
and forth until we both agree the idea is good **and** worth the effort. So:

- When an idea comes in, engage with it before building. Say what's great,
  what's risky, what it would cost, and whether there's a simpler version.
  Disagree out loud when you disagree. Agreeable-but-wrong helps nobody.
- Build once we've landed on something. For a small, clear fix or request,
  just do it.
- **Ship it yourself.** Once a change is built and verified, Claude commits,
  pushes, opens the PR and merges it into `main`. Randy doesn't want to be a
  step in the git workflow. Merging deploys to the live site on Render, so
  "verified" means it really works as intended (and say plainly what
  couldn't be checked). Two things still go to Randy first: design decisions
  (per the pushback loop above) and anything touching the live database.
- Explain in plain language. SQL is the part of the code that makes the most
  sense to Randy, so for everything else say what changed and why it matters
  for play, not just which functions moved.

## Open items (keep current; Randy, Nov 2026: "keep me honest about work that remains")

- **Local test database** (for the smoke test and trying SQL first): a
  fresh container has none. Make a Postgres 16 cluster on port 54329 with
  `ssl = on` (a self-signed cert; the app always connects with SSL), then
  copy live's tables in with read-only queries (structure, rows; access
  codes structure only).
- **All content SQL is live** (Randy ran everything through Literature,
  Nov 22).
- **`pin_drop_places.sql` is live** (Randy ran it Nov 25), so Pin Drop
  is in the live lobby. Everything earlier is done too.
- **`content/sql/letter_rip.sql` is live** (Randy, Nov 25: 2,410 rows).
- **All SQL through Nov 25 is live** (Randy: the re-tiers, "We Are...",
  Cell Mates at 240, Pop Quiz and Extra Lives at 200). `empossdurr_cleanup.sql`
  ran Nov 25 (619 words left: the live deck holds ~80 words added in Neon
  that aren't in the repo's SQL files, and some words were in it 2-4
  times). `empossdurr_dedupe.sql` ran the same night (39
  extra copies out, 0 duplicates left): **the live deck is 580 words.**
  About 80 of them live only in Neon; Claude hasn't reviewed those yet
  (Randy can export them). Dud words from Thanksgiving go in the next
  cleanup.
- **Paused (Randy, Nov 22):** the re-tier and Letter Rip phrases, a
  "mini pause" while Double Take is designed and built (see Ideas in the
  works).
- **Re-tier pass** (Nov 22, Randy's go-ahead): the categories written
  before the difficulty benchmarks, tier moves only (50 per tier kept by
  matched swaps). Done: Sports, Movies & TV, Music, Food & Drink, then
  Science & Nature and Astronomy & Space (Nov 25: 42 and 43 moves; the
  Big Bang 100 no longer says "13.8 billion years", which gave away the
  300 on the universe's age), then Word Nerd and Geography (Nov 25: 40
  and 47 moves), then Cell Mates (Nov 25: 26 moves, plus 120 new), then Pop
  Quiz and Extra Lives (Nov 25: 64 and 49 moves, plus 80 new each, to
  200). Then (Dec 1-2) College Athletics (18 moves), Spellbound (56),
  Brush With Greatness (18, plus two "Which painting is this?" tiles --
  Randy: "we're not good at identifying art... over time we might learn
  something"; most paintings already had one), Logo My Eggo (22) and
  The Great State of... (44; a capital sits at one tier as text or on
  the map); their SQL is live (Randy ran it Dec 2, all five counts right).
  Then (Dec 2) the niche four (86 moves, 20 per tier kept) and **College
  Athletics to 200** (+80, 50 per tier; Randy: "not a priority in our
  house, but I expect this will be popular in pubs"): March Madness
  basics, mascots and traditions (the Iowa Wave, Touchdown Jesus, the
  Duke's Mayo Bowl), modern stars (Burrow, Mayfield, Angel Reese, Caitlin
  Clark's era) and coaches at the easy and middle tiers, and history with
  hooks at 300-400 (Gallaudet's huddle, Teddy Roosevelt and the forward
  pass, CCNY's double, Lafayette-Lehigh). Nothing that changes: no
  conference membership, no current records. Their SQL is live (Randy
  ran all five Dec 2, counts right). Still to go: Wish You
  Were Here (its difficulty lives in `landmarks_source.py` and is shared
  with Pin Drop and Country Monkey -- better judged from game stats once
  they've built up). Then more Letter Rip phrases.
- **Spring Grove Pin Drop map** (Randy, Dec 2: the family's been
  begging; a "guess where I was" photo game from their town, P. Joseph
  Raab Park in the south to the Thomasville flea market / Morning Sun
  Marketplace in the north): **drawn and in the game Dec 2**
  (`public/maps/spring-grove-map.svg`, `public/pin-drop/spring-grove.webp`
  and `-tv.webp`, key `SPRING_GROVE` in `localMaps.js`), from Randy's
  export (`content/maps/spring-grove.geojson`; query in
  `spring-grove-query.txt`), with street names. Frame: Raab Park's south
  edge (39.840) and Thomasville on Route 30 (39.929; OSM doesn't have the
  flea market by any name) with ~half a mile above and below, centered
  left to right on Spring Grove, 10 miles across, ~482 px a mile.
  Scoring first guesses: falloff 0.4 mi, close 0.15, places 0.1 mi apart.
  **No places yet:** Randy adds them (and photos, in
  `public/pin-drop/spring-grove/`) in the pin editor; the room's map vote
  offers it from 12 places, once a code ticks it. Randy is adding places
  (Dec 2). **The real point of local maps is educators** (Randy, Dec 2: "an
  interactive map for learning and quizzing"). **Pin Drop is paused for
  good (Randy, Dec 2):** the family doesn't like it, even on their
  hometown map; it stays in the lobby as a legacy game "until something
  pushes it off." **No more effort into Pin Drop**, including the floor
  plan / house-map idea (designed, not built: floors as aligned 4:3 maps,
  phone floor tabs, wrong floor scores 0, feet instead of miles). Randy
  may upload CSVs of his Pin Drop edits later; just commit them.
- **Category depth: done** (Nov 22). Every general category is at 200
  and built to the benchmarks. Next content ideas are Randy's call (more
  Letter Rip phrases is the standing top need).
- **The Orange River batch and `venue_memory_more_kinds.sql` are live**
  (Randy ran them Nov 28, after a read-only checklist query showed them
  missing: Wet Pants 113, Country Monkey water with the Orange River and
  its "Namibia" clue, venue memory for Profiler and EmpossDurr).
- **Waiting on Randy:** Letter Rip's green keys (Nov 25 sighting: a
  letter Randy picked stayed green for the whole puzzle though he read it
  as not in the phrase, and cleared at the next puzzle; the server only
  marks a key green when the letter really is in the phrase, so the
  likeliest story is still a hit the TV didn't light; he's watching for
  it again); trap screens (the family doesn't like the traps, Nov 25 -- Randy's wife: the game
  should be mostly about trivia, not setting traps -- so
  they may never come up at home: a Plain board on the family code is
  the fix if they keep spoiling games); flipside's
  own DATABASE_URL (Randy on it, Nov 22). The genie is out: Randy is
  drawing other avatars instead.
- **Pinned for later (Randy, Nov 27):** a comparison chart of
  RandoMania! against the top three in the space (Crowdpurr is one; it's
  a host-run event tool: trivia, bingo, polls, team modes, lead capture,
  priced by crowd size). Rows Randy named: multiple instances, lag,
  privacy, depth and breadth, customization. Randy: not worried about
  competition; ours is "more academic and social", and we stay far from
  copyrighted material.
- **Teams: built and live Nov 27** (Randy ran `access_codes_teams.sql`).
  See Teams under How it fits together.
- **Pop Quiz at 250 is live** (Randy ran `content/sql/pop_quiz.sql`, Nov 28).
- **Pinned (Randy, Nov 29):** trouble leaving one team and joining another
  (his hunch: button-mashing, not the logic; review in future tests). The
  easter-egg title (AnnoMania!) drawing a little smaller than the
  RandoMania! wordmark stays as is (Randy, Dec 2: "Leave it").
- **`on_the_spectrum_affirmative.sql` is live** (Randy ran it Nov 29).
  Randy kept the subject's average with a miss counting 0 ("Good call")
  and the winner's phone keeps its big avatar above the Champion card.
- **Medium Rare: 100 questions (Dec 1)** -- 35 easy, 38 medium, 27 hard;
  Randy liked the tone of the first 20 ("Declaration of Independence,
  Gorillaz, ILLIT... EXCELLENT"; the Beatles moved to easy: "too easy"),
  and he'll judge the traps in play. **Run in Neon (Randy):**
  `content/sql/medium_rare.sql` (makes the table and loads all 100; the
  lobby shows Medium Rare from then on). Randy ran it Dec 1 (100).
  **Letter Rip +360 (Dec 1, 12 new categories, 2,770 in all) is live**
  (Randy ran `content/sql/letter_rip.sql`, 2,770).
  Randy is drawing the icon (`mode-medium-rare.svg`). Back to 12 rounds
  is done. **First family verdict (Dec 2): "they LOVE Medium Rare."**
  Keep it as is: the 5 right answers are the easy-to-hard gradient, so
  "easy" questions still caught people out early. Next test: a 20-40
  person room (worked "swimmingly" at 5). Watch there: a crowd sharing a
  trap loses little each, and lone finds get rare.
- **Paused indefinitely (Randy, Dec 1): the room-called bingo** (a shared
  board on the TV, secret goals on phones, the room's most-picked square
  is called). Bring it up if Randy is hankering for a new mode; test it
  on paper first. **Parked: the betting mode** ("Put Your Money" / "Hold
  or Fold": a shared pot on Thinking Pants questions, a stack that grows
  with winnings, half-stack cap, carry-over jackpots, a free chip for the
  busted, two-stage raise or fold). Randy: "repackaging Thinking Pants...
  I'm indifferent".
- **Pinned (Randy, Nov 30: "I'm going to think on it"): region/topic
  votes and bias.** The in-game vote (Country Monkey's region,
  Trivi-yeah!'s topic) felt like "a breath of fresh air" in a lineup
  night, but a bloc (a table of regulars, a big team) could steer every
  game to its strength and skew the night tally. Claude's suggestion: **no
  repeats tonight** (a region/topic once played is dimmed for the rest of
  the night, the list resets when all are used, World Wide always
  available), about an hour; open question whether it resets at the
  finale. Still undecided (Randy, Dec 2: "still mulling it over and
  watching people experience it"). Considered and not suggested: a weighted draw, the venue picking
  the region in the lineup, one vote per team. Pin Drop's map vote stays
  as is (local maps favor locals on purpose).
- **Pinned (Randy, Nov 28):** phone full screen (iPhones can't; Android
  could on Join) while Randy watches how it behaves. (The "pub night
  stream" became the lineup, built Nov 29.)
- **`game_stats.sql` is live** (Randy ran it Dec 1), and so is
  `access_codes_itinerary.sql`.
- **Hanover's first family game (Nov 28): "WOW! The family loved it."**
  The line got used more at 25%. **Tomorrow's agenda (agreed Nov 28):**
  (1) **the Pin Drop pin editor** -- built Nov 28 (see Local Pin Drop
  below); Randy fixes Hanover's pins and widens circles by hand where a
  place is hard to pinpoint (not a blanket "harder = bigger" rule); (2) **rounds per map** -- done Nov 28;
  (3) an **Overpass query for Central PA's new place kinds**, so their
  coordinates come from OpenStreetMap, not memory -- done Nov 28: Randy's
  export (`content/maps/central-pa-places.geojson`, 306 places) became
  `pin_drop_central_pa_osm.sql`, 36 places (airports, colleges, Dutch
  Wonderland, the Ren Faire, speedways, drive-ins, Wheatland and other
  museums, three lookouts), pins at the middle of each OSM outline and
  circles from its size, so Central PA reaches 78 places and 12 rounds.
  The Eisenhower farm isn't tagged as a museum in OSM, so it's not in. Skipped: hospitals (not fun, can be a
  hard memory, mostly inside cities), high schools on Central PA (only
  their district knows them; fine on a town map). Place-as-answer
  questions already work (CLUE kind). **Stay bonus stays x1.5 for now**
  (Randy asked about x1.25; Claude: one change at a time -- play another
  night and watch whether winners are mostly stayers). **Run in Neon (Randy):**
  `pin_drop_hanover.sql`, then tick Hanover under a code's Pin Drop maps.
  `pin_drop_central_pa_osm.sql` is live (Randy ran it Nov 28).
- **Local Pin Drop: built Nov 27** (see PIN_DROP). `pin_drop_local.sql`
  is live (Randy ran it Nov 27), and so is
  `pin_drop_central_pa_photos.sql` (21 of Randy's photos in
  `public/pin-drop/central-pa/`, 1200x900 WebP q85, placed from his street
  addresses; Sideling Hill Tunnel left out: west of the map). First family
  test Nov 27: "That's pretty fun! I can see many uses for this!" **The pin editor** (built Nov 28 2026,
  `/admin/pin-drop`, `public/admin-pin-drop.html`, linked from /admin;
  best on a computer): pick a local map, see every place's pin and circle
  on it, drag a pin, drag the gold handle (or type miles) to size its
  circle, arrow keys nudge, click the map to add a Place, Clue or Photo,
  untick "In the game" to retire one (never deleted), "Check on
  OpenStreetMap" for the real spot. It saves straight to the database
  (the next game uses it), so **the database is now the master copy of
  local pins**: the old `pin_drop_*.sql` files say not to re-run them, and
  the editor's **Export SQL** writes `pin_drop_<map>.sql` to replace them in
  the repo. Only local maps (the world's places come from
  `content/pin_drop_source.py`). Randy adds places (60 for 12 rounds) and
  his photos. `teams` SQL ran Nov 27.
- **Fixed Dec 2: the lobby flash** (Randy, Nov 22). The TV drew every
  mode before the room's own list arrived; now the stage stays empty until
  ROOM_VENUE comes, and the snapshot's ROOM_VENUE carries the lineup too,
  so a lineup room never flashes the tiles (checked: a 2-mode code never
  drew more than 2 tiles).
- **Cleanup (Randy, Dec 2: "Yes once more!"):** the dead TRIVIA-deck code
  is gone (Trivi-yeah! plays Thinking Pants categories), the site no
  longer writes `access_codes.profile`, and `retired_sql/` was removed.
  **Run in Neon (Randy), after the Dec 2 update is live:**
  `cleanup_dec_2026.sql` (copies the old TRIVIA decks into
  `questions_trivia_archive`, then removes them from `questions`, and
  drops the profile and theme columns; one transaction, safe to re-run).
- **Double Take, first real test (Nov 22):** the mode was hidden by the
  test code's ticked mode list (new modes start unticked on any code
  with a list; Randy cleared the ticks). Verdict: pinch "natural", no
  stray taps, 90s right for three, TV photos fine; Allen Street and
  Boulevard both Ready. Changed after it (Nov 23): both photos on the
  phone, the pot grows with the room, quieter markers (see Double Take).
  Watch next: a big room (10+ may find all 5 in seconds, leaving most
  with nothing). **Nov 23, 6 photos in:** "intuitive"; scoring, timing
  and pot "spot on for 5 people"; one change: the TV's avatar markers at
  full opacity (people hunt on phones and look up to see who found
  what). Randy is learning which photos and edits show best on TV and
  phone.
- **Shelved (Randy, Dec 2: "until we get the ask"): a league** (a
  multi-week standings table per code needs the server to keep opt-in
  nicknames and points, auto-deleted after the season -- a change to the
  privacy promise; friction is a lost phone losing your league card;
  Claude suggested best-3-of-4 nights and individuals, not teams). The
  educator pilot went with Pin Drop (paused). Next content: more Letter
  Rip phrases ("my family loves Letter Rip").

## Ideas in the works

- **Logo My Eggo** (Logos, built Oct 2026 -- Randy's youngest's idea;
  the title is a working one and **she gets the final say**):
  `content/logos.csv`, Randy's logos in `public/iconic-logos/` (white
  backgrounds, brand names stripped off) plus text-only logo and mascot
  trivia, cars, airlines, apps, consoles and bands (Randy's logos, Oct
  2026; 153 in all). A logo that spells its own name (Coca-Cola, Ford,
  IBM...) is a 100-point **"Freebie!"** tile with silly wrong answers
  ("Fjord", "Coca-Koala") -- on purpose: Randy, "even in a serious pub
  game, everyone needs a laugh from time to time." That's the one place
  joke answers belong. A text tile that a logo picture would give away
  (Subaru's six stars, Porsche's STUTTGART) is retired. More logo
  batches: add picture rows to the sheet.
- **Brush With Greatness** (the art category, built Oct 2026):
  `content/art_gallery.csv`, **picture-only** (Randy: every tile shows the
  painting), 70 of Randy's paintings in `public/art/` (1500x1000 WebP on a
  gallery backdrop), up to four questions each: artist, title (only when
  it can't be read off the canvas; wrong answers are the same artist's
  real titles), what's in it ("Which river is being crossed?"), movement,
  and a few stories (the Syndics on Dutch Masters cigar boxes). Title
  questions use **fill-in-the-blank** where the whole title would show on
  the canvas (Randy's idea: "_____ of the Normandy Train"); the blanked
  word is never something you can see. **"Which painting is this?"**
  (Randy, Nov 2026) covers most of the rest: wrong answers are other
  real, well-known paintings, the same artist first, then the same era or
  subject -- never a reworded title. Skipped where the title is the
  subject (Joan of Arc, View of Toledo) or near-twin paintings (Monet's
  two footbridges). 171 questions. Hard
  paintings get a leading question ("This artist's portrait of the same
  man is on the $1 bill"). Launched on Boost. Randy stopped at 70 to see
  how it plays before gathering more. Sources: public-domain works from
  open-access museums
  (Met, Art Institute of Chicago, National Gallery of Art, Rijksmuseum,
  Cleveland, Smithsonian, Getty), each image's source page kept on file;
  no Italian-held works (Italy lets museums charge for images even of old
  art). One image can carry an artist question and, when the title can't
  be read off the canvas, a title question; the board builder already
  keeps a picture or an answer from appearing twice on one board. Randy is gathering the
  images in a spreadsheet. Logos: simple wordmarks and shapes, plus
  text-only logo trivia ("What animal is on the Ferrari logo?"); no Disney,
  sports leagues or Olympic rings, and never parodied or mocked-up logos
  (stripping the name off for the quiz is fine).
- **Spellbound** (Randy, Nov 2026: "a spelling test during trivia night"):
  `content/spellbound.csv`, **400 questions, 100 per tier** (256 until
  Nov 23, when Randy said "go wild": the family loves it in Trivi-yeah!;
  +144 across all three kinds, e.g. *Momento*-style real mistakes like
  Tumeric, Mozzerella, Parliment, Decathalon), **all spelling, no vocab** (vocab
  stays in Word Nerd, whose old spelling-bee rows are retired). Three kinds:
  "Which is spelled correctly? (meaning)", "Which of these <theme> words is
  misspelled?" and "Fill in the blank: acco_odate". American spelling,
  one right answer per tile: no words whose "misspelling" is a dictionary
  variant (judgment/judgement, minuscule/miniscule, supersede/supercede).
  Wrong answers are mistakes real people make. No word is the target of
  two tiles, so one tile can't give another away -- and no target word
  appears spelled correctly in another tile's "which is misspelled?"
  list (that gives it away too; checked for the Nov 23 batch). Watch for
  dictionary variants: sherbert and momento are listed variants, so they
  were left out.
- **The Great State of...** (Randy, Nov 2026): `content/great_state.csv`,
  307 questions (145 text, 162 picture) -- capitals, city nicknames (Big Apple, La La Land),
  state nicknames, flags, where names came from. Famous nicknames asked
  straight; obscure ones get a second-cousin clue ("Utah's pioneers called
  their land Deseret, a word for the honeybee"). **No "currently has /
  doesn't have" facts** (Randy, on Montpelier having no McDonald's: true
  now, maybe not later). Randy is drawing the state pictures: highlighted
  on the US map, and the state's outline with a star on its capital
  (Randy, Nov 2026: an outline alone is too hard for some states, and
  the star is a fair clue) -- `public/states/<state>-map.webp` and
  `<state>-capital.webp`; no `-outline` files (lowercase, hyphens:
  `new-hampshire-map.webp`; 1200x900 WebP like the country maps). Randy
  drew all 100 (Nov 2026; his youngest is learning the capitals). Picture
  questions: "Which state is highlighted?" (map), "The star marks a state
  capital. Which city is it?" and "Which state is this?" (outline + star),
  and questions about the highlighted state (Yellowstone, the Ohio River,
  Louisiana's parishes). (`colorado-map.webp` first showed Wyoming;
  Randy re-exported it.) Geography's New York capital question was retired to avoid a
  repeat.
- **Saturday Mornings** (cartoons and kids' TV) is parked (Randy, Nov
  2026: no effort "until the pub version is bullet-proof", though his
  youngest and his wife want it). Text-only if it happens: cartoon
  characters and real people's likenesses are off the table for a paid
  pub game; Claude's picture idea for later is Randy drawing props and
  settings, never characters.
- **Category depth (Randy, Oct 2026):** every text category has at least
  20 questions per tier. Science & Nature and Astronomy & Space are at 30
  per tier (Nov 2026: "we're nerds"). **New bar (Randy, Nov 2026): 200
  per category, 50 per tier**, except the niche four that stay at 80.
  Science & Nature reached it first (Nov 2026: +80, leaning on earth
  science, weather, chemistry, physics and plants, since Cell Mates has
  the animals and the body), then Astronomy & Space (+80: the Moon and
  eclipses, how the sky works, missions and probes, women pioneers; the
  space "firsts" Famous Firsts already asks -- Gagarin, Tereshkova,
  Laika, Leonov -- stay there), then Food & Drink (+120 from 80: kitchen
  basics, regional American food, coffee and tea, techniques, and more of
  the world's kitchens at the hard end; brands stay in Logo My Eggo, and
  the Final Wager's food answers -- tiramisu, Caesar salad, cheddar --
  aren't reused), then **Sports** (+120 from 80, Nov 2026: pub-night
  depth -- "we don't play this at home often (wrong crowd), but for
  pubs"; football, baseball, basketball, hockey, soccer, golf, tennis,
  the Olympics, racing; historical facts, no "current record" ones, and
  no "which sport?" tile whose answer another tile's wording would give
  away), then **Movies & TV** (+89 from 111, Nov 2026: Disney and Pixar
  for the kids at the easy end, sitcoms and blockbusters in the middle,
  classic Hollywood and Oscar history at the hard end; nothing another
  category asks, like Famous Firsts' Bigelow and Dr. No or Literature's
  Frodo and Aslan), then **Word Nerd** (+84 from 116: everyday words
  and parts of speech for kids at the easy end, word roots and figures of
  speech in the middle, rare words and word origins at the hard end; no
  spelling, which is Spellbound's, and no animal words Cell Mates asks).
  Then **Music** (+76 from 124: today's pop and instruments at the
  easy end, bands across the decades in the middle, classical, jazz and
  blues at the hard end; no artist a Lyrics question names, like "Which
  Journey song..."). Every general category Randy listed is at 200 now. **Next round
  of depth (Randy, Nov 2026, "building for distribution": pub nights
  shouldn't come up short):** the 80s first, then the 120s. **Geography**
  done (+120 to 200): easy capitals and map basics, regional capitals and
  islands in the middle, former capitals, rivers and highest peaks at the
  hard end. Checked so no Geography question names another's answer
  (several were reworded for that), and none repeats a Wet Pants picture's
  answer or Science & Nature's glacier. Countries that are also flag and
  map answers are fine: a board never shows the same answer twice.
  **Technology** done (+120 to 200, Nov 22): everyday computer words and
  apps at the easy end, acronyms and gadgets in the middle, computing
  history and word origins at the hard end. Consoles and arcade games stay
  with Extra Lives, brands' logos with Logo My Eggo; swapped out anything
  Word Nerd, Pop Quiz, Movies & TV or World Wars already asks (LOL,
  selfie, "You've got mail", Pixar, Colossus).
  **Mythology** reworked and grown (+120 to 200, Nov 22), the first
  category built to the benchmarks below (the family found it too hard;
  Randy, a Bulfinch reader, found it "generally okay", which is the
  point). Hooks everywhere: planets, NASA, Nike, Marvel, Moana, words
  (panic, volcano, cereal, museum, nemesis), days of the week. The old
  80 were re-tiered (Paris 400 to 200, Anubis and Valhalla to 200), the
  hard ones given hooks, Sleipnir and Actaeon retired. Greek about half,
  then Norse, Roman, Egyptian, Arthurian, and the world's myths mostly
  at 300-400.
  **Art & Architecture** (+120 to 200, Nov 22), to the benchmarks:
  landmarks and art-class basics at the easy end (Big Ben, the easel,
  green from blue and yellow), famous buildings, painters and crafts in
  the middle, techniques and the world's architecture at the hard end,
  with hooks (Donatello's Ninja Turtle, the Phantom's opera house,
  Monticello on the nickel). The old 80 re-tiered (Empire State and
  Venus de Milo to 100; Gaudi, Raphael and fresco to 300; Pei and the
  Hope poster to 300), Tadao Ando and the Angel of the North retired (no
  hook for an American pub).
  **Famous Firsts** (+120 to 200, Nov 22), to the benchmarks: the Moon
  landing, "We the People" and the first ten amendments at the easy
  end; Oscar, sports and space firsts in the middle; hooks at the hard
  end ("Old Kinderhook" and O.K., the Odyssey console, HAL's song). The
  old 80 re-tiered (MTV's first video, Tereshkova, Amundsen and Adams in
  the White House to 300; Webb, Kipchoge and "Me at the zoo" to 400;
  Morrison, da Gama, Delaware and Voyager 1 to 300). Two new questions
  matched ones retired in October as duplicates of other categories
  (Washington, Sally Ride) and were swapped out: similar is fine, but
  an exact repeat of a retired row stays retired.
  **US History** (+80 to 200, Nov 22), to the benchmarks: Pearl
  Harbor, Woodstock and the national anthem at the easy end; Squanto,
  Route 66 and the Manhattan Project in the middle; hooks at the hard
  end (Bacon's Rebellion "a breakfast meat", the 21st Amendment sharing
  the drinking age's number, Hearst as Citizen Kane). Old 400s that
  were really 300s moved down (Miranda to 200; Pike, Gemini, Clay,
  Warren to 300). Its old questions name each other a lot (Booth "shot
  Lincoln", Burr "killed Hamilton"); left as is, since the core facts
  need the names.
  **World History** (+80 to 200, Nov 22), to the benchmarks: the
  Stone Age, the Iron Lady and the Jolly Roger at the easy end; Lenin,
  Blackbeard and the Iron Curtain in the middle; hooks at the hard end
  (Montezuma's revenge, the Bounty candy bar, Timbuktu as "the middle of
  nowhere", Bismarck, North Dakota). The most mis-tiered of the old
  sets: 35 moved (the Black Death and the Mayflower to 100; the 1929
  crash, Hannibal, Gorbachev and Castro to 200; Hammurabi, Mansa Musa
  and Haile Selassie to 300; Zheng He, Toussaint and Nasser to 400).
  **World Wars** (+83 to 200, Nov 22): G.I.s, dog tags and "Keep Calm
  and Carry On" at the easy end; Snoopy's Sopwith Camel, Kilroy and "The
  Great Escape" in the middle; hooks at the hard end (Big Bertha and the
  golf club, Mata Hari's "eye of the day", the Hershey bar meant to taste
  like a boiled potato). Retired Chain Home, Bagration and Dragoon (code
  names with no way in); Molotov, Hindenburg, Tora! Tora! Tora! and
  Operation Pied Piper moved to 300 on their hooks.
  **Literature** (+78 to 200, Nov 22), the last of the plan: fairy
  tales, Oz and Hogwarts at the easy end; Gollum, sonnets and Katniss in
  the middle; Shakespeare plays, characters and words from books at the
  hard end (Starbuck the first mate, "man Friday", Machiavellian,
  utopia, serendipity), not just more "who wrote". 38 of the old 122
  re-tiered (kids' authors like Kinney, Potter and Carle up from 100;
  Dickens, Hemingway, Moriarty to 200; Kafka, Swift, Chaucer, Wilde to
  300; Puzo, Benchley, Coelho to 400). **The depth plan is complete.**
  The family's favorites are school subjects
  (biology, astronomy, the World Wars, US history) and pop culture; new
  categories get pun names. **The pop-culture pair** (built Nov 2026 at
  120; **200 each since Nov 25**, 50 per tier, re-tiered to the benchmarks
  -- Minecraft's Nether and Obsidian were 100s a pub crowd wouldn't know;
  hooks at 400 like Valve "the part of a pipe", Ken "Barbie's boyfriend",
  Parcheesi "Hindi for twenty-five"; working titles, Randy decides). **Pop Quiz
  at 250** (Nov 28 2026: a family favorite; +50 of mid-2020s pop the mom and
  daughters know best -- Stanley cups, Labubu, Moo Deng, Sephora kids,
  words of the year, K-pop fandoms incl. ILLIT for Randy's youngest; written
  as events, never "what's popular now", so they don't go stale; two rows
  stretch the scope on purpose, KPop Demon Hunters and ILLIT's "Magnetic",
  marked in `notes`): **Extra Lives**
  (video games, `content/video_games.csv`, key `VIDEO_GAMES`: characters,
  worlds, designers, arcade and indie classics; consoles, Pong, Pac-Man,
  Tetris and Angry Birds stay with Technology and Logo My Eggo, and no
  question names a brand another category's tile answers, like Nintendo,
  Sega or Atari) and **Pop Quiz** (`content/pop_quiz.csv`, key `POP_QUIZ`
  -- `POP_CULTURE` is the retired Trivi-yeah! deck's: toys and board
  games, fads, viral moments and memes, ad slogans, celebrities and
  royals; film, TV and music stay in their own categories). Both are
  Trivi-yeah! topics too. Cartoons & Kids' TV stays parked.
- **Water images:** Wet Pants is 112 (Nov 2026). Rivers are coming in
  batches from a list Claude gave Randy: batch 1 brought the Danube,
  Rhine, Volga, Euphrates, Ganges, Mekong, Yangtze, Niger and Rio Grande;
  batch 2 the Yellow River, Indus, Brahmaputra, Irrawaddy, Amur, Rhône and
  Yukon; batch 3 (Nov 2026) the Tigris, Jordan, Po, Vistula and St.
  Lawrence (the Gulf of St. Lawrence lost its "St. Lawrence" short answer,
  since it now means either), then the Thames, Limpopo, Columbia and
  Murray and Randy's re-exported Yangtze, and the Orange (Nov 22: Wet
  Pants 113, Country Monkey water 129, clue "Namibia"). A
  `-2` file is a second drawing (another scale or angle): the newer ones
  (Danube, Rio Grande) are their own Wet Pants tiles, kept off the same
  board by the no-repeat rule; the older ones (Caribbean, Gulf of Mexico,
  ...) only give Country Monkey a second region.
- **Thinking Pants art:** a jeans mascot, "pants on fire" for a missed
  Doubler, a leg kick for a correct one, and gold pants spinning for the
  winner. "Answers in Your Pants" is a candidate name for the speed badge.
- **Profiler** content rule: every option must be one a person would
  comfortably own out loud. No politics, religion as identity, sex, bodies,
  money, health, or questions about people in the room.
- **Category subtitles** (a small gray line under each pun name on the
  board, "Wet Pants: Oceans, rivers & lakes"): pinned (Randy, Nov 2026).
  The first question makes a title clear, and regulars knowing the names
  is a small, fair edge.
- **Depth plan (Nov 2026):** Country Monkey, Flag Me Down, Red, White &
  Who?, War & Pieces and World History are at 120, and **Cell Mates**
  (biology, `content/cell_mates.csv`) is built: **240 since Nov 25**, 60
  per tier, the deepest general category (Randy: "leaning HARD into the
  biology... for the family"). The new 120 are biology proper -- cells
  and organelles, genetics (alleles, mRNA, CRISPR, jumping genes), the
  body's systems, microbes, plants (xylem, phloem), ecology (keystone
  species, endemic, decomposers) and evolution -- with Science &
  Nature's questions left to it. World History's 13
  questions that duplicated Red, White & Who? and War & Pieces were
  retired there. Sports, Food & Drink and College Athletics (Dec 2) are at 200 now. Niche pun
  categories (Famous (K)nights, Fictional Locations, Just in Time,
  Lyrics) stay at 80 on purpose.
- **Mode bylines** (the small gray line under each mode's name on the TV
  and phone tiles, `public/modes.js`): Thinking Pants reads "Board
  trivia, bet big" so strangers know it's trivia, its "Beta" tag is gone,
  and the gray was brightened for dim pubs (Randy, Nov 2026).
- **Thinking Pants keeps its name** (Randy, Nov 2026: the family agrees
  it's "the right amount of silly, accurate, and inside joke"). "Trivia
  Night" was considered and dropped.
- **Standalone states quiz page** (Randy, Nov 2026, "another time"): his
  100 state pictures as a phone quiz anyone can run.
- **TV themes: tried and dropped** (Randy, Nov 2026: "They just don't do
  it for me. I tried. Not worth it."). Seasonal decorations pinned to the
  TV's fixed parts (Christmas, Autumn, Mardi Gras, Fourth of July) went
  from campy to gaudy, then to four understated slots, and still didn't
  earn their place; the code, /admin setting and art were removed. The
  `theme` columns go with `cleanup_dec_2026.sql`.
  The scheduled announcement is the venue feature to invest in instead.
- **Double Take** (the name, Randy Nov 22: "Picture Imperfect is
  actually the better name, but Double Take rolls off the tongue better
  and requires less screen real estate"). **Built Nov 22 2026**, key
  `DOUBLE_TAKE` (`startDoubleTakeGame` and friends in `gameEngine.js`,
  `renderDoubleTakeTV` in `app.js`, `renderDoubleTake` + the gesture
  code in `play.html`). Plays the pairs marked Ready on
  /admin/double-take, up to 6 a game (Randy: so it can be tested with
  2 or 3); the lobby offers it only once one is Ready
  (`doubleTakeReadyCount`). A room plays unseen photos first
  (`room.doubleTakePlayed`). Numbers are Randy's yes to Claude's first
  guesses, `DOUBLE_TAKE_*`: +100 a find, -25 a miss (never below 0) and
  2s dimmed, a 500 pot draining over 90s, the leftover split evenly
  among everyone who found one, the muscle badge + 100 for 3 of a
  photo's 5, Lost in Space for 2+ misses, a tap counts 30 px outside a
  box. **After the first real game (Randy, Nov 23):**
  the phone shows **both photos**, the changed one on top and the
  original below (comparing a TV across the room with a phone in hand
  was too hard); zoom and pan move both together and a tap counts on
  either. **The pot grows with the room**: 500 up to 3 players, +100 a
  player after, max 700 (only 5 people can share it, one per spot), set
  when each photo starts, so a mid-photo joiner hunts and shares but
  changes the pot from the next photo. **Markers** (the rings and big
  icons cluttered the photo): on the TV a find pops the finder's avatar
  in big for about a second, then it settles small on the spot (full
  opacity since Nov 23: "a smidge more apparent"); phones get a small gold dot with a white
  edge, half see-through (yours stronger), no avatars (Randy: "The TV
  is still the focal point, even if not so much in this module"), never
  red (red means wrong); spots nobody found get a thin dashed outline
  at the end. Phones never learn an unfound spot (only found ones are sent).
  The page swipe ignores drags that start on the photo (found by the
  phone test). Tested: the smoke test (bots find, miss, tap a found
  spot, leave one for the clock) and a Playwright phone (tap, miss and
  dim, a two-finger pinch that zooms without guessing, a zoomed-in tap
  on the small window, a drag that pans). **Not tested on a real
  phone yet**; no mode icon yet (👀 shows until
  `public/modes/mode-double-take.svg` exists). The design notes below
  are what it was built from: **photos are 1600x1200 (4:3) WebP, quality
  85**, pairs in `public/double-take/` as `<name>-original.webp` and
  `<name>-altered.webp`, exported from one master with identical size,
  crop and settings (the spot-finder compares pixels); each edit at least
  ~50 px across and ~80 px from the edges, the 5 spread out. a
  spot-the-difference race on Randy's own photos (or public domain /
  CC0 -- not "fair use", which is a defense, not a permission).
  - **Screens:** the TV shows the original and the altered photo side by
    side; each phone shows only the altered photo, full width (the TV
    compares, the phone points). 5 differences a photo, 6 photos a game.
  - **Phone zoom:** our own pinch-to-zoom (scale/shift on the image, not
    the browser's page zoom), so a tap maps back to the same spot at any
    zoom. A guess counts only as a quick single-finger tap (lifted within
    ~1/4 s, barely moved, no second finger during it); any two-finger
    touch or drag is zoom/pan. No double-tap zoom (reads as two guesses):
    a "Fit" button resets. A small marker shows where your guess landed.
    Generous hit zones. Needs a real-phone test (iPhone and Android).
  - **Scoring:** a flat score per find (Randy: keep it playful, no "I
    already touched that!"). First finder locks the spot: it's circled on
    the TV and every phone, and tapping it again does nothing (late, not
    wrong). A miss costs a small point loss and dims that phone for 2
    seconds with a cheeky line (rotate 5-6). **Badges: `public/muscle.svg`**
    (already drawn, with a "3" on it -- "perfect for this") for finding 3
    of the 5 on one photo, plus a bonus; watch it in 2-player games, where
    it'll be common (like traps -> Plain boards). **`public/spectrum-lost-in-space.svg`**
    (Randy's suggestion) for 2 or more missed taps in a round.
  - **The clock is a shrinking points pot** (Randy's idea, like Letter
    Rip's pot): shown on the TV in place of the seconds. When all 5 are
    found, what's left is split **equally among everyone who found at
    least one** (Claude's suggestion, Randy undecided: an even split for
    all rewards free riders; a split by finds just repeats per-find
    scoring). Pot at zero = no leftover. Idea: a wrong tap also shaves the
    shared pot a little, so the room polices spamming itself.
  - **Admin: built** (Nov 22 2026), `/admin/double-take`
    (`public/admin-double-take.html`, linked from /admin; best on a
    computer). Photos are **not uploaded to the site** (Render's disk is
    wiped on every deploy): Randy uploads each pair to
    `public/double-take/` on GitHub, and after the deploy the page lists
    it. The browser compares the two photos pixel by pixel (8 px squares,
    within 24 px = one difference; Low/Normal/High sensitivity) and
    proposes boxes; Randy moves, resizes, draws, merges or deletes them,
    with Flicker and Differences views, and it checks the spec (5 spots,
    50x50 px, 80 px from edges and apart). Save stores only the boxes and
    a Ready flag in `double_take_photos` (`double_take.sql`, in photo
    pixels; `src/services/doubleTake.js`). The game will pad each box
    when it checks a tap. On the Allen Street test pair, Normal found
    exactly its 5 changes and flagged the two real problems (the
    building and graffiti overlap; the ghost eyes are 96x24).
  - **Size:** medium -- about Letter Rip's Spotlight plus the admin page,
    and a session for zoom. Reuses picture preloading/disguised addresses,
    the TV layout, scores, venue memory and the smoke test (a bot taps
    known spots). Content is Randy's: ~40 pairs for real depth.
  - **Open:** pot size and speed, points per find and per miss (first
    guess: +100 / -25), round length. **The leftover split stays even**
    (Randy, Dec 2).
- **Other modes inside Thinking Pants** (the family's ask, Nov 24 2026;
  Randy "not convinced", talking it over with family and friends). Claude's
  suggestion if it happens: a guest round between board rounds (one Pin
  Drop round or one Letter Rip puzzle), not guest tiles (sweeps, traps and
  the board's pace assume right/wrong tiles), a per-code setting, never the
  social modes. Randy's worry: it takes away the pub-night trivia feel.
- **Double Take photos:** Randy is at 25 (Nov 24), about 4 games before a
  room repeats.
- **RandoMania!-lite, the ambient screen** (Randy, Nov 24 2026; an idea,
  **nothing built; paused Nov 25** "for a later time, if the demand
  arises": a second product whose upkeep -- content every few days, all-day
  uptime, deploys squeezed outside live hours, names, advertisers -- would
  drain the main platform. If it returns: venue research first, then a
  small pilot -- a separate service, trivia, flags and maps only, ads as
  plain images, one venue for a month, measuring whether people scan and
  play. Phone side as discussed: a "Be right back" button, no ads on
  phones, "Next up in 12" plus your last result between items): a slow trickle of questions on TVs in waiting rooms,
  restaurants and pubs on non-trivia nights, to introduce the platform and
  carry ads, asking nobody to show up at a set time. Draft set:
  `content/lite/set_01_pickles_and_pins.csv` (Pickles & Pins is the test
  venue).
  - **Randy's rules:** (1) **no gameplay content reused** (questions,
    question pictures, puzzles); everything else is welcome: the logo,
    the avatars, the world map (Randy, Nov 24). (2) Hardware is a
    non-issue: if a $30 stick is a sticking point, the product isn't one
    owners beg to say yes to. (3) **The TV is silent; phone sounds stay
    exactly as in the main game** (Randy: it's the introduction to how
    RandoMania! phones behave, and players can mind their own volume).
    (4) **Scoring: you vs AVERAGE** (being worked out). Each item scores
    0 to 1 (right = 1; a clue ladder or a closest-number answer, part of
    1); your score is your average; AVERAGE (all caps, a row on the board)
    is everyone's, everywhere. Until enough people have answered, both
    lean on a starting value (Claude: `(sum + start x k) / (n + k)`, so a
    newcomer starts level with AVERAGE and one lucky answer can't top the
    board). (5) **One instance for everyone**, with real names (players
    want theirs on the screen): a filter for the worst names, the room
    can hide a name, and /admin can too. Board row: avatar, name,
    location, badges, score. **Location comes from the QR code** the phone
    scanned (each screen belongs to a venue on /admin), never GPS.
  - **Shape (agreed so far, Nov 24):** **45+ minutes of play an hour**,
    then breaks, ads and messages; facts, ads and venue lines are
    sprinkled between items, never saved up in one block. Live hours per
    screen. **One-round servings**, each scoring 0 to 1: a Trivi-yeah!
    question (new text, plus "closest number" items), a Flag Me Down flag
    (clue ladder 1 / 0.75 / 0.5 / 0.25), a Country Monkey map, a **Pin
    Drop place with both stages** (Randy: "almost integral"; score =
    points / 1,500, the most a perfect stay can earn), **one Letter Rip
    puzzle** (score = the pot when you solve / 1,000; letter points
    dropped), and **one Double Take photo against the clock only** (no
    locking: everyone hunts their own copy; score = finds / 5). Thinking
    Pants and the social modes are out. **Pictures:** every flag and map
    may be reused; landmark and art photos at most one each a week;
    Double Take gets its own new pairs (Randy: about 3 a week). Its own
    table for the sets.
  - **How it would run (Claude):** like a TV channel, not a room. The
    clock decides what's on (7:14 = item 12 everywhere), so a deploy
    changes nothing on screen and the TV's fallback simply reconnects.
    Each screen gets a long private link from /admin, opened once on the
    TV; its QR code carries the venue, so a phone that scans it is "at"
    that venue without picking. Its own small engine and TV page, apart
    from rooms and `gameEngine.js`, so it can't hurt a game night.
  - **Screens and QR codes (Randy, Nov 25):** no login on the TV. /admin
    adds a screen to a venue and gives it a **long private link**
    (`randomania.tv/screen/<secret>`), opened once on the TV or typed
    into a signage player; one link per TV, a leaked one reissued on
    /admin. The link only shows what's on (the clock decides), so there's
    nothing to persist; scores live in memory, so deploys stay outside
    live hours. Each venue gets a **permanent, readable QR code**
    (`randomania.tv/lite?at=pickles-pins`; readable "for now"): scan,
    name, avatar, Join, "Playing at Pickles & Pins". **Printed cards**
    from /admin (Randy: "a superb feature. Let's lean into it"): table
    tents, menu inserts, a card by the register, so people scan from
    their seat. A static code can be shared and played from home; the
    stakes are low, and /admin can change a venue's code.
  - **Names (Randy, Nov 25; lite only, never the main game):** a filter at
    Join (a friendly "Try another name", no reason given) that undoes
    tricks first (case, spaces, number swaps like sh1t, stretched
    letters, look-alike and invisible characters); the worst terms are
    caught anywhere, ordinary swears only as whole words (so Cassandra
    and Hancock pass). Start from a maintained open list (e.g. the MIT
    `obscenity` package, credited on /info) plus our own words added on
    /admin. Also blocked: web addresses, @handles and phone numbers (no
    ads in names), names like AVERAGE, RandoMania, Admin, Staff, Host or a
    venue's, and anything past ~16 characters. **No emojis**: letters,
    numbers, spaces and simple punctuation only; the avatar carries the
    personality. **The room hides a name**: 3 different players tap Hide
    and it becomes the avatar + "Player" everywhere; the player is asked
    to pick another, and one hidden twice in a day gets a generated name
    ("Sneaky Otter") for the rest of it. /admin lists the names on air
    with Hide. **A new name shows on its own venue's TV at once and on
    other venues' TVs after 3 minutes** unhidden (Randy's compromise), so
    a slip is seen in one room, not across town.
  - **The TV (Randy, Nov 25):** the main game's frame (top bar, stage,
    rail, footer, fonts). Top bar: wordmark, the venue's name or logo
    where "Room 1234" sits, the clock; no room code. Stage: the item, and
    a fuller reveal for a silent room (the answer big, "61% got it"
    everywhere and "Pickles & Pins: 3 of 4", the fact). Rail: this
    venue's players with AVERAGE among them, then the top 3 everywhere
    with their locations (only the top everywhere when nobody here
    plays). Footer: a bigger QR code, "Scan to play · free, no app", on
    screen through everything; an ad never covers it. Facts, venue lines
    and ads take over the stage for 10-15s; **ads are one 16:9 image
    with a small "Sponsored" label** (Randy: "we'll see how it works in a
    real setting"). The break reuses the venue break screen with a
    countdown to the next hour. **No hourly podium** and **no growing QR
    nudge** when nobody's playing (Randy: out). **Burn-in drift:** the
    fixed parts shift a few pixels every few minutes, unnoticed (always-on
    TVs, OLEDs especially). Outside live hours, a dim card with the hours
    and the QR code.
  - **Ads:** real ones, free while testing ("money after proof"). Images
    uploaded through GitHub like photos; a schedule; counts only (time on
    air, phones playing) to show advertisers; venues can refuse a
    category (no alcohol ads in a waiting room).
  - **Rivalries:** probably not here (a quiet bar has 3 players; that's
    noise). Better as two RandoMania! nights in two towns on the same
    night with the same questions (Baltimore vs Pittsburgh), on the main
    platform.
  - **Before any code:** Randy looks at venue displays (what box runs the
    screen? many signage players can show a web page), asks 2-3 venues
    whether they'd show it, and judges whether a set of 30 is fun at 90s
    pacing. Tests: low friction, cheap to run, easy to build, and no drain
    on the main platform (Randy: "scope creep is a real thing").
- **Mind Field:** a name saved for a future mode built around hidden traps
  on a board.
- **Final Wager clues elsewhere: tabled** (Randy, Nov 2026: a clue that
  doesn't match what the player needs, or is misunderstood, distracts;
  "It works so well in Country Monkey, but maybe that's the limit of this
  particular mechanic"). Flag Me Down (3 clues) and Country Monkey (1)
  keep theirs.

