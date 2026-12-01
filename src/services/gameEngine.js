import pool, { isDatabaseDownError, DATABASE_DOWN_MESSAGE } from '../config/database.js';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { listPhotoPairs, doubleTakeReadyCount } from './doubleTake.js';
import { loadPinDropPlaces, pinDropReadyCount, PIN_DROP_MIN_PLACES } from './pinDrop.js';
import { loadMediumRareQuestions, mediumRareReady, MEDIUM_RARE_TIERS } from './mediumRare.js';
import { milesBetween } from './pinMap.js';
import { pinDropMap, PIN_DROP_MAPS } from './localMaps.js';
import { recordStat, recordModeStat } from './gameStats.js';

export const activeRooms = {};

// ==========================================
// ONE ROOM'S BUG STAYS IN THAT ROOM (Nov 2026)
// ==========================================
// Rooms run on ~50 timers. An error thrown inside any timer used to crash
// the whole server: Render restarts it in seconds, but every live room
// everywhere -- scores, lobbies, a pub's running tally -- was gone. Now
// every timer this file sets runs through guardTimer: an error is logged,
// and only the room it belongs to goes back to its lobby (roster and the
// night's tally kept), with a short notice on the TV. Everyone else keeps
// playing.
//
// Which room? Each phone message runs inside roomContext (see
// handleIncomingMessage), and Node carries that context into every timer
// and promise it starts, however deep the chain goes.
const roomContext = new AsyncLocalStorage();
const nativeSetTimeout = globalThis.setTimeout;
const nativeSetInterval = globalThis.setInterval;
// A room that keeps breaking (the same bug every time it restarts) is
// closed rather than looped forever.
const ROOM_CRASH_LIMIT = 3;
const ROOM_CRASH_WINDOW_MS = 10 * 60 * 1000;

export function runInRoom(roomCode, fn) {
    return roomContext.run(roomCode || null, fn);
}

export function handleRoomCrash(error, roomCode = roomContext.getStore()) {
    console.error(`❌ [Room ${roomCode || '?'}] Error contained, server still running:`, error && error.stack || error);
    const room = roomCode && activeRooms[roomCode];
    if (!room || room.recoveringFromCrash) return;
    const now = Date.now();
    // The database being unreachable isn't this room's bug (Nov 2026
    // resilience work): it says so plainly and doesn't count toward the
    // three breaks that close a room, so a short outage can't close rooms.
    const databaseDown = isDatabaseDownError(error);
    room.crashTimes = (room.crashTimes || []).filter(t => now - t < ROOM_CRASH_WINDOW_MS);
    if (!databaseDown) room.crashTimes.push(now);
    room.recoveringFromCrash = true;
    try {
        if (room.crashTimes.length >= ROOM_CRASH_LIMIT) {
            console.error(`❌ [Room ${roomCode}] Broke ${room.crashTimes.length} times in 10 minutes. Closing it.`);
            closeRoom(roomCode);
            return;
        }
        // An announcement on screen ends (and the room's clocks run again)
        // before the room goes back to its lobby.
        room.announcementPending = null;
        endAnnouncement(roomCode);
        broadcastToRoom(roomCode, { type: 'CONTENT_UNAVAILABLE', message: databaseDown ? DATABASE_DOWN_MESSAGE : "Something went wrong with that game. Back to the lobby." });
        resetRoomToLobby(roomCode);
    } catch (recoveryError) {
        console.error(`❌ [Room ${roomCode}] Couldn't recover. Closing it:`, recoveryError && recoveryError.stack || recoveryError);
        try { closeRoom(roomCode); } catch (e) { delete activeRooms[roomCode]; }
    } finally {
        if (activeRooms[roomCode]) activeRooms[roomCode].recoveringFromCrash = false;
    }
}

function guardTimer(fn) {
    if (typeof fn !== 'function') return fn;
    return (...args) => {
        try {
            const result = fn(...args);
            // An async callback's rejection is caught here too, when the
            // callback hands its promise back.
            if (result && typeof result.catch === 'function') result.catch(error => handleRoomCrash(error));
        } catch (error) {
            handleRoomCrash(error);
        }
    };
}

// Shadow the globals for this whole file, so every existing and future
// setTimeout/setInterval here is guarded without touching each call.
//
// They're also pausable, room by room (Nov 2026, for the venue
// announcement: at 8:00 the game stops for a charter reading or a moment
// of silence, then carries on exactly where it was). A timer set inside a
// room's context is remembered with that room; pausing the room stops
// every one of them and remembers the time each had left, and resuming
// starts them again with that time. Every clock in the game is one of these
// timers (the countdowns tick down once a second), so the whole room
// freezes and resumes without each mode knowing about it.
// A timer set outside any room (server-wide sweeps) works as before.
const nativeClearTimeout = globalThis.clearTimeout;
const roomTimers = new Map();   // room code -> Set of its live timers
const pausedRooms = new Set();  // room codes whose timers are paused

function armRoomTimer(t, ms) {
    t.due = Date.now() + ms;
    if (!t.repeat) { t.handle = nativeSetTimeout(t.fire, ms); return; }
    if (ms === t.ms) { t.handle = nativeSetInterval(t.fire, t.ms); return; }
    // An interval resumed partway to its next tick: finish that wait, then
    // tick on its usual beat.
    t.handle = nativeSetTimeout(() => {
        t.handle = nativeSetInterval(t.fire, t.ms);
        t.fire();
    }, ms);
}

function forgetRoomTimer(t) {
    const set = roomTimers.get(t.code);
    if (!set) return;
    set.delete(t);
    if (!set.size) roomTimers.delete(t.code);
}

function startTimer(fn, ms, args, repeat) {
    const guarded = guardTimer(fn);
    const code = roomContext.getStore();
    if (!code) return repeat ? nativeSetInterval(guarded, ms, ...args) : nativeSetTimeout(guarded, ms, ...args);
    const t = { isRoomTimer: true, code, repeat, ms: Math.max(1, Number(ms) || 0), handle: null, due: 0, remaining: 0, done: false };
    t.fire = () => {
        if (t.done) return;
        if (repeat) t.due = Date.now() + t.ms;
        else { t.done = true; t.handle = null; forgetRoomTimer(t); }
        guarded(...args);
    };
    if (!roomTimers.has(code)) roomTimers.set(code, new Set());
    roomTimers.get(code).add(t);
    // A timer started while its room is paused (a late database answer,
    // say) waits for the room to resume.
    if (pausedRooms.has(code)) t.remaining = t.ms;
    else armRoomTimer(t, t.ms);
    return t;
}

function stopTimer(t) {
    if (t && t.isRoomTimer) {
        t.done = true;
        if (t.handle) nativeClearTimeout(t.handle);
        t.handle = null;
        forgetRoomTimer(t);
        return;
    }
    nativeClearTimeout(t);
}

// eslint-disable-next-line no-shadow
const setTimeout = (fn, ms, ...args) => startTimer(fn, ms, args, false);
// eslint-disable-next-line no-shadow
const setInterval = (fn, ms, ...args) => startTimer(fn, ms, args, true);
// eslint-disable-next-line no-shadow
const clearTimeout = stopTimer;
// eslint-disable-next-line no-shadow
const clearInterval = stopTimer;

function pauseRoomTimers(roomCode) {
    if (pausedRooms.has(roomCode)) return;
    pausedRooms.add(roomCode);
    const now = Date.now();
    (roomTimers.get(roomCode) || []).forEach(t => {
        if (!t.handle) return;
        nativeClearTimeout(t.handle);
        t.handle = null;
        t.remaining = Math.max(1, t.due - now);
    });
}

function resumeRoomTimers(roomCode) {
    if (!pausedRooms.delete(roomCode)) return;
    // Restarted inside the room, so each timer keeps knowing its room.
    runInRoom(roomCode, () => {
        (roomTimers.get(roomCode) || []).forEach(t => {
            if (!t.done && !t.handle) armRoomTimer(t, t.remaining || t.ms);
        });
    });
}

// Every timer a room still has, stopped for good (the room is closing).
export function clearAllRoomTimers(roomCode) {
    [...(roomTimers.get(roomCode) || [])].forEach(stopTimer);
    roomTimers.delete(roomCode);
    pausedRooms.delete(roomCode);
}

// Every votable game mode. The display side (names, blurbs, icons) lives in
// public/modes.js -- keep the keys in step when adding a mode.
export const GAME_MODE_KEYS = ['TRIVI_YEAH', 'TRIVI_YEAH_II', 'COUNTRY_MONKEY', 'FLAG_ME_DOWN', 'MEDIUM_RARE', 'LETTER_RIP', 'PIN_DROP', 'DOUBLE_TAKE', 'EMPOSSDURR', 'ON_THE_SPECTRUM', 'PROFILER'];
// A venue's access code can limit which modes its rooms offer (a pub shows
// only a few) -- the vote tally only ever has those keys, so a vote for any
// other mode simply never counts.
// Trivi-yeah! is pick-a-topic trivia again (Randy, Nov 2026: "the module
// that started it all"), and a venue's house set is the first topic on its
// list. A code with no modes ticked gets every mode. A code with a ticked
// list (a pub) gets Trivi-yeah! exactly when it has a house set, as before
// (its /admin checkbox went when Trivi-yeah! became the venue's own game).
// One kind of access code (Randy, Nov 2026): no HOME/PUB switch. The code's
// list of modes is the only thing that limits what a room plays -- nothing
// ticked means everything. Trivi-yeah! plays the topic pick everywhere, the
// house set first when the code has one. (It used to be house-set-only at a
// pub; dropped, since a venue that shouldn't have general topics just leaves
// Trivi-yeah! off its list.) A code with house questions keeps Trivi-yeah!
// even if its list was ticked before the Trivi-yeah! checkbox came back.
export function allowedModesFor(room) {
    // Double Take shows up only once /admin/double-take has a Ready photo,
    // and Pin Drop once its places are in the database.
    const offered = GAME_MODE_KEYS.filter(key =>
        (key !== 'DOUBLE_TAKE' || doubleTakeReadyCount() > 0) &&
        (key !== 'MEDIUM_RARE' || mediumRareReady()) &&
        (key !== 'PIN_DROP' || pinDropReadyCount() >= PIN_DROP_MIN_PLACES));
    const venue = room && room.venue;
    const ticked = venue && venue.allowedModes && venue.allowedModes.length ? venue.allowedModes : null;
    // (Double Take sat out of the lobby for a day to keep it at nine tiles;
    // it came back with the 4-wide grid -- the family "were gravely
    // disappointed with its removal", Randy, Nov 24 2026.)
    if (!ticked) return [...offered];
    const keep = offered.filter(key => ticked.includes(key) || (key === 'TRIVI_YEAH' && venue.houseSet));
    return keep.length ? keep : [...offered];
}

// How the venue's Trivi-yeah! is dressed: its logo and name (the byline).
export function venueBrand(room) {
    const venue = room && room.venue;
    if (!venue || !venue.houseSet) return null;
    return { name: venue.name || venue.houseSet.label, logoUrl: venue.logoUrl || null, tagline: venue.tagline || null };
}
export function emptyModeVotes(room) {
    return Object.fromEntries(allowedModesFor(room).map(key => [key, 0]));
}

// Recognized subcategory values for TRIVI_YEAH specifically; the per-group
// depth check below (MIN_GROUP_SIZE_FOR_DISTRACTORS) is what actually excludes
// any specific category+subcategory+faction combo that's too thin to supply
// distractors -- this list is just which values are queried for at all. Other
// game modes (Country Monkey, etc.) define their own subcategory vocabulary
// and aren't filtered against this list -- see loadQuestionBank.
const ELIGIBLE_SUBCATEGORIES = ['PERSON', 'PLACE', 'THING', 'EVENT', 'DATE'];
const MIN_GROUP_SIZE_FOR_DISTRACTORS = 4; // correct answer + 3 distractors
const MIN_OWN_WRONG_ANSWERS = 3; // a question with its own pool needs at least 3 to draw from
const MAX_QUESTIONS_PER_GAME = 30;
const MIN_QUESTIONS_PER_GAME = 12;
// Fixed length, no lobby picker for this right now. Was 15; Randy cut it to
// 12 (Oct 2026) to match Profiler's 12 rounds -- consistency across modes.
const DEFAULT_QUESTIONS_PER_GAME = 12;
// Post-game Play Again / Main Menu votes wait this long from the FIRST vote
// cast before resolving with whatever's been cast so far -- long enough that
// everyone actually gets to read the final leaderboard before the room
// moves on, but short enough that it can't be stalled forever by someone who
// never taps anything. Was 20s with a majority early-out; Randy's call was
// that the room only moves on once EVERYONE has voted (or this runs out), so
// 3 of 5 can't drag the table off a game the others were still enjoying.
// See castReturnToLobbyVote.
const GAME_OVER_RETURN_VOTE_SECONDS = 30;
// How long a room survives after its last active player leaves, before it's
// actually closed and the room code freed up -- long enough that a group
// stepping away for a short break (or just wrapping up for now) can come
// straight back to the same code instead of recreating the room from
// scratch. Cancelled the moment anyone (re)joins -- see the join handler.
const ROOM_EMPTY_GRACE_MS = 30 * 60 * 1000;
const REVEAL_DURATION_MS = 5000;
// A question with a fact (the sheets' `facts` column, Randy, Nov 2026: "a
// rare bonus") holds its reveal this much longer, so the room can read it.
const FACT_EXTRA_MS = 3000;
const factOf = row => (row && row.facts ? String(row.facts).trim() : '') || null;

// The questions table only has a facts column once a category's SQL with
// facts has been run in Neon; until then, ask without it.
async function selectQuestions(sql, params) {
    try {
        return await pool.query(sql.replace('visual_asset', 'visual_asset, facts'), params);
    } catch (e) {
        if (e.code === '42703') return pool.query(sql, params); // no such column yet
        throw e;
    }
}
const GAME_ROUND_DURATION_SECONDS = 30;
const FAST_FORWARD_SECONDS = 3; // once everyone's answered, snap the clock down to this for a beat of suspense
const MAX_NAME_LENGTH = 30; // matches the phone's input maxlength
// Phones poll the room every second. One that's been silent this long has
// almost certainly been closed, so its name can be reclaimed by whoever
// types it in next (see the join handler).
const PLAYER_QUIET_RECLAIM_MS = 20 * 1000;

// EmpossDurr (impostor social-deduction mode). Round count scales with the
// roster instead of a flat number -- "roster + 3" gives a small table (5-6
// players) a couple of bonus rounds past one full impostor-rotation's worth
// of variety, without making a big table drag on forever. Bounded on both
// ends so a 2-person test room and a hypothetical 30-person room both land
// somewhere sane. Deliberately NOT a rotation/bag system -- impostor pick
// stays pure independent random every round by design (see design chat):
// true unpredictability is the point, even though it means one player might
// never get picked all game while another gets picked repeatedly.
const EMPOSSDURR_MIN_ROUNDS = 5;
const EMPOSSDURR_MAX_ROUNDS = 12;
// Real family play went both ways on this: no timer at all meant a vote
// could hang forever if someone got absorbed in conversation, but the
// original 15s/10s timers cut discussion off mid-thought. 30s for both
// votes is the compromise -- long enough for the group to actually
// wrap up, short enough that the game doesn't stall on one distracted
// player. A vote still resolves immediately if everyone submits sooner.
const EMPOSSDURR_VOTE_SECONDS = 30;

// On the Spectrum (agree/disagree slider-guessing mode). Points are a flat
// lookup by distance from the named player's locked-in target, not a curve --
// simple to explain out loud at the table, which matters more here than a
// mathematically "smoother" formula would.
const ON_THE_SPECTRUM_EXACT_POINTS = 7;
const ON_THE_SPECTRUM_WITHIN_3_POINTS = 4;
const ON_THE_SPECTRUM_WITHIN_5_POINTS = 2;
const ON_THE_SPECTRUM_WITHIN_8_POINTS = 1;
// Purely for the "Lost in Space" badge, not scoring -- anything past 8 away
// already earns 0 points, so this just adds a laugh on top of a whiff big
// enough to actually be funny rather than just "not close."
const ON_THE_SPECTRUM_LOST_IN_SPACE_DISTANCE = 25;
// Same "give the room time to actually argue about it" reasoning as the
// GAME_OVER return vote, just longer -- the whole point of the reveal is the
// discussion afterward, not rushing to the next topic.
const ON_THE_SPECTRUM_CONTINUE_SECONDS = 45;
// On a shared TV that can't scroll, this is roughly the ceiling before rows
// get too thin to read from across a room -- the rest of the sorted list
// still goes to every phone in full.
const ON_THE_SPECTRUM_TV_REVEAL_LIMIT = 6;

// Clamps a requested question count into [MIN_QUESTIONS_PER_GAME,
// MAX_QUESTIONS_PER_GAME]. Falls back to the fixed default for anything
// missing/non-numeric. The bounds stay in place (and this stays exported) for
// whenever a "Game Night" picker resurfaces the choice; today no caller passes
// a real value, so every room lands on the fixed DEFAULT_QUESTIONS_PER_GAME (12).
export function resolveRequestedQuestionCount(rawValue) {
    const parsed = parseInt(rawValue, 10);
    if (Number.isNaN(parsed)) return DEFAULT_QUESTIONS_PER_GAME;
    return Math.max(MIN_QUESTIONS_PER_GAME, Math.min(parsed, MAX_QUESTIONS_PER_GAME));
}

// Picks k items, each draw weighted by weightOf(item) among what's left.
function weightedSampleWithoutReplacement(items, weightOf, k) {
    const remaining = items.map(item => ({ item, weight: Math.max(0, weightOf(item)) }));
    const picked = [];
    while (picked.length < k && remaining.length) {
        const total = remaining.reduce((sum, entry) => sum + entry.weight, 0);
        let roll = Math.random() * total;
        let index = remaining.findIndex(entry => (roll -= entry.weight) < 0);
        if (index < 0) index = remaining.length - 1;
        picked.push(remaining.splice(index, 1)[0].item);
    }
    return picked;
}

function shuffleArray(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

// The real trivia main categories -- their keys double as the `category`
// column value in the questions table, so loadQuestionBank can filter
// directly on room.activeCategoryKey with no separate mapping step.
const TRIVIA_CATEGORIES = [
    { key: 'WWII_HISTORY', label: 'WWII History' },
    { key: 'PRIMARY_SCHOOL', label: 'Primary School' },
    { key: 'POP_CULTURE', label: 'Pop Culture' },
    { key: 'SCIENCE', label: 'Science' },
    { key: 'CAPITALS', label: 'Capitals' },
    { key: 'GEOGRAPHY', label: 'Geography' }
];
// The questions table's game_mode column predates the room-state vote keys
// (TRIVI_YEAH, COUNTRY_MONKEY, ...) and TRIVI_YEAH's rows were already seeded
// under 'TRIVIA' -- kept as a one-off exception rather than renamed. Every
// mode added since just uses its own vote key as the DB value directly, so
// no mapping entry is needed for them.
function gameModeToDbValue(winningGameMode) {
    return winningGameMode === 'TRIVI_YEAH' ? 'TRIVIA' : winningGameMode;
}

// Country Monkey's explicit "pull from every region" option -- unlike the
// per-region keys (AFRICA, EUROPE, ...) this deliberately matches no real
// `category` value, so loadQuestionBank's filter is skipped and it draws
// from the mode's whole pool.
const ALL_REGIONS_KEY = 'WORLDWIDE';

// Real category keys (WWII_HISTORY, Country Monkey's AFRICA/EUROPE/etc.)
// come straight from the `category` column and should filter the question
// bank. The content-less modes' placeholder categories (getCategoriesForMode)
// use synthetic CAT_1/CAT_2/CAT_3 keys instead, which never match a real
// category value -- this tells the two apart without needing a mode-by-mode
// allowlist. ALL_REGIONS_KEY is deliberately non-filtering too.
function isRealCategoryKey(categoryKey) {
    return !!categoryKey && categoryKey !== ALL_REGIONS_KEY && !/^CAT_\d+$/.test(categoryKey);
}

// Shared category list lookup so lobby, category, and reconnect/catch-up
// broadcasts never fall out of sync with each other. The other game modes
// don't have real question content yet, so their categories are synthetic
// placeholders (CAT_1/2/3 keys) that loadQuestionBank never filters on.
export function getCategoriesForMode(winningGameMode, room = null) {
    // Trivi-yeah!'s topics are worked out per room when the game opens
    // (openTriviaTopicPick): the venue's house set, then every playable
    // Thinking Pants category.
    if (winningGameMode === 'TRIVI_YEAH') return (room && room.triviaTopics) || [];
    // Pin Drop on a code with local maps: the world or one of them.
    if (winningGameMode === 'PIN_DROP') return pinDropMapChoices(room).map(k => ({ key: k, label: PIN_DROP_MAPS[k].name }));
    if (winningGameMode === 'COUNTRY_MONKEY') {
        return [
            // 5 regions + World Wide (Randy's call, Oct 2026): Southeast
            // Asia (11 countries) and the Pacific (8) were too thin for a
            // full game, so they folded into ASIA -- same key, new label.
            { key: 'AFRICA', label: 'Africa' },
            { key: 'EUROPE', label: 'Europe' },
            { key: 'ASIA', label: 'Asia & Pacific' },
            { key: 'MIDDLE_EAST_ASIA', label: 'Middle East' },
            { key: 'AMERICAS', label: 'Americas' },
            { key: ALL_REGIONS_KEY, label: 'World Wide!' }
        ];
    }
    // ON_THE_SPECTRUM and EMPOSSDURR have no category vote at all -- see
    // executeLobbyPhaseExpiration, which skips straight into the game for
    // both. ON_THE_SPECTRUM has one unified statement pool with no theme to
    // pick between; EmpossDurr's word pool was already unified the same way,
    // with nothing behind its old CAT_1/2/3 vote screen to actually filter.
    // TRIVI_YEAH also bypasses the vote now (see executeLobbyPhaseExpiration)
    // but still picks a real category -- just automatically instead of by vote.
    return TRIVIA_CATEGORIES;
}

// The phones' Info page "last question" recap (play.html). Set at the same
// moment the TV reveals the answer, never before, so it can't spoil
// anything; tagged with the game it belongs to so a new game starts clean.
// Lists who answered and who was right -- the TV shows that already.
function setPhoneRecap(room, { stat, ...recap }) {
    room.phoneRecapSeq = (room.phoneRecapSeq || 0) + 1;
    room.phoneRecap = {
        id: room.phoneRecapSeq,
        epoch: room.gameEpoch || 0,
        playerCount: Object.values(room.players).filter(p => !p.left).length,
        ...recap
    };
    // Game stats (gameStats.js): the reveal is when a question is done, so
    // it's counted here -- asked once, how many answered, how many right.
    // Counts only; the names in the recap never leave the room.
    if (stat) {
        recordStat(stat.kind, stat.item, {
            label: stat.label || recap.answer || null,
            plays: 1,
            answers: (recap.answered || []).length,
            hits: (recap.right || []).length,
            total: stat.total || 0
        });
    }
}

function broadcastToRoom(roomCode, payload) {
    const room = activeRooms[roomCode];
    // The phones' swipe-left scoreboard (play.html) shows the standings the
    // TV was last sent, never the live scores: those move the moment
    // someone answers, before the reveal, and would give away who got it
    // right. Captured even with no TV connected -- phone-only play (a
    // school trip with no TV, Oct 2026) is exactly who it's for.
    if (room && Array.isArray(payload.players) && (payload.type === 'LEADERBOARD_UPDATE' || payload.type === 'GAME_OVER')) {
        const standings = payload.players.filter(p => !p.left).slice().sort(compareByRank)
            .map(p => ({ name: p.name, emoji: p.emoji || null, score: p.score || 0 }));
        // A new version only when the scoreboard really changed, so phones can
        // skip re-downloading it every second (see /api/room-status). Random,
        // not a counter, so a phone's old version never matches a new room.
        if (JSON.stringify(standings) !== JSON.stringify(room.phoneStandings)) {
            room.phoneStandings = standings;
            room.phoneStandingsVersion = Math.random().toString(36).slice(2, 10);
        }
        updateTeamScores(room);
    }
    if (!room) return;
    // Every TV message is numbered and the last TV_LOG_SIZE are kept, so a
    // TV whose live connection drops (a Wi-Fi blip) or never opens (a
    // strict hotel or school network) can fetch what it missed over plain
    // web requests instead -- /api/tv-events (Nov 2026).
    room.tvSeq = (room.tvSeq || 0) + 1;
    const message = JSON.stringify({ ...payload, _seq: room.tvSeq });
    if (!room.tvLog) room.tvLog = [];
    room.tvLog.push({ seq: room.tvSeq, message });
    if (room.tvLog.length > TV_LOG_SIZE) room.tvLog.shift();
    if (room.screens) {
        room.screens.forEach(socket => {
            if (socket.readyState === 1) {
                socket.send(message);
            }
        });
    }
    // On a teams night the TV's rail ranks teams: send their scores right
    // behind every scoreboard update.
    if (payload.type === 'LEADERBOARD_UPDATE' && teamsActive(room)) broadcastToRoom(roomCode, teamsMessage(room));
}

// ~2 minutes of a busy game (the answer clock sends one a second), far
// more than a TV checking in twice a second ever needs.
const TV_LOG_SIZE = 150;

// The TV messages after `after`, or null if some have already been
// dropped from the log (the TV then starts over from a fresh snapshot).
export function tvMessagesSince(room, after) {
    const log = room.tvLog || [];
    if (!log.length) return (room.tvSeq || 0) <= after ? [] : null;
    if (after < log[0].seq - 1) return null;
    return log.filter(e => e.seq > after).map(e => e.message);
}

// A TV counts as connected with an open live connection, or if it checked
// in over the fallback in the last few seconds.
export function tvIsConnected(room) {
    return (room.screens || []).some(socket => socket.readyState === 1)
        || Date.now() - (room.tvLastPoll || 0) < 5000;
}

// Fired right before a content-missing bounce-to-lobby (see the empty-bank
// and EmpossDurr-startup catch above) so the TV shows *why* everyone just
// got dropped back to module selection instead of it looking like the app
// silently broke. TV-only -- phones just quietly follow the room back to
// the lobby like any other reset, same as they already do.
// With the error that stopped the game: if the database couldn't be
// reached (Nov 2026 resilience work), say that instead of blaming the deck.
function broadcastContentUnavailable(roomCode, deckLabel, error = null) {
    broadcastToRoom(roomCode, {
        type: 'CONTENT_UNAVAILABLE',
        message: isDatabaseDownError(error)
            ? DATABASE_DOWN_MESSAGE
            : `${deckLabel} isn't ready yet. Back to the lobby.`
    });
}

// ==========================================
// PHASE 1: LOBBY MACHINERY
// ==========================================
// The lobby's backstop clock, restarted by every join (Randy, Nov 28 2026:
// 300s, was 60 -- players joining needed more time; Start still moves the
// room along as soon as everyone taps it).
const LOBBY_SECONDS = 300;
function startLobbyCountdown(roomCode, seconds = LOBBY_SECONDS) {
    const room = activeRooms[roomCode];
    if (!room) return;
    if (room.lobbyWaitingForVote) return; // see executeLobbyPhaseExpiration

    room.lobbySecondsLeft = seconds;
    if (room.lobbyTimerInterval) return;

    room.lobbyTimerInterval = setInterval(() => {
        room.lobbySecondsLeft--;
        
        if (room.lobbySecondsLeft > 0) {
            broadcastToRoom(roomCode, { type: 'LOBBY_TIMER_TICK', secondsLeft: room.lobbySecondsLeft + " s" });
        } else {
            executeLobbyPhaseExpiration(roomCode);
        }
    }, 1000);
}

function executeLobbyPhaseExpiration(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    if (room.lobbyTimerInterval) {
        clearInterval(room.lobbyTimerInterval);
        room.lobbyTimerInterval = null;
    }

    // A night's lineup: its next game starts, no vote needed.
    if (lineupActive(room)) { startLineupGame(roomCode); return; }

    // Nobody has picked a game (Randy, Nov 2026): the room waits rather than
    // starting whichever game is first in the list -- no game leader, so the
    // room decides. The first vote restarts a short clock (lobbyVoteCast).
    if (!lobbyHasAVote(room)) {
        room.lobbyWaitingForVote = true;
        broadcastToRoom(roomCode, { type: 'LOBBY_WAITING_FOR_VOTE' });
        return;
    }
    room.lobbyWaitingForVote = false;
    startGameForMode(roomCode, calculateElectionWinner(room));
}

function lobbyHasAVote(room) {
    return Object.values(room.players).some(p => !p.left && p.vote && room.votes && room.votes[p.vote] !== undefined);
}

// After the clock ran out with no votes, the first vote gives everyone else
// 15 seconds to weigh in before the game starts.
const LOBBY_SECONDS_AFTER_FIRST_VOTE = 15;
function lobbyVoteCast(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.lobbyWaitingForVote || !lobbyHasAVote(room)) return;
    room.lobbyWaitingForVote = false;
    startLobbyCountdown(roomCode, LOBBY_SECONDS_AFTER_FIRST_VOTE);
    broadcastToRoom(roomCode, { type: 'LOBBY_TIMER_TICK', secondsLeft: `${LOBBY_SECONDS_AFTER_FIRST_VOTE} s` });
}

// ---------- A night's lineup (Randy, Nov 29 2026) ----------
// Newcomers stalled in front of a dozen tiles ("analysis paralysis"), so a
// code can line up the first stretch of the night on /admin: games in
// order, each with an optional break after it. No game leader: the clock
// (or everyone tapping Start) moves it along, and the room can still vote
// to end a game, which moves on to the next one. There's no skip vote
// (Randy: "I don't want to lose people, and I don't want to force people";
// newcomers won't know what they're missing). Once the list is played, the
// lobby goes back to voting for the rest of the night; the night tally
// runs across all of it.
//   room.itinerary       [{ mode, breakAfter }] from the code (server.js)
//   room.itineraryIndex  the next (or current) game in the list
//   room.lineupPlaying   true while a lineup game is on (or its Game Over)
const LINEUP_LOBBY_SECONDS = 30;     // "Up next" between lineup games, then it starts
const LINEUP_GAME_OVER_SECONDS = 45; // the final standings, then on (or once everyone taps Next)
const LINEUP_DEFAULT_BREAK_MINUTES = 10; // a ticked break when the code's breaks are Off

// Modes that can be played right now (Double Take needs Ready photos, Pin
// Drop its places). The lineup isn't limited by the code's ticked mode list:
// the venue chose these games on purpose.
function lineupPlayable(mode) {
    return GAME_MODE_KEYS.includes(mode)
        && (mode !== 'DOUBLE_TAKE' || doubleTakeReadyCount() > 0)
        && (mode !== 'MEDIUM_RARE' || mediumRareReady())
        && (mode !== 'PIN_DROP' || pinDropReadyCount() >= PIN_DROP_MIN_PLACES);
}
// Steps past any game that can't be played tonight.
function lineupSkipUnplayable(room) {
    const list = room.itinerary || [];
    while ((room.itineraryIndex || 0) < list.length && !lineupPlayable(list[room.itineraryIndex].mode)) room.itineraryIndex++;
}
function lineupActive(room) {
    if (!room || !room.itinerary || !room.itinerary.length) return false;
    lineupSkipUnplayable(room);
    return room.itineraryIndex < room.itinerary.length;
}
// What the TV and phones are told: the list, where the room is in it, and
// whether a lineup game is on. null for a room without a lineup.
export function lineupInfo(room) {
    if (!room || !room.itinerary || !room.itinerary.length) return null;
    lineupSkipUnplayable(room);
    const index = room.itineraryIndex || 0;
    const list = room.itinerary;
    const playing = !!room.lineupPlaying;
    // During a game (and its Game Over) "next" is the one after it.
    const nextIndex = playing ? index + 1 : index;
    let n = nextIndex;
    while (n < list.length && !lineupPlayable(list[n].mode)) n++;
    return {
        modes: list.map(item => item.mode),
        index,
        playing,
        next: n < list.length ? list[n].mode : null,
        nextNumber: n < list.length ? n + 1 : null,
        total: list.length,
        done: !playing && index >= list.length
    };
}
function broadcastLineup(roomCode) {
    const room = activeRooms[roomCode];
    if (room && room.itinerary && room.itinerary.length) broadcastToRoom(roomCode, { type: 'LINEUP', lineup: lineupInfo(room) });
}
function startLineupGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !lineupActive(room)) return;
    const item = room.itinerary[room.itineraryIndex];
    room.lobbyWaitingForVote = false;
    room.lineupPlaying = true;
    console.log(`[Lineup] Room ${roomCode}: game ${room.itineraryIndex + 1} of ${room.itinerary.length}, ${item.mode}.`);
    startGameForMode(roomCode, item.mode);
}
// A lineup game is over (its Game Over): a break if the list has one after
// it, then the lobby, which counts the game as played (resetRoomToLobby).
function finishLineupGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.lineupPlaying || room.gameState !== 'GAME_OVER') return;
    if (room.lineupGameOverTimer) { clearTimeout(room.lineupGameOverTimer); room.lineupGameOverTimer = null; }
    if (room.returnVoteTimeout) { clearTimeout(room.returnVoteTimeout); room.returnVoteTimeout = null; }
    room.returnVotes = new Map();
    const item = room.itinerary[room.itineraryIndex];
    if (item && item.breakAfter) {
        const minutes = (room.venue && room.venue.breakMinutes) || LINEUP_DEFAULT_BREAK_MINUTES;
        runVenueBreak(roomCode, () => resetRoomToLobby(roomCode), minutes);
    } else {
        resetRoomToLobby(roomCode);
    }
}

// Everything that happens once a mode has been chosen -- shared by the lobby
// election above and by Play Again (resetRoomForReplay), so every mode gets
// Play Again for free instead of each one needing its own shortcut.
function startGameForMode(roomCode, winningModule) {
    const room = activeRooms[roomCode];
    if (!room) return;
    room.winningGameMode = winningModule;
    recordModeStat(winningModule, { plays: 1 });
    room.statsGameStartedAt = Date.now();
    if (teamsActive(room)) {
        placeTeamlessPlayers(room);
        broadcastTeams(roomCode);
    }

    // One unified statement pool, no theme to pick between -- skip the
    // category vote screen entirely rather than make everyone click through
    // a "vote" with exactly one option.
    if (winningModule === 'ON_THE_SPECTRUM') {
        startOnTheSpectrumGame(roomCode).catch(error => {
            console.error(`❌ [On the Spectrum] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'On the Spectrum', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    // Profiler only works among people who know each other, and with fewer
    // than 4 every post is close to a coin flip -- so it won't start. Back
    // to the lobby with a notice on the TV saying why, so the room can pick
    // something else (mode votes carry over, so whoever voted Profiler can
    // switch from their phone).
    if (winningModule === 'PROFILER') {
        if (Object.values(room.players).filter(p => !p.left).length < PROFILER_MIN_PLAYERS) {
            broadcastToRoom(roomCode, {
                type: 'CONTENT_UNAVAILABLE',
                message: `Profiler needs at least ${PROFILER_MIN_PLAYERS} players. ${room.lineupPlaying ? 'On to the next game.' : 'Pick another game!'}`
            });
            resetRoomToLobby(roomCode);
            return;
        }
        startProfilerGame(roomCode).catch(error => {
            console.error(`❌ [Profiler] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'Profiler', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    if (winningModule === 'MEDIUM_RARE') {
        startMediumRareGame(roomCode).catch(error => {
            console.error(`❌ [Medium Rare] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'Medium Rare', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    if (winningModule === 'LETTER_RIP') {
        startLetterRipGame(roomCode).catch(error => {
            console.error(`❌ [Letter Rip] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'Letter Rip', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    if (winningModule === 'PIN_DROP') {
        // A code with local maps (Nov 27 2026): the room votes which map,
        // on the same screen Country Monkey's regions use.
        if (pinDropMapChoices(room).length > 1) {
            openCategoryVote(roomCode, winningModule);
            return;
        }
        room.pinDropMapKey = 'WORLD';
        startPinDropGame(roomCode).catch(error => {
            console.error(`❌ [Pin Drop] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'Pin Drop', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    if (winningModule === 'DOUBLE_TAKE') {
        startDoubleTakeGame(roomCode).catch(error => {
            console.error(`❌ [Double Take] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'Double Take', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    if (winningModule === 'FLAG_ME_DOWN') {
        startFlagMeDownGame(roomCode).catch(error => {
            console.error(`❌ [Flag Me Down] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'Flag Me Down', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    // EmpossDurr's category vote was always cosmetic -- its word pool is
    // unified same as On the Spectrum's statements, with nothing behind the
    // old CAT_1/2/3 screen to actually filter. Skip straight into the round.
    if (winningModule === 'EMPOSSDURR') {
        startEmpossDurrGame(roomCode).catch(error => {
            console.error(`❌ [EmpossDurr] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'EmpossDurr', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    // Jeopardy-style grid prototype -- its own category selection (3 random
    // picks from TRIVI_YEAH_II_CATEGORIES) happens inside startTriviYeahIIGame,
    // no vote screen involved at all.
    if (winningModule === 'TRIVI_YEAH_II') {
        startTriviYeahIIGame(roomCode).catch(error => {
            console.error(`❌ [Trivi-Yeah II] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'Thinking Pants', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    // Trivi-yeah!: the room picks a topic on their phones first (Play Again
    // keeps the same topic, Randy: "more of that" is the point).
    if (winningModule === 'TRIVI_YEAH') {
        const replayTopic = room.triviaReplayTopic;
        room.triviaReplayTopic = null;
        if (replayTopic) {
            room.activeCategoryKey = replayTopic.key;
            room.activeDeckName = replayTopic.label;
            startQuestionBankGame(roomCode);
            return;
        }
        openTriviaTopicPick(roomCode).catch(error => {
            console.error(`❌ [Trivi-yeah!] Failed to open the topic pick in Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'Trivi-yeah!', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    openCategoryVote(roomCode, winningModule);
}

// The phones' category pick (Country Monkey's regions, Pin Drop's maps).
function openCategoryVote(roomCode, winningModule) {
    const room = activeRooms[roomCode];
    room.gameState = 'CATEGORY_VOTE';
    const categories = getCategoriesForMode(winningModule, room);
    // Fresh vote tally keyed to this mode's actual categories -- the previous
    // room's categoryVotes (if any) belonged to a different mode's key set.
    room.categoryVotes = {};
    categories.forEach(c => { room.categoryVotes[c.key] = 0; });

    // A Start left over from the lobby (the clock started the game before
    // everyone pressed it) mustn't count toward closing this vote.
    Object.values(room.players).forEach(p => { p.requestedStart = false; });

    console.log(`[Room Engine] Room ${roomCode} starting ${winningModule} -- opening its category vote.`);

    broadcastToRoom(roomCode, {
        type: 'TRANSITION_TO_CATEGORY_VOTE',
        winner: winningModule,
        categories
    });

    startCategoryCountdown(roomCode);
}

function calculateElectionWinner(room) {
    const votes = room.votes;
    let maxVotes = -1;
    let candidates = [];

    for (const mode in votes) {
        if (votes[mode] > maxVotes) {
            maxVotes = votes[mode];
            candidates = [mode];
        } else if (votes[mode] === maxVotes) {
            candidates.push(mode);
        }
    }
    if (candidates.length === 1) return candidates[0];

    let earliestTime = new Date('2030-01-01');
    let tieBreakingWinner = candidates[0];

    Object.values(room.players).forEach(player => {
        if (candidates.includes(player.vote)) {
            const playerJoinTime = new Date(player.joinedAt);
            if (playerJoinTime < earliestTime) {
                earliestTime = playerJoinTime;
                tieBreakingWinner = player.vote;
            }
        }
    });
    return tieBreakingWinner;
}

// ==========================================
// PHASE 2: CATEGORY MACHINERY
// ==========================================
function startCategoryCountdown(roomCode, seconds = 30) {
    const room = activeRooms[roomCode];
    if (!room) return;

    let count = seconds;
    room.categorySecondsLeft = count;

    if (room.categoryTimerInterval) clearInterval(room.categoryTimerInterval);

    room.categoryTimerInterval = setInterval(() => {
        count--;
        room.categorySecondsLeft = count;
        
        if (count > 0) {
            broadcastToRoom(roomCode, { type: 'CATEGORY_TIMER_TICK', secondsLeft: count + " s" });
        } else {
            executeCategoryPhaseExpiration(roomCode);
        }
    }, 1000);
}

async function executeCategoryPhaseExpiration(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    if (room.categoryTimerInterval) {
        clearInterval(room.categoryTimerInterval);
        room.categoryTimerInterval = null;
    }

    let winningCategoryKey = calculateCategoryWinner(room);

    // Trivi-yeah!: "Surprise me" (or nobody picking) lands on a random topic.
    if (room.winningGameMode === 'TRIVI_YEAH') {
        if (room.categoryTimeout) { clearTimeout(room.categoryTimeout); room.categoryTimeout = null; }
        const real = (room.triviaTopics || []).filter(t => t.key !== TRIVIA_SURPRISE_KEY);
        const anyVotes = Object.values(room.categoryVotes || {}).some(n => n > 0);
        if (!anyVotes || winningCategoryKey === TRIVIA_SURPRISE_KEY || !real.some(t => t.key === winningCategoryKey)) {
            winningCategoryKey = real[Math.floor(Math.random() * real.length)].key;
        }
        const topic = real.find(t => t.key === winningCategoryKey);
        room.activeCategoryKey = topic.key;
        room.activeDeckName = topic.label;
        room.triviaTopic = { key: topic.key, label: topic.label };
        room.gameState = 'TRIVIA_TOPIC_SPLASH';
        console.log(`[Trivi-yeah!] Room ${roomCode} topic: ${topic.label}`);
        broadcastToRoom(roomCode, { type: 'TRIVIA_TOPIC_CHOSEN', label: topic.label, brand: isHouseTopic(room) ? venueBrand(room) : null });
        room.revealTimeout = setTimeout(() => { room.revealTimeout = null; if (activeRooms[roomCode] === room) startQuestionBankGame(roomCode); }, TRIVIA_TOPIC_SPLASH_MS);
        return;
    }

    // Pin Drop's map vote: no votes (or a tie the vote can't break) plays
    // the world.
    if (room.winningGameMode === 'PIN_DROP') {
        const anyVotes = Object.values(room.categoryVotes || {}).some(n => n > 0);
        room.pinDropMapKey = anyVotes && pinDropMapChoices(room).includes(winningCategoryKey) ? winningCategoryKey : 'WORLD';
        console.log(`[Pin Drop] Room ${roomCode} map: ${room.pinDropMapKey}`);
        startPinDropGame(roomCode).catch(error => {
            console.error(`❌ [Pin Drop] Failed to start Room ${roomCode}:`, error.message);
            broadcastContentUnavailable(roomCode, 'Pin Drop', error);
            resetRoomToLobby(roomCode);
        });
        return;
    }

    const categories = getCategoriesForMode(room.winningGameMode, room);
    const matchedCategory = categories.find(c => c.key === winningCategoryKey);
    room.activeCategoryKey = winningCategoryKey;
    room.activeDeckName = matchedCategory ? matchedCategory.label : 'General Deck';

    console.log(`[Room Engine] Category selection finalized for Room ${roomCode}. Loaded: ${room.activeDeckName}`);

    await startQuestionBankGame(roomCode);
}

// Shared tail for every mode whose gameplay is a multiple-choice question
// bank (Trivi-Yeah, Country Monkey) -- loads the bank for
// whatever category is already set on the room (room.activeCategoryKey), then
// starts the first question. Called straight from executeLobbyPhaseExpiration
// for Trivi-Yeah (which auto-picks its category, no vote) and from
// executeCategoryPhaseExpiration for the modes that still vote on one.
// EmpossDurr never reaches here -- it has no multiple-choice question bank at
// all, it's a completely separate engine (see PHASE 3B below).
async function startQuestionBankGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    try {
        await loadQuestionBank(room);
    } catch (error) {
        console.error(`❌ [Question Bank] Failed to load questions for Room ${roomCode}:`, error.message);
        // Used to just return, which left the room frozen on the last
        // screen; now the room goes back to its lobby with a message.
        broadcastContentUnavailable(roomCode, room.activeDeckName || 'This deck', error);
        resetRoomToLobby(roomCode);
        return;
    }

    if (room.questionBank.length === 0) {
        // A deck with real map/content assets but no matching DB rows yet
        // (e.g. a region's SQL not applied to this environment) would
        // otherwise leave everyone stuck with zero feedback -- bounce back to
        // the lobby instead so the room recovers and someone can pick a
        // different deck.
        console.error(`❌ [Question Bank] No eligible questions found for Room ${roomCode} (category: ${room.activeCategoryKey}). Returning to lobby instead of hanging.`);
        broadcastContentUnavailable(roomCode, room.activeDeckName || 'This deck');
        resetRoomToLobby(roomCode);
        return;
    }

    startNextQuestion(roomCode);
}

// Pulls every row for the room's winning game mode (filtered down to the
// winning main category whenever that's a real category key -- the
// content-less modes' synthetic CAT_1/2/3 keys never match a real `category`
// column value, so they fall back to drawing from that mode's whole pool).
// Two distractor sources coexist: a question with its own wrong_answers pool
// (>=3 curated wrong answers, 3 drawn at random each play for replayability)
// never needs peers at all; older content still leans on the original
// mechanism -- grouping peers by category+subcategory+faction and pulling
// their correct answers as this question's distractors -- which only works
// if that group has enough peers to supply 3. Shuffled once per room so
// question order (and which questions get asked at all) varies game to game.
async function loadQuestionBank(room) {
    // Trivi-yeah!'s topics are Thinking Pants categories (and a venue's house
    // set, stored the same way as HOUSE_<NAME>, all four tiers).
    const houseSet = isHouseTopic(room);
    const dbGameMode = room.winningGameMode === 'TRIVI_YEAH' ? 'TRIVI_YEAH_II' : gameModeToDbValue(room.winningGameMode);
    const params = [dbGameMode];
    let filters = '';

    // TRIVI_YEAH's subcategory vocabulary (PERSON/PLACE/THING/EVENT/DATE) is
    // specific to it -- other modes define their own and aren't gated by it.
    // A question carrying its own wrong_answers pool is exempt: it doesn't
    // need a subcategory at all since it never draws distractors from peers,
    // so requiring one here would just make it invisible for no reason.
    if (dbGameMode === 'TRIVIA') {
        params.push(ELIGIBLE_SUBCATEGORIES);
        filters += ` AND (subcategory = ANY($${params.length}::text[]) OR wrong_answers IS NOT NULL)`;
    }

    if (isRealCategoryKey(room.activeCategoryKey)) {
        params.push(room.activeCategoryKey);
        filters += ` AND category = $${params.length}`;
    }

    const result = await selectQuestions(
        `SELECT id, category, subcategory, faction, question_text, correct_answer, wrong_answers, points, visual_asset
         FROM questions
         WHERE game_mode = $1${filters}`,
        params
    );

    const groups = {};
    result.rows.forEach(row => {
        const key = `${row.category}|${row.subcategory}|${row.faction}`;
        if (!groups[key]) groups[key] = [];
        groups[key].push(row);
    });

    // Eligibility is about *distinct* correct answers, not row count -- a
    // group can hold several rows for the same answer (e.g. one country
    // shown via multiple different regional map crops), and those don't
    // each count as a fresh distractor source. Needs >=4 distinct answers
    // to guarantee a real answer plus 3 unique distractors.
    const distinctAnswerCounts = {};
    Object.keys(groups).forEach(key => {
        distinctAnswerCounts[key] = new Set(groups[key].map(r => r.correct_answer)).size;
    });

    const eligibleQuestions = result.rows.filter(row => {
        if ((row.wrong_answers || []).length >= MIN_OWN_WRONG_ANSWERS) return true;
        const key = `${row.category}|${row.subcategory}|${row.faction}`;
        return distinctAnswerCounts[key] >= MIN_GROUP_SIZE_FOR_DISTRACTORS;
    });

    room.questionGroups = groups;
    let candidates = shuffleArray(eligibleQuestions);
    if (room.winningGameMode === 'COUNTRY_MONKEY') {
        room.questionBank = buildCountryMonkeyBank(candidates);
        room.currentQuestionIndex = -1;
        room.askedQuestionIds = new Set();
        return;
    }
    if (houseSet) {
        room.questionBank = buildHouseTriviaBank(room, candidates);
        room.currentQuestionIndex = -1;
        room.askedQuestionIds = new Set();
        return;
    }
    if (room.winningGameMode === 'TRIVI_YEAH') {
        room.questionBank = buildTopicTriviaBank(room, candidates);
        room.currentQuestionIndex = -1;
        room.askedQuestionIds = new Set();
        return;
    }
    const targetCount = Math.min(room.requestedQuestionCount || MAX_QUESTIONS_PER_GAME, candidates.length);
    room.questionBank = candidates.slice(0, targetCount);
    room.currentQuestionIndex = -1;
    room.askedQuestionIds = new Set();
}

// The venue's Trivi-yeah! (Randy, Oct 2026): the whole house set, easy to
// hard (its 100-400 tiers, shuffled within each), up to 20 a game -- about
// 8-10 minutes. A bigger set carries over: Play Again picks up the questions
// this room hasn't played yet, and starts over once it has played them all.
// (The Thinking Pants house column keeps its own count, so a question can
// turn up in both -- Randy: fun to watch someone miss it twice.)
const HOUSE_TRIVIA_MAX_QUESTIONS = 20;
function buildHouseTriviaBank(room, shuffledRows) {
    room.houseTriviaPlayed = room.houseTriviaPlayed || new Set();
    let unplayed = shuffledRows.filter(row => !room.houseTriviaPlayed.has(row.id));
    if (!unplayed.length) {
        room.houseTriviaPlayed.clear();
        unplayed = shuffledRows;
    }
    // Random picks first (so a big set mixes all four tiers), then easy to hard.
    return unplayed.slice(0, HOUSE_TRIVIA_MAX_QUESTIONS).sort((a, b) => (a.points || 0) - (b.points || 0));
}

// ---------- Trivi-yeah!: pick a topic (Randy, Nov 2026) ----------
// "The module that started it all": open it, pick a topic, exercise the
// brain on it. Topics are the Thinking Pants categories (the venue's house
// set first), so it grows whenever a category does. The phones vote from a
// list; the TV shows only the topics someone picked, then the winner big.
// 12 questions, three from each tier, easy to hard; no finale (Randy: a
// quick round -- Thinking Pants owns the big finish).
const TRIVIA_SURPRISE_KEY = 'SURPRISE';
const TRIVIA_TOPIC_PICK_SECONDS = 40; // was 20 (Randy, Nov 28 2026: "We need more time"); it still closes 2s after everyone has picked
const TRIVIA_ALL_PICKED_MS = 2000; // a beat once everyone has picked, to change their mind
const TRIVIA_TOPIC_SPLASH_MS = 3000; // "Up next: Science & Nature"
// x 4 tiers = 12 questions, the one round count for every quick quiz mode.
// History: 12 (Randy, Nov 2026: "Twelve, please"), then 16 on Nov 29 2026,
// then back to 12 on Dec 1 (Randy: "I was wrong about 16 being the perfect
// number... 12 is the right number" -- 16 made the quick modes feel
// "LOOONG"). Don't move it again without him.
const TRIVIA_PER_TIER = 3;

export function isHouseTopic(room) {
    const houseSet = room && room.venue && room.venue.houseSet;
    return !!(room && room.winningGameMode === 'TRIVI_YEAH' && houseSet && room.activeCategoryKey === houseSet.key);
}

// Every Thinking Pants category with enough at each tier for a game and not
// switched Off (the venue's dial wins over the global one, as on the board).
async function triviaTopicsFor(room) {
    const tierCounts = await pool.query(
        `SELECT category, points, COUNT(*) AS n FROM questions
         WHERE game_mode = 'TRIVI_YEAH_II' AND points = ANY($1::int[]) GROUP BY category, points`,
        [TRIVI_YEAH_II_TIERS]
    );
    const tiers = {};
    tierCounts.rows.forEach(r => { (tiers[r.category] = tiers[r.category] || {})[Number(r.points)] = Number(r.n); });
    const deepEnough = key => TRIVI_YEAH_II_TIERS.every(t => ((tiers[key] || {})[t] || 0) >= TRIVIA_PER_TIER);
    const dial = { ...(await readCategorySettings()), ...(await readVenueCategorySettings(room.accessCode || null)) };
    const topics = TRIVI_YEAH_II_CATEGORIES.filter(c => deepEnough(c.key) && dial[c.key] !== 'OFF').map(c => ({ key: c.key, label: c.label }));
    const house = room.venue && room.venue.houseSet;
    if (house && Object.keys(tiers[house.key] || {}).length) {
        topics.unshift({ key: house.key, label: (room.venue && room.venue.name) || house.label, house: true });
    }
    return topics;
}

async function openTriviaTopicPick(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;
    const topics = await triviaTopicsFor(room);
    if (!topics.length) throw new Error('No Thinking Pants category is deep enough for a topic game.');
    // The venue's house set heads the list, then "Surprise me", then the rest.
    // The rest A to Z (Randy, Nov 28 2026), so a topic is easy to find.
    const houseTopics = topics.filter(t => t.house), rest = topics.filter(t => !t.house).sort((a, b) => a.label.localeCompare(b.label));
    room.triviaTopics = [...houseTopics, { key: TRIVIA_SURPRISE_KEY, label: 'Surprise me' }, ...rest];
    room.gameState = 'CATEGORY_VOTE';
    room.categoryVotes = {};
    room.triviaTopics.forEach(t => { room.categoryVotes[t.key] = 0; });
    Object.values(room.players).forEach(p => { p.requestedStart = false; p.categoryVote = null; });
    console.log(`[Trivi-yeah!] Room ${roomCode} picking from ${topics.length} topics.`);
    broadcastToRoom(roomCode, { type: 'TRANSITION_TO_CATEGORY_VOTE', winner: 'TRIVI_YEAH', categories: room.triviaTopics });
    startCategoryCountdown(roomCode, TRIVIA_TOPIC_PICK_SECONDS);
}

// Everyone still here has picked: close the pick after a short beat.
function checkTriviaAllPicked(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || room.gameState !== 'CATEGORY_VOTE' || room.winningGameMode !== 'TRIVI_YEAH' || room.categoryTimeout) return;
    const active = Object.values(room.players).filter(p => !p.left);
    if (active.length && active.every(p => p.categoryVote)) {
        room.categoryTimeout = setTimeout(() => {
            room.categoryTimeout = null;
            if (activeRooms[roomCode] === room && room.gameState === 'CATEGORY_VOTE') executeCategoryPhaseExpiration(roomCode);
        }, TRIVIA_ALL_PICKED_MS);
    }
}

// Three from each tier, easy to hard, preferring questions this room
// hasn't seen (here or on a Thinking Pants board), and never two with the
// same answer or picture in one game.
function buildTopicTriviaBank(room, shuffledRows) {
    room.seenQuestionIds = room.seenQuestionIds || new Set();
    const usedAnswers = new Set(), usedImages = new Set();
    const bank = [];
    TRIVI_YEAH_II_TIERS.forEach(tier => {
        const tierRows = shuffledRows.filter(r => Number(r.points) === tier);
        const ordered = [...tierRows.filter(r => !room.seenQuestionIds.has(r.id)), ...tierRows.filter(r => room.seenQuestionIds.has(r.id))];
        let taken = 0;
        for (const r of ordered) {
            if (taken >= TRIVIA_PER_TIER) break;
            const answer = String(r.correct_answer).trim().toLowerCase();
            if (usedAnswers.has(answer) || (r.visual_asset && usedImages.has(r.visual_asset))) continue;
            usedAnswers.add(answer);
            if (r.visual_asset) usedImages.add(r.visual_asset);
            room.seenQuestionIds.add(r.id);
            bank.push(r);
            taken++;
        }
    });
    return bank;
}

// Country Monkey's question mix, by type (the row's subcategory). Randy's
// starting point (Oct 2026): 15 questions -- 10 maps, 3 flags, 2 water --
// "to be adjusted if necessary... my hunch is more countries." A type with
// too few questions for the region (no Asia & Pacific water yet) is topped
// up with maps. Future types (capitals, landmarks, skylines) are a new
// subcategory plus a number here.
// Landmarks joined as a 15-photo test (Randy, Oct 2026): one flag slot
// became a landmark slot to see how it plays.
// 20 questions once Country Monkey grew into a standalone mode with 91
// landmark photos (Randy, Oct 2026: "20 questions with a similar ratio"):
// maps stay the backbone, a second landmark slot, a third flag and water.
// The game's length is simply the sum of this mix.
// Back to maps only (Randy, Nov 29 2026: "Family wanted a certain thing,
// and I messed it up with 'upgrades'"), 12 a game, the quick quiz modes'
// round count (16 for two days; Randy, Dec 1: 12 "is the right number").
// Flags, water and landmarks still live in Thinking Pants; the Final Wager
// is a map or a body of water.
const COUNTRY_MONKEY_MIX = { COUNTRY: 12 };
const COUNTRY_MONKEY_FINAL_WAGER_TYPES = ['COUNTRY', 'WATER'];
const COUNTRY_MONKEY_TYPE_LABELS = { COUNTRY: 'Maps', FLAG: 'Flags', LANDMARK: 'Landmarks', WATER: 'Water' };
const countryMonkeyType = row => ['FLAG', 'LANDMARK', 'WATER'].includes(row.subcategory) ? row.subcategory : 'COUNTRY';

// Fills the mix from already-shuffled rows. Several maps have more than one
// framing (albania.webp, albania-2.webp) and a country has both a map and a
// flag -- a game never asks about the same answer twice, so each country,
// flag or body of water shows up at most once.
function buildCountryMonkeyBank(shuffledRows) {
    const seenAnswers = new Set();
    const picked = [];
    const takeFrom = (rows, n) => {
        for (const row of rows) {
            if (n <= 0) break;
            if (seenAnswers.has(row.correct_answer)) continue;
            seenAnswers.add(row.correct_answer);
            picked.push(row);
            n--;
        }
        return n; // how many it couldn't fill
    };
    // Flags and water first; whatever they couldn't fill goes to maps.
    let missing = 0;
    Object.entries(COUNTRY_MONKEY_MIX).forEach(([type, count]) => {
        if (type === 'COUNTRY') return;
        missing += takeFrom(shuffledRows.filter(row => countryMonkeyType(row) === type), count);
    });
    missing = takeFrom(shuffledRows.filter(row => countryMonkeyType(row) === 'COUNTRY'), COUNTRY_MONKEY_MIX.COUNTRY + missing);
    // Still short (a thin region)? Water next, then whatever's left.
    if (missing > 0) missing = takeFrom(shuffledRows.filter(row => countryMonkeyType(row) === 'WATER'), missing);
    if (missing > 0) takeFrom(shuffledRows, missing);
    return shuffleArray(picked);
}

// Question pictures go out under a disguised address (/q-img/<random>), never
// their real path -- a map file named "nigeria.webp" would otherwise hand the
// answer to anyone who long-presses the picture on their phone and opens it
// in a new tab (Randy's catch, Oct 2026). Each room gets its own random
// address per question row, so nothing carries over between rooms.
// server.js's /q-img/:token route turns the address back into the file.
const disguisedAssets = new Map(); // token -> { path, createdAt }
const DISGUISED_ASSET_TTL_MS = 12 * 60 * 60 * 1000; // far longer than any game night
let disguisedAssetSweepAt = Date.now();

function disguisedAssetUrl(room, row) {
    if (!row || !row.visual_asset) return null;
    room.assetTokens = room.assetTokens || {};
    if (room.assetTokens[row.id]) return `/q-img/${room.assetTokens[row.id]}`;

    const now = Date.now();
    if (now - disguisedAssetSweepAt > 60 * 60 * 1000) {
        disguisedAssetSweepAt = now;
        for (const [token, entry] of disguisedAssets) {
            if (now - entry.createdAt > DISGUISED_ASSET_TTL_MS) disguisedAssets.delete(token);
        }
    }
    const token = randomUUID().replace(/-/g, '');
    disguisedAssets.set(token, { path: row.visual_asset, createdAt: now });
    room.assetTokens[row.id] = token;
    return `/q-img/${token}`;
}

// The real public/ path behind a disguised address, or null if unknown.
export function resolveDisguisedAsset(token) {
    const entry = disguisedAssets.get(String(token || ''));
    return entry ? entry.path : null;
}

// Builds the shuffled 4-choice payload for one question row. A question with
// its own wrong_answers pool draws 3 at random straight from it; everything
// else falls back to the original mechanism -- distractors pulled from
// sibling rows sharing subcategory+faction (excluding itself).
function buildQuestionPayload(room, row, categoryLabel) {
    let distractors;
    if ((row.wrong_answers || []).length >= MIN_OWN_WRONG_ANSWERS) {
        distractors = shuffleArray(row.wrong_answers).slice(0, 3);
    } else {
        const groupKey = `${row.category}|${row.subcategory}|${row.faction}`;
        // Dedupe by answer text, not row id -- a sibling row can share this row's
        // own correct answer (e.g. a different map crop of the same country), and
        // without this it could get pulled in as a "wrong" choice identical to the
        // right one, or the same wrong answer could appear in two choice slots.
        const seenAnswers = new Set([row.correct_answer]);
        const distractorPool = [];
        (room.questionGroups[groupKey] || []).forEach(peer => {
            if (peer.id === row.id || seenAnswers.has(peer.correct_answer)) return;
            seenAnswers.add(peer.correct_answer);
            distractorPool.push(peer.correct_answer);
        });
        distractors = shuffleArray(distractorPool).slice(0, 3);
    }

    const shuffledChoices = shuffleArray([row.correct_answer, ...distractors]);
    const letters = ['A', 'B', 'C', 'D'];
    const correctLetter = letters[shuffledChoices.indexOf(row.correct_answer)];

    return {
        questionId: row.id,
        categoryLabel,
        questionText: row.question_text,
        points: row.points,
        visualAsset: disguisedAssetUrl(room, row),
        choiceA: shuffledChoices[0],
        choiceB: shuffledChoices[1],
        choiceC: shuffledChoices[2],
        choiceD: shuffledChoices[3],
        correctLetter
    };
}

function startNextQuestion(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    room.currentQuestionIndex++;

    if (room.currentQuestionIndex >= room.questionBank.length) {
        // Country Monkey closes every game on a Final Wager (Randy's call,
        // Oct 2026) -- same closer as Thinking Pants, with a map to name.
        if (room.winningGameMode === 'COUNTRY_MONKEY') {
            startCountryMonkeyFinalWager(roomCode).catch(error => {
                console.error(`❌ [Country Monkey] Failed to start Final Wager for Room ${roomCode}:`, error.message);
                endGame(roomCode);
            });
            return;
        }
        endGame(roomCode);
        return;
    }

    const row = room.questionBank[room.currentQuestionIndex];
    room.askedQuestionIds.add(row.id);
    if (room.houseTriviaPlayed && room.venue && room.venue.houseSet && room.winningGameMode === 'TRIVI_YEAH') room.houseTriviaPlayed.add(row.id);
    room.answers = {};
    room.answerOrder = [];
    room.gameState = 'GAME_ROUND';

    // currentQuestionData (server-only) carries correctLetter/points for scoring
    // and reveal. activeQuestionData is the public-safe copy with the answer
    // stripped out — it's what gets broadcast, handed to reconnecting/refreshed
    // TV screens via STATE_CATCH_UP, and polled by phones via /api/room-status,
    // so the answer can't leak early through any of those paths.
    const fullQuestionData = { ...buildQuestionPayload(room, row, room.activeDeckName), fact: factOf(row) };
    const { correctLetter, ...publicQuestionData } = fullQuestionData;
    room.currentQuestionData = fullQuestionData;
    room.activeQuestionData = {
        ...publicQuestionData,
        questionNumber: room.currentQuestionIndex + 1,
        totalQuestions: room.questionBank.length,
        // The venue's Trivi-yeah! wears its logo and name on the TV.
        brand: isHouseTopic(room) ? venueBrand(room) : null,
        // This mode starts the clock the moment a question appears, so the
        // NEXT question's picture is fetched in the background now -- nobody
        // should lose seconds to a slow download.
        preloadAsset: disguisedAssetUrl(room, room.questionBank[room.currentQuestionIndex + 1])
    };

    broadcastToRoom(roomCode, {
        type: 'TRANSITION_TO_QUESTION',
        ...room.activeQuestionData
    });

    startGameRoundCountdown(roomCode);
}

// Ranks by score, then correct-answer count, then lifetime times-fastest
// (rewards speed as its own skill, not just a coin-flip), then join time as
// the final fallback -- join time is always unique, so this never leaves two
// players tied for the same medal. Exported so server.js's /api/room-status
// can compute a player's own final placement for the phone's game-over
// screen using the exact same ordering.
export function compareByRank(a, b) {
    return b.score - a.score
        || (b.bullseyeCount || 0) - (a.bullseyeCount || 0)
        || (b.correctAnswers || 0) - (a.correctAnswers || 0)
        || (b.timesFastest || 0) - (a.timesFastest || 0)
        || new Date(a.joinedAt) - new Date(b.joinedAt);
}

function endGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }

    room.gameState = 'GAME_OVER';
    // Players who left mid-game keep their score internally (in case they
    // rejoin before this fires) but don't appear in the final standings.
    const finalStandings = Object.values(room.players).filter(p => !p.left).sort(compareByRank);
    addToTeamTally(room, roomCode);
    addToNightTally(room, roomCode, finalStandings);
    recordModeStat(room.winningGameMode, {
        hits: 1,
        total: room.statsGameStartedAt ? Math.round((Date.now() - room.statsGameStartedAt) / 6000) / 10 : 0
    });
    room.statsGameStartedAt = null;

    const roundsPlayedDescription = room.winningGameMode === 'EMPOSSDURR'
        ? `${room.empossdurr ? room.empossdurr.currentRound : 0} rounds`
        : room.winningGameMode === 'TRIVI_YEAH_II'
            ? `${room.triviYeahII ? room.triviYeahII.round : 0}/${room.triviYeahII ? room.triviYeahII.totalRounds : 0} rounds`
        : room.winningGameMode === 'ON_THE_SPECTRUM'
            ? `${room.onTheSpectrum ? room.onTheSpectrum.roundIndex + 1 : 0} rounds`
        : room.winningGameMode === 'PROFILER'
            ? `${room.profiler ? Math.min(room.profiler.round, room.profiler.totalRounds) : 0} rounds`
        : room.winningGameMode === 'FLAG_ME_DOWN'
            ? `${room.flagMeDown ? Math.min(room.flagMeDown.roundIndex + 1, room.flagMeDown.totalRounds) : 0} flags`
        : room.winningGameMode === 'LETTER_RIP'
            ? `${room.letterRip ? Math.min(room.letterRip.index + 1, room.letterRip.total) : 0} puzzles`
        : room.winningGameMode === 'PIN_DROP'
            ? `${room.pinDrop ? Math.min(room.pinDrop.index + 1, room.pinDrop.total) : 0} rounds`
        : room.winningGameMode === 'DOUBLE_TAKE'
            ? `${room.doubleTake ? Math.min(room.doubleTake.index + 1, room.doubleTake.total) : 0} photos`
            : `${room.questionBank.length} questions`;
    console.log(`🏁 [Game Engine] Room ${roomCode} finished ${roundsPlayedDescription}. Broadcasting final leaderboard.`);

    broadcastToRoom(roomCode, {
        type: 'GAME_OVER',
        players: finalStandings,
        // "Thanks for playing at <venue>!" after the venue's own topic.
        brand: isHouseTopic(room) ? venueBrand(room) : null,
        // A lineup game: the TV says what's next instead of Play again / Main menu.
        lineup: room.lineupPlaying ? lineupInfo(room) : null
    });
    // A lineup game's Game Over moves on by itself (no Play Again: the
    // night has a plan), or as soon as everyone taps Next game.
    if (room.lineupPlaying) {
        if (room.lineupGameOverTimer) clearTimeout(room.lineupGameOverTimer);
        room.lineupGameOverTimer = setTimeout(() => {
            room.lineupGameOverTimer = null;
            finishLineupGame(roomCode);
        }, LINEUP_GAME_OVER_SECONDS * 1000);
    }
}

// ==========================================
// PHASE 3C: TRIVI-YEAH II ENGINE (Jeopardy-style grid, prototype)
// ==========================================
// Board shape: 3 categories x 4 point tiers = 12 tiles, drawn from the
// TRIVI_YEAH_II question pool seeded separately (content/*.csv -> content/sql/).
// No category vote, no sub-category filtering -- categories are picked at
// random when the board is built, same "skip straight into it" philosophy
// as every other mode's lobby-close bypass. Phase 1 scope deliberately
// excludes Daily Double/side-betting and the Bonus/speed currency -- picker
// privilege is the one piece of that design pulled forward, since "fastest
// correct answerer picks next" is core to how the board actually plays.
const TRIVI_YEAH_II_CATEGORIES = [
    { key: 'SCIENCE_NATURE', label: 'Science & Nature' },
    { key: 'MOVIES_TV', label: 'Movies & TV' },
    { key: 'MUSIC', label: 'Music' },
    { key: 'SPORTS', label: 'Sports' },
    { key: 'WORLD_HISTORY', label: 'World History' },
    { key: 'GEOGRAPHY', label: 'Geography' },
    { key: 'TECHNOLOGY', label: 'Technology' },
    { key: 'FOOD_AND_DRINK', label: 'Food & Drink' },
    { key: 'MYTHOLOGY', label: 'Mythology' },
    { key: 'LITERATURE', label: 'Literature' },
    { key: 'ASTRONOMY_SPACE', label: 'Astronomy & Space' },
    { key: 'ART_AND_ARCHITECTURE', label: 'Art & Architecture' },
    { key: 'FAMOUS_FIRSTS', label: 'Famous Firsts' },
    { key: 'FAMOUS_KNIGHTS', label: 'Famous (K)nights' },
    { key: 'JUST_IN_TIME', label: 'Just in Time' },
    { key: 'FICTIONAL_LOCATIONS', label: 'Fictional Locations' },
    { key: 'LYRICS', label: 'Lyrics' },
    // Grown-up word trivia, folded from Trivi-yeah!'s Primary School word
    // questions (Randy: pub-safe, not a laughing stock). content/word_nerd.csv.
    { key: 'WORD_NERD', label: 'Word Nerd' },
    // Randy's idea (Oct 2026): Heismans, coaches, mascots, rivalry trophies,
    // athlete arcs. One category for now; a sub-theme can split off once it's
    // deep enough. content/college_athletics.csv.
    { key: 'COLLEGE_ATHLETICS', label: 'College Athletics' },
    // School subjects are the family's favorites (Randy, Oct 2026), with
    // pun names. content/us_history.csv and content/world_wars.csv.
    { key: 'US_HISTORY', label: 'Red, White & Who?' },
    { key: 'WORLD_WARS', label: 'War & Pieces' },
    // Picture category: Randy's maps (public/maps/), shared with the Country
    // Monkey mode. 80 maps, 20 per tier (trivi_yeah_ii_country_monkey.sql).
    { key: 'COUNTRY_MONKEY', label: 'Country Monkey' },
    // Randy's flags (public/flags/, trivi_yeah_ii_flag_me_down.sql, 80) and
    // water maps (public/water/, trivi_yeah_ii_wet_pants.sql, 71).
    { key: 'FLAG_ME_DOWN', label: 'Flag Me Down' },
    { key: 'WET_PANTS', label: 'Wet Pants' },
    // Randy's landmark photos (public/structures/), shared with Country
    // Monkey. Buildings and natural wonders, so a postcard name rather than
    // "Built Different". content/landmarks.csv, from content/landmarks_source.py.
    { key: 'LANDMARKS', label: 'Wish You Were Here' },
    // Randy's youngest's idea (Oct 2026). Logo pictures (public/iconic-logos/,
    // names stripped off; logos that spell out the brand are left out) plus
    // text-only logo trivia. content/logos.csv. The title's a working one --
    // she gets the final say.
    { key: 'LOGOS', label: 'Logo My Eggo' },
    // Picture-only art category (Randy, Oct 2026): 70 public-domain paintings
    // from open-access museums (public/art/), each with up to four questions
    // -- artist, title, what's in it, movement. The board never shows the
    // same painting twice. content/art_gallery.csv. Starts on Boost (/admin).
    { key: 'ART_GALLERY', label: 'Brush With Greatness' },
    // A spelling test in the middle of trivia night (Randy, Nov 2026): all
    // spelling, no vocab (that stays in Word Nerd). content/spellbound.csv.
    { key: 'SPELLBOUND', label: 'Spellbound' },
    // States, capitals, city and state nicknames, flags and name origins
    // (Randy, Nov 2026). His state pictures -- map, outline alone, capital
    // star -- join as picture rows. content/great_state.csv.
    { key: 'GREAT_STATE', label: 'The Great State of...' },
    // Biology (Randy, Nov 2026: "the family will love this"): cells, the
    // body, genetics, animals, plants, microbes. content/cell_mates.csv.
    { key: 'CELL_MATES', label: 'Cell Mates' },
    // The pop-culture pair Randy asked for (Nov 2026), working titles with
    // pun names like the rest. Video games: the games themselves --
    // characters, worlds, designers -- since Technology and Logo My Eggo
    // already ask about consoles, Pong, Pac-Man and Tetris.
    // content/video_games.csv. Pop culture: toys, fads, viral moments,
    // slogans, celebrities and royals, leaving film, TV and music to their
    // own categories. content/pop_quiz.csv (POP_QUIZ, not POP_CULTURE: that
    // key belongs to the old, retired Trivi-yeah! deck).
    { key: 'VIDEO_GAMES', label: 'Extra Lives' },
    { key: 'POP_QUIZ', label: 'Pop Quiz' },
    // Regional categories are Off everywhere until an access code switches
    // them on (its Categories button on /admin), so a local category never
    // lands on a board in another state -- the "no insider knowledge" rule.
    // Penn State for Pennsylvania crowds (Randy, Nov 2026: "where everyone
    // bleeds blue and white"). content/we_are.csv.
    { key: 'WE_ARE', label: 'We Are...', regional: true }
];
// No global dial row = Normal, except a regional category: Off.
const defaultCategorySetting = key => (TRIVI_YEAH_II_CATEGORIES.find(c => c.key === key) || {}).regional ? 'OFF' : 'NORMAL';
const withRegionalDefaults = settings => {
    TRIVI_YEAH_II_CATEGORIES.forEach(c => { if (c.regional && !settings[c.key]) settings[c.key] = 'OFF'; });
    return settings;
};
const TRIVI_YEAH_II_CATEGORIES_PER_BOARD = 3;

// ---- Category dial (Randy, Oct 2026) ----
// Each category is Off, Normal or Boost, set on /admin and stored in
// thinking_pants_category_settings (thinking_pants_category_settings.sql).
// Boost doubles a category's draw weight on top of the depth rule below:
// for a new category, to get the family's verdict fast (Art), or one that
// rarely turns up (Logo My Eggo -- Randy's youngest had found one logo in
// several games). Off keeps the questions but never draws the category.
// Three settings, not a slider, so nobody ends up fiddling with decimals.
// Until the SQL is run, every category is Normal.
const CATEGORY_SETTINGS = ['OFF', 'NORMAL', 'BOOST'];
const CATEGORY_BOOST = 2;
async function readCategorySettings() {
    try {
        const result = await pool.query('SELECT category, setting FROM thinking_pants_category_settings');
        return withRegionalDefaults(Object.fromEntries(result.rows.map(r => [r.category, r.setting])));
    } catch (e) {
        if (e.code === '42P01') return withRegionalDefaults({}); // table not created yet
        throw e;
    }
}

// ---- Per-venue dial (Randy, Nov 2026) ----
// An access code can override the global dial for its own rooms
// (access_code_category_settings.sql). No row = "Default": follow the
// global setting. Read live at each board, like the global dial, so a
// change on /admin takes effect from the next board.
async function readVenueCategorySettings(code) {
    if (!code) return {};
    try {
        const result = await pool.query('SELECT category, setting FROM access_code_category_settings WHERE code = $1', [code]);
        return Object.fromEntries(result.rows.map(r => [r.category, r.setting]));
    } catch (e) {
        if (e.code === '42P01') return {}; // table not created yet
        throw e;
    }
}

// A game uses 9 general categories (3 boards of 3, no repeats); fewer than
// that "on" for a venue means repeats within a game, and under 3 a board
// can't be filled at all (then the venue's Offs are ignored).
const CATEGORIES_PER_GAME = 9;

// /admin, per access code: each category's global and venue settings.
export async function venueCategoryOverview(code) {
    const overview = await thinkingPantsCategoryOverview();
    let installed = true, venue = {};
    try {
        venue = Object.fromEntries((await pool.query('SELECT category, setting FROM access_code_category_settings WHERE code = $1', [code])).rows.map(r => [r.category, r.setting]));
    } catch (e) {
        if (e.code !== '42P01') throw e;
        installed = false;
    }
    const categories = overview.categories.map(c => ({ ...c, global: c.setting, venue: venue[c.key] || 'DEFAULT', effective: venue[c.key] || c.setting }));
    const playable = categories.filter(c => c.depth > 0 && c.effective !== 'OFF').length;
    return { installed, categories, playable, perGame: CATEGORIES_PER_GAME };
}

// setting: OFF / NORMAL / BOOST, or DEFAULT to follow the global dial again.
export async function setVenueCategorySetting(code, key, setting) {
    if (!TRIVI_YEAH_II_CATEGORIES.some(c => c.key === key)) return false;
    if (setting === 'DEFAULT') {
        await pool.query('DELETE FROM access_code_category_settings WHERE code = $1 AND category = $2', [code, key]);
        return true;
    }
    if (!CATEGORY_SETTINGS.includes(setting)) return false;
    const result = await pool.query(
        `INSERT INTO access_code_category_settings (code, category, setting, updated_at)
         SELECT code, $2, $3, now() FROM access_codes WHERE code = $1
         ON CONFLICT (code, category) DO UPDATE SET setting = EXCLUDED.setting, updated_at = now()`,
        [code, key, setting]
    );
    return result.rowCount > 0;
}

// /admin: every category with its depth and dial setting.
export async function thinkingPantsCategoryOverview() {
    const counts = await pool.query(
        `SELECT category, points, COUNT(*) AS n FROM questions
         WHERE game_mode = 'TRIVI_YEAH_II' AND points = ANY($1::int[]) GROUP BY category, points`,
        [TRIVI_YEAH_II_TIERS]
    );
    const byCategory = {};
    counts.rows.forEach(r => { (byCategory[r.category] = byCategory[r.category] || {})[Number(r.points)] = Number(r.n); });
    let installed = true, settings = {};
    try {
        settings = Object.fromEntries((await pool.query('SELECT category, setting FROM thinking_pants_category_settings')).rows.map(r => [r.category, r.setting]));
    } catch (e) {
        if (e.code !== '42P01') throw e;
        installed = false;
    }
    return {
        installed,
        categories: TRIVI_YEAH_II_CATEGORIES.map(c => {
            const tiers = byCategory[c.key] || {};
            return {
                key: c.key,
                label: c.label,
                total: TRIVI_YEAH_II_TIERS.reduce((sum, t) => sum + (tiers[t] || 0), 0),
                depth: Math.min(...TRIVI_YEAH_II_TIERS.map(t => tiers[t] || 0)),
                setting: settings[c.key] || defaultCategorySetting(c.key)
            };
        })
    };
}

export async function setThinkingPantsCategorySetting(key, setting) {
    if (!TRIVI_YEAH_II_CATEGORIES.some(c => c.key === key) || !CATEGORY_SETTINGS.includes(setting)) return false;
    await pool.query(
        `INSERT INTO thinking_pants_category_settings (category, setting, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (category) DO UPDATE SET setting = EXCLUDED.setting, updated_at = now()`,
        [key, setting]
    );
    return true;
}
const TRIVI_YEAH_II_TIERS = [100, 200, 300, 400];
// Both pauses grow with the tile's value -- per family playtest, harder
// (higher-point) questions deserve more time to take in. 100 -> 400 points:
// category 2.0 -> 3.5s, question reading 4 -> 7s. The 100-point values are
// the old flat ones (the reading pause was already doubled once per family
// feedback, so options don't bias the room before everyone's read it).
const TRIVI_YEAH_II_CATEGORY_REVEAL_MS = { 100: 2000, 200: 2500, 300: 3000, 400: 3500 };
const TRIVI_YEAH_II_QUESTION_REVEAL_MS = { 100: 4000, 200: 5000, 300: 6000, 400: 7000 };
function triviYeahIIPauseFor(pauses, points) {
    return pauses[points] || pauses[400];
}
// The answer clock grows with the tile too (Randy, Oct 2026: his wife likes
// to deliberate, and was 10s flat). It ends the moment everyone has
// answered, so a room of fast readers doesn't feel the extra time, and
// points don't depend on speed -- only the "fastest right" badge does.
const TRIVI_YEAH_II_ANSWER_SECONDS = { 100: 12, 200: 14, 300: 16, 400: 18 };
// Picking a tile used to have no clock, so a picker who wandered off froze
// the board. Randy's call after a family playtest: 30s, then a random tile.
const TRIVI_YEAH_II_PICK_SECONDS = 30;

// Traps (Randy's design, Oct 2026): sweeping a column ALONE in round 2 or 3
// earns the sweeper a secret trap to hide on one of the board's remaining
// tiles (see finalizeTriviYeahIITileClear for what counts as a sweep).
// Deliberately rare and deliberately secret -- nobody else learns whether a
// trap was set, or where, until someone picks that tile. No carry-over: if
// the sweep cleared the board, or it's round 1, there's simply no trap. A
// trap placed on a Doubler tile fizzles silently (the Doubler wins).
const TRIVI_YEAH_II_TRAP_SET_SECONDS = 30; // then no trap -- an idle setter can't freeze the board
const TRIVI_YEAH_II_TRAP_REVEAL_MS = 3500; // "TRAP! Set by Jake" beat before the question
const TRIVI_YEAH_II_TRAPS = {
    PANTS_ON_FIRE: { label: 'Pants on Fire', emoji: '🔥', rule: 'Everyone must answer. No passing. Wrong answers lose double.' },
    HOT_SEAT: { label: 'Hot Seat', emoji: '🪑', rule: 'The picker answers alone. No passing. Right or wrong, it counts double.' },
    WEDGIE: { label: 'Wedgie', emoji: '🩲', rule: "Normal question. But if the picker misses it, the trap setter collects the points." }
};
// Column sweep: every tile in a category right -- speed doesn't matter.
// Paid to EVERY sweeper; only a lone sweeper also earns a trap. Was 200 for
// a solo fastest-correct sweep; Randy raised it to 400 when sweeps became
// "all correct" (Oct 2026) -- watch it in play, 300 is the fallback if a
// single miss on an easy column starts to feel too punishing.
const TRIVI_YEAH_II_COLUMN_SWEEP_BONUS = 400;
const TRIVI_YEAH_II_SWEEP_MIN_RIGHT = 3; // a Hot Seat you were locked out of doesn't count, but you still need the other 3
const TRIVI_YEAH_II_TOTAL_ROUNDS = 3;
const TRIVI_YEAH_II_ROUND_TRANSITION_MS = 3000; // "Round N complete!" announcement, before the next board appears
const TRIVI_YEAH_II_DOUBLERS_PER_ROUND = [0, 1, 2]; // indexed by round - 1
const TRIVI_YEAH_II_DOUBLER_REVEAL_MS = 2500; // "DOUBLER!" beat, after the normal category reveal
const TRIVI_YEAH_II_WAGER_TIMEOUT_MS = 20000; // backstop if the picker never sets a wager
const TRIVI_YEAH_II_SIDE_BET_SECONDS = 20; // was 10 -- too tight in practice: a late bet (polling lag + reaction time) landed after the phase had already moved on and got silently dropped, which read as "it timed out" / "didn't record" / defaulted to a sat-out result

// Final Wager -- a Final-Jeopardy-style closer after round 3's board clears.
// Every active player privately wagers against their OWN score, then
// everyone gets the same single (harder) free-text question, then wagers
// and answers reveal one player at a time, lowest score first, building to
// the leader last -- the one dramatic beat the Doubler's informed betting
// deliberately doesn't have.
const TRIVI_YEAH_II_FINAL_CATEGORY_REVEAL_MS = 3000; // "FINAL WAGER" + topic, before wagering opens
const TRIVI_YEAH_II_FINAL_WAGER_TIMEOUT_MS = 30000; // backstop if a player never wagers -- defaults to 0
// Fixed, never fast-forwarded, even if everyone's answered early. 40s
// since Randy's Oct 2026 playtest ("needs 10 more seconds" -- typing an
// answer, maybe after a clue, was tight in 30). thirty-second-timer.mp3 is
// still 30s, so the TV starts it at 30 left and it still ends on zero; the
// first 10 seconds are quiet reading/typing time.
const TRIVI_YEAH_II_FINAL_ANSWER_SECONDS = 40;
const TRIVI_YEAH_II_FINAL_MUSIC_AT_SECONDS = 30;
const TRIVI_YEAH_II_FINAL_REVEAL_STEP_MS = 4500; // pause between each player's one-by-one reveal
const TRIVI_YEAH_II_FINAL_GAME_OVER_DELAY_MS = 2500; // beat after the last reveal before GAME_OVER takes over

// Used both for the very first tile of the game (no "previous question" yet
// to crown a picker) and as the fallback when nobody answers a question
// correctly (nobody earns the pick honestly, so it falls to chance instead).
function pickRandomActivePlayer(room) {
    const activePlayers = Object.values(room.players).filter(p => !p.left);
    if (activePlayers.length === 0) return null;
    return activePlayers[Math.floor(Math.random() * activePlayers.length)].name;
}

// The client-safe view of the board -- category/points/cleared only. The
// underlying question row (and its correct answer) stays server-side until
// a tile is actually picked and staged through the reveal sequence below.
function publicTriviYeahIIGrid(room) {
    return room.triviYeahII.grid.map((cell, index) => ({
        index,
        categoryLabel: cell.categoryLabel,
        points: cell.points,
        cleared: cell.cleared
    }));
}

// Builds one round's 12-tile board (3 random categories x 4 tiers, one
// random question per combo) and returns it, throwing if the content pool
// can't fill every tile. Pure -- no room mutation -- so it's safe to call
// again for round 2/3 without tearing down state first. doublersCount tiles
// are marked isDoubler at random -- hidden from the public grid view
// (publicTriviYeahIIGrid never includes it), revealed only once picked.
// house (optional): { key, label, usedIds } -- a venue's own questions as
// the LEFT column (always the same spot, so regulars learn where it lives).
// House sets aren't in TRIVI_YEAH_II_CATEGORIES, so they never turn up on an
// ordinary board. usedIds keeps a game's house rounds from repeating a
// question; an incomplete house set just means a normal board.
async function buildTriviYeahIIBoard(doublersCount, house = null, usedCategoryKeys = new Set(), accessCode = null, seenIds = null) {
    // Only categories with a question at every tier in the database are
    // eligible -- so a category can ship in code before its .sql file has been
    // run in Neon (or be missing a tier) without ever breaking a game.
    const tierCounts = await pool.query(
        `SELECT category, points, COUNT(*) AS n
         FROM questions
         WHERE game_mode = 'TRIVI_YEAH_II' AND points = ANY($1::int[])
         GROUP BY category, points`,
        [TRIVI_YEAH_II_TIERS]
    );
    // A category's depth = questions at its THINNEST tier (40 easy ones don't
    // help if there are only 5 at 400 -- those 400s are what repeat).
    const tiersByCategory = {};
    tierCounts.rows.forEach(r => {
        tiersByCategory[r.category] = tiersByCategory[r.category] || {};
        tiersByCategory[r.category][Number(r.points)] = Number(r.n);
    });
    const depthOf = key => Math.min(...TRIVI_YEAH_II_TIERS.map(t => (tiersByCategory[key] || {})[t] || 0));
    const completeKeys = new Set(Object.keys(tiersByCategory).filter(key => depthOf(key) > 0));
    const globalDial = await readCategorySettings();
    // The venue's own settings win over the global dial (per-venue dial).
    let dial = { ...globalDial, ...(await readVenueCategorySettings(accessCode)) };
    const useHouse = !!(house && completeKeys.has(house.key));
    let eligibleCategories = TRIVI_YEAH_II_CATEGORIES.filter(c => completeKeys.has(c.key) && dial[c.key] !== 'OFF');
    // A venue that switched off nearly everything can't break a game:
    // if its settings can't fill a board, use the global dial instead
    // (/admin warns long before this).
    if (eligibleCategories.length < TRIVI_YEAH_II_CATEGORIES_PER_BOARD - (useHouse ? 1 : 0)) {
        console.warn(`[Thinking Pants] Access code ${accessCode}'s category settings leave too few categories -- using the global dial for this board.`);
        dial = globalDial;
        eligibleCategories = TRIVI_YEAH_II_CATEGORIES.filter(c => completeKeys.has(c.key) && dial[c.key] !== 'OFF');
    }
    const weightOf = c => Math.sqrt(depthOf(c.key)) * (dial[c.key] === 'BOOST' ? CATEGORY_BOOST : 1);
    if (house && !useHouse) console.warn(`[Thinking Pants] House set ${house.key} isn't complete in the database (every tier needed) -- normal board instead.`);
    // Deeper categories come up more often (Randy, Oct 2026: thin ones should
    // be rarer so their questions don't repeat). Weight = square root of the
    // depth, so a category 4x as deep shows up about 2x as often -- a nudge,
    // not a takeover (proportional would put the 80-question geography
    // categories on most boards). A category already used earlier in this
    // game sits out, unless there aren't enough others to fill the board.
    const needed = TRIVI_YEAH_II_CATEGORIES_PER_BOARD - (useHouse ? 1 : 0);
    const fresh = eligibleCategories.filter(c => !usedCategoryKeys.has(c.key));
    let picked = weightedSampleWithoutReplacement(fresh, weightOf, needed);
    if (picked.length < needed) {
        const repeats = eligibleCategories.filter(c => !picked.includes(c));
        picked = picked.concat(weightedSampleWithoutReplacement(repeats, weightOf, needed - picked.length));
    }
    const chosenCategories = useHouse ? [{ key: house.key, label: house.label }, ...picked] : picked;
    if (chosenCategories.length < TRIVI_YEAH_II_CATEGORIES_PER_BOARD) {
        throw new Error(`Only ${chosenCategories.length} complete Trivi-Yeah II categories in the database`);
    }

    const result = await selectQuestions(
        `SELECT id, category, question_text, correct_answer, wrong_answers, points, visual_asset
         FROM questions
         WHERE game_mode = 'TRIVI_YEAH_II' AND category = ANY($1::text[])`,
        [chosenCategories.map(c => c.key)]
    );

    const grid = [];
    // No two tiles on one board share an answer or a picture: the Logos
    // category has two Apple and two Adidas logos, and an Art picture can
    // carry both an artist and a title question -- seeing one would hand
    // over the other. Falls back to any row if a tier has nothing else.
    const boardAnswers = new Set(), boardImages = new Set();
    const clashes = r => boardAnswers.has(String(r.correct_answer).trim().toLowerCase()) || (r.visual_asset && boardImages.has(r.visual_asset));
    chosenCategories.forEach(cat => {
        TRIVI_YEAH_II_TIERS.forEach(tier => {
            let tierRows = result.rows.filter(r => r.category === cat.key && r.points === tier);
            if (useHouse && cat.key === house.key) {
                const fresh = tierRows.filter(r => !house.usedIds.has(r.id));
                if (fresh.length) tierRows = fresh;
            } else if (seenIds) {
                // Not a question this room just had in Trivi-yeah! (or an
                // earlier board), unless the tier has nothing else.
                const fresh = tierRows.filter(r => !seenIds.has(r.id));
                if (fresh.length) tierRows = fresh;
            }
            const shuffled = shuffleArray(tierRows);
            const row = shuffled.find(r => !clashes(r)) || shuffled[0];
            if (row) {
                boardAnswers.add(String(row.correct_answer).trim().toLowerCase());
                if (row.visual_asset) boardImages.add(row.visual_asset);
            }
            if (useHouse && cat.key === house.key && row) house.usedIds.add(row.id);
            if (seenIds && row) seenIds.add(row.id);
            grid.push({
                categoryKey: cat.key,
                categoryLabel: cat.label,
                points: tier,
                row,
                cleared: false
            });
        });
    });

    // A category+tier with zero matching rows (an incomplete content pool)
    // would otherwise sit silently in the grid as `row: undefined` -- the
    // board would display just fine (categoryLabel/points don't need the
    // row) and only crash much later, uncaught inside a bare setTimeout,
    // the moment some player actually picks that one specific tile. Catching
    // it here instead -- before the caller touches gameState or broadcasts
    // anything -- means the room can bounce to the lobby with an honest
    // reason up front, instead of silently hanging mid-game once someone
    // finally hits it.
    if (grid.some(cell => !cell.row)) {
        throw new Error(`Incomplete Trivi-Yeah II content pool for categories: ${chosenCategories.map(c => c.label).join(', ')}`);
    }

    if (doublersCount > 0) {
        const doublerIndices = shuffleArray(grid.map((_, i) => i)).slice(0, doublersCount);
        doublerIndices.forEach(i => { grid[i].isDoubler = true; });
    }

    return { grid, chosenCategories };
}

async function startTriviYeahIIGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    room.gameState = 'TRIVI_YEAH_II_ROUND';
    room.triviYeahII = {
        round: 1,
        totalRounds: TRIVI_YEAH_II_TOTAL_ROUNDS,
        grid: [],
        currentPicker: pickRandomActivePlayer(room),
        phase: 'PICK_TILE',
        activeCellIndex: null,
        activeQuestionData: null, // server-only, carries correctLetter once a tile is staged
        answers: {},
        answerOrder: [],
        clearedCount: 0,
        doubler: null // { wagerAmount, sideBets } while a Doubler tile is in progress
    };

    await startTriviYeahIIRound(roomCode);
}

// Builds and broadcasts the board for whatever round room.triviYeahII.round
// is currently set to -- used both for the game's opening board (round 1,
// called from startTriviYeahIIGame) and for every subsequent round's fresh
// board once the previous one fully clears (see evaluateTriviYeahIIAnswers).
// currentPicker is deliberately left untouched -- whoever earned the next
// pick at the end of the previous round carries that privilege straight
// into the new board, same continuity Daily Double-style shows use.
async function startTriviYeahIIRound(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;

    const doublersCount = TRIVI_YEAH_II_DOUBLERS_PER_ROUND[ty2.round - 1] || 0;
    // House column (set per access code on /admin): rounds 1 & 3 by default
    // -- the venue opens and closes the night, round 2 is all general -- or
    // every round for one-off events (weddings, showers, PTA nights).
    const houseSetting = room.venue && room.venue.house;
    const houseThisRound = houseSetting && (houseSetting.rounds === 'ALL' || (houseSetting.rounds === 'ROUNDS_1_3' && (ty2.round === 1 || ty2.round === 3)));
    if (houseSetting && !ty2.usedHouseIds) ty2.usedHouseIds = new Set();
    ty2.usedCategoryKeys = ty2.usedCategoryKeys || new Set(); // no general category twice in one game
    const { grid, chosenCategories } = await buildTriviYeahIIBoard(doublersCount,
        houseThisRound ? { key: houseSetting.key, label: houseSetting.label, usedIds: ty2.usedHouseIds } : null,
        ty2.usedCategoryKeys, room.accessCode || null, (room.seenQuestionIds = room.seenQuestionIds || new Set()));
    chosenCategories.forEach(c => ty2.usedCategoryKeys.add(c.key));

    ty2.grid = grid;
    ty2.phase = 'PICK_TILE';
    ty2.activeCellIndex = null;
    ty2.activeQuestionData = null;
    ty2.answers = {};
    ty2.answerOrder = [];
    ty2.clearedCount = 0;
    ty2.doubler = null;
    ty2.trap = null; // traps never carry over -- each board starts clean
    ty2.pendingTrapSetter = null;
    if (!ty2.currentPicker) ty2.currentPicker = pickRandomActivePlayer(room);

    console.log(`[Trivi-Yeah II] Room ${roomCode} round ${ty2.round}/${ty2.totalRounds} board set: ${chosenCategories.map(c => c.label).join(', ')}. First pick: ${ty2.currentPicker}`);

    broadcastToRoom(roomCode, {
        type: 'TRANSITION_TO_TRIVI_YEAH_II',
        grid: publicTriviYeahIIGrid(room),
        currentPicker: ty2.currentPicker,
        round: ty2.round,
        totalRounds: ty2.totalRounds
    });
    startTriviYeahIIPickTimer(roomCode);
}

// Staged reveal, start to finish: category+points alone, then (after a
// beat) the question text, then (after another beat) the answer choices and
// the answer clock -- matching the "category before question before
// buttons" pacing agreed on, so nobody's reading answers before they've
// even seen what's being asked.
function startTriviYeahIIPickTimer(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    let count = TRIVI_YEAH_II_PICK_SECONDS;
    room.gameSecondsLeft = count;
    if (room.timerInterval) clearInterval(room.timerInterval);
    broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: count + " s" });
    room.timerInterval = setInterval(() => {
        count--;
        room.gameSecondsLeft = count;
        if (ty2 !== room.triviYeahII || ty2.phase !== 'PICK_TILE') {
            clearInterval(room.timerInterval);
            room.timerInterval = null;
            return;
        }
        if (count > 0) {
            broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: count + " s" });
            return;
        }
        clearInterval(room.timerInterval);
        room.timerInterval = null;
        const open = ty2.grid.map((cell, index) => ({ cell, index })).filter(({ cell }) => !cell.cleared);
        if (open.length === 0) return;
        const { index } = open[Math.floor(Math.random() * open.length)];
        console.log(`[Trivi-Yeah II] Room ${roomCode}: ${ty2.currentPicker} ran out of time -- random tile ${index}.`);
        broadcastToRoom(roomCode, { type: 'TRIVI_YEAH_II_AUTO_PICK', picker: ty2.currentPicker, index });
        startTriviYeahIITileReveal(roomCode, index);
    }, 1000);
}

function startTriviYeahIITileReveal(roomCode, cellIndex) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    const cell = ty2.grid[cellIndex];

    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; } // the pick clock
    ty2.activeCellIndex = cellIndex;
    ty2.trap = null;
    ty2.lastTrapOutcome = null;
    ty2.phase = 'CATEGORY_REVEAL';
    ty2.preloadAsset = cell.isDoubler ? null : disguisedAssetUrl(room, cell.row);
    ty2.answers = {};
    ty2.answerOrder = [];
    ty2.doubler = null;

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_CATEGORY_REVEAL',
        index: cellIndex,
        categoryLabel: cell.categoryLabel,
        points: cell.points,
        // Fetched in the background during the category beat so the picture
        // is ready when the question appears. Never for a Doubler: the picker
        // wagers before seeing the question.
        preloadAsset: ty2.preloadAsset
    });

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        // A setter who picks their own trap springs nothing: it fizzles
        // silently, like one hidden on a Doubler (Randy, Nov 2026 -- the
        // bot test caught it: Wedgie read "if Ace misses it, Ace collects
        // the points"). Mostly the 30s auto-pick landing on it.
        if (cell.trap && cell.trap.setter === ty2.currentPicker) {
            console.log(`[Trivi-Yeah II] Room ${roomCode}: ${ty2.currentPicker} picked their own ${cell.trap.type} -- it fizzles.`);
            cell.trap = null;
        }
        if (cell.isDoubler) {
            revealTriviYeahIIDoubler(roomCode);
        } else if (cell.trap) {
            revealTriviYeahIITrap(roomCode);
        } else {
            revealTriviYeahIIQuestion(roomCode);
        }
    }, triviYeahIIPauseFor(TRIVI_YEAH_II_CATEGORY_REVEAL_MS, cell.points));
}

// Doubler sequence: a dramatic "DOUBLER!" beat, then the picker sets a
// wager (0 up to the greater of their own score or the tile's own value --
// same floor real Daily Doubles use so a player with a low/negative score
// can still wager something meaningful), then everyone else gets to see
// that wager and bet For/Against/Pass at the tile's own value before the
// question itself ever reveals. Only after side bets close does this
// rejoin the normal question->answer pipeline (revealTriviYeahIIQuestion),
// just gated to the picker alone answering.
function revealTriviYeahIIDoubler(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    const cell = ty2.grid[ty2.activeCellIndex];

    ty2.phase = 'DOUBLER_REVEAL';
    // Last-round Doublers double the SIDE BETS, win or lose: each bettor
    // stakes 2x the tile (Randy, Oct 2026 -- a leveler, so the rest of the
    // room can catch up on someone else's Doubler). The picker's own wager
    // is unchanged; doubling it first was a misunderstanding.
    const multiplier = ty2.round >= ty2.totalRounds ? 2 : 1;
    ty2.doubler = { wagerAmount: null, sideBets: {}, multiplier };

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_DOUBLER_REVEAL',
        index: ty2.activeCellIndex,
        picker: ty2.currentPicker,
        points: cell.points,
        categoryLabel: cell.categoryLabel,
        multiplier
    });

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        openTriviYeahIIWager(roomCode);
    }, TRIVI_YEAH_II_DOUBLER_REVEAL_MS);
}

function openTriviYeahIIWager(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    const cell = ty2.grid[ty2.activeCellIndex];
    const picker = room.players[ty2.currentPicker];
    const maxWager = Math.max(picker ? picker.score : 0, cell.points);

    ty2.phase = 'DOUBLER_WAGER';

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_WAGER_PROMPT',
        picker: ty2.currentPicker,
        maxWager,
        tileValue: cell.points,
        categoryLabel: cell.categoryLabel,
        multiplier: ty2.doubler.multiplier || 1
    });

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        // Picker never responded -- default to the tile's own value rather
        // than leave the room stuck waiting forever.
        if (room.triviYeahII && room.triviYeahII.doubler && room.triviYeahII.doubler.wagerAmount === null) {
            resolveTriviYeahIIWager(roomCode, cell.points);
        }
    }, TRIVI_YEAH_II_WAGER_TIMEOUT_MS);
}

function resolveTriviYeahIIWager(roomCode, amount) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII || !room.triviYeahII.doubler) return;
    room.triviYeahII.doubler.wagerAmount = amount;

    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }

    openTriviYeahIISideBets(roomCode);
}

function openTriviYeahIISideBets(roomCode, startCount = TRIVI_YEAH_II_SIDE_BET_SECONDS) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    const cell = ty2.grid[ty2.activeCellIndex];

    ty2.phase = 'DOUBLER_SIDE_BET';

    if (startCount === TRIVI_YEAH_II_SIDE_BET_SECONDS) {
        broadcastToRoom(roomCode, {
            type: 'TRIVI_YEAH_II_SIDE_BETS_OPEN',
            picker: ty2.currentPicker,
            wagerAmount: ty2.doubler.wagerAmount,
            tileValue: cell.points,
            categoryLabel: cell.categoryLabel,
            multiplier: ty2.doubler.multiplier || 1
        });
    }

    let count = startCount;
    room.gameSecondsLeft = count;
    if (room.timerInterval) clearInterval(room.timerInterval);
    room.timerInterval = setInterval(() => {
        count--;
        room.gameSecondsLeft = count;
        if (count > 0) {
            broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: count + " s" });
        } else {
            closeTriviYeahIISideBets(roomCode);
        }
    }, 1000);
}

// Same "snap to a short beat instead of an instant cut" pacing as the
// answer clock's fast-forward -- once every eligible bettor (everyone but
// the picker) has weighed in, there's no reason to sit through the rest of
// the countdown.
function fastForwardTriviYeahIISideBets(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;
    if (room.gameSecondsLeft > FAST_FORWARD_SECONDS) {
        broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: FAST_FORWARD_SECONDS + " s" });
        openTriviYeahIISideBets(roomCode, FAST_FORWARD_SECONDS);
    }
}

function closeTriviYeahIISideBets(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    revealTriviYeahIIQuestion(roomCode);
}

function revealTriviYeahIIQuestion(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    const cell = ty2.grid[ty2.activeCellIndex];

    ty2.phase = 'QUESTION_REVEAL';
    ty2.activeQuestionData = buildQuestionPayload(room, cell.row, cell.categoryLabel);

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_QUESTION_REVEAL',
        index: ty2.activeCellIndex,
        questionText: ty2.activeQuestionData.questionText,
        visualAsset: ty2.activeQuestionData.visualAsset,
        points: cell.points
    });

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        openTriviYeahIIAnswering(roomCode);
    }, triviYeahIIPauseFor(TRIVI_YEAH_II_QUESTION_REVEAL_MS, cell.points));
}

function openTriviYeahIIAnswering(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    const { correctLetter, ...publicQuestionData } = ty2.activeQuestionData;

    ty2.phase = 'ANSWERING';

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_ANSWERS_REVEAL',
        index: ty2.activeCellIndex,
        // Lets every phone know whether this is the normal everyone-answers
        // question or a Doubler (picker alone) without needing a second
        // round-trip -- the non-pickers' screen stays in a spectator view.
        doublerPicker: ty2.doubler ? ty2.currentPicker : null,
        trap: triviYeahIITrapInfo(ty2),
        ...publicQuestionData
    });

    startTriviYeahIIAnswerCountdown(roomCode);
}

function startTriviYeahIIAnswerCountdown(roomCode, startCount = null) {
    const room = activeRooms[roomCode];
    if (!room) return;
    if (startCount === null) {
        const cell = room.triviYeahII && room.triviYeahII.grid[room.triviYeahII.activeCellIndex];
        startCount = triviYeahIIPauseFor(TRIVI_YEAH_II_ANSWER_SECONDS, cell && cell.points);
    }

    let count = startCount;
    room.gameSecondsLeft = count;
    if (room.timerInterval) clearInterval(room.timerInterval);

    room.timerInterval = setInterval(() => {
        count--;
        room.gameSecondsLeft = count;
        if (count > 0) {
            broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: count + " s" });
        } else {
            evaluateTriviYeahIIAnswers(roomCode);
        }
    }, 1000);
}

// Same "snap to a short beat instead of an instant cut" pacing as the
// classic mode's fastForwardToReveal, kept as its own copy (rather than
// generalizing the shared one) so this prototype can't destabilize the
// live classic Trivi-Yeah timer logic while it's still being iterated on.
function fastForwardTriviYeahIIReveal(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || room.answerSpread) return;
    if (room.gameSecondsLeft > FAST_FORWARD_SECONDS) {
        // fastForward marks this as the everyone's-answered snap, not a real
        // tick -- the TV's low-time chime must stay silent for it. Without
        // the flag, a snap that happens to land right after the "4 s" tick
        // looked exactly like a natural 4->3 tick and chimed anyway.
        broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: FAST_FORWARD_SECONDS + " s", fastForward: true });
        startTriviYeahIIAnswerCountdown(roomCode, FAST_FORWARD_SECONDS);
    }
}

// Someone left mid-game. Thinking Pants used to have no handling for this
// at all -- and since picking a tile has no clock, a picker who left froze
// the board forever (it broke a whole family game night). Hand the pick to
// someone still here, and don't make anyone wait on the person who's gone.
function handleTriviYeahIILeave(roomCode, leaverName) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    const active = Object.values(room.players).filter(p => !p.left);
    if (active.length === 0) return;

    if (ty2.phase === 'PICK_TILE' && ty2.currentPicker === leaverName) {
        ty2.currentPicker = pickRandomActivePlayer(room);
        broadcastToRoom(roomCode, {
            type: 'TRIVI_YEAH_II_PICK_TURN',
            currentPicker: ty2.currentPicker,
            grid: publicTriviYeahIIGrid(room)
        });
        startTriviYeahIIPickTimer(roomCode); // a fresh 30s for whoever took over
        return;
    }
    if (ty2.phase === 'TRAP_SET' && ty2.trapSetter === leaverName) {
        openTriviYeahIIPickTurn(roomCode); // setter left -- no trap
        return;
    }
    if (ty2.phase === 'ANSWERING') {
        if (ty2.doubler || (ty2.trap && ty2.trap.type === 'HOT_SEAT')) {
            // The Doubler's (or Hot Seat's) picker answers alone -- if
            // they're gone, there's nothing to wait for.
            if (ty2.currentPicker === leaverName) fastForwardTriviYeahIIReveal(roomCode);
        } else if (active.every(p => p.name in ty2.answers)) {
            fastForwardTriviYeahIIReveal(roomCode);
        }
        return;
    }
    if (ty2.phase === 'DOUBLER_SIDE_BET' && ty2.doubler) {
        const eligibleBettors = active.filter(p => p.name !== ty2.currentPicker);
        if (eligibleBettors.every(p => p.name in ty2.doubler.sideBets)) fastForwardTriviYeahIISideBets(roomCode);
    }
    // DOUBLER_WAGER and the Final Wager already have backstop timers.
}

// Shared by every resolution path below (normal, Hot Seat, Doubler).
// `results` is who got this tile right and who sat it out through no choice
// of their own: { right: [names], lockedOut: [names] }.
//
// Column sweep (Randy's rule, Oct 2026): you swept a category if you got
// every tile in it right -- speed doesn't matter. On a Doubler, a winning
// side bet (For or Against) counts as right; passing or not betting doesn't,
// same as passing a normal question. A Hot Seat you weren't allowed to answer
// doesn't count against you, but you still need the other 3 -- otherwise
// hiding a Hot Seat could block everyone else's sweep. Everyone who sweeps
// gets the bonus; the trap goes only to a lone sweeper ("owning" the column).
// Joining or leaving mid-column means missed tiles, so no sweep.
function finalizeTriviYeahIITileClear(room, roomCode, cell, results) {
    const ty2 = room.triviYeahII;
    cell.cleared = true;
    cell.rightNames = results.right || [];
    cell.lockedOutNames = results.lockedOut || [];
    ty2.clearedCount++;

    // Plain rules (set per access code on /admin): no sweep bonus, and so no
    // traps. Asked for after a one-on-one family game, where a lone sweep
    // (and the trap it earns) happens all the time and piles on the only
    // other player.
    if (room.venue && room.venue.boardRules === 'PLAIN') return;

    const categoryTiles = ty2.grid.filter(c => c.categoryKey === cell.categoryKey);
    if (!categoryTiles.every(c => c.cleared)) return;

    const sweepers = Object.values(room.players).filter(player => {
        if (player.left) return false;
        let right = 0;
        for (const tile of categoryTiles) {
            if (tile.rightNames.includes(player.name)) right++;
            else if (!tile.lockedOutNames.includes(player.name)) return false;
        }
        return right >= TRIVI_YEAH_II_SWEEP_MIN_RIGHT;
    }).map(player => player.name);
    if (sweepers.length === 0) return;

    sweepers.forEach(name => { room.players[name].score += TRIVI_YEAH_II_COLUMN_SWEEP_BONUS; });
    // A lone sweep in round 2+ with untouched tiles still on the board earns
    // a secret trap -- set up after this tile's reveal (see
    // scheduleTriviYeahIINextStep). No tiles left means no trap.
    if (sweepers.length === 1 && ty2.round >= 2 && ty2.grid.some(c => !c.cleared)) ty2.pendingTrapSetter = sweepers[0];
    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_COLUMN_BONUS',
        playerNames: sweepers,
        categoryLabel: cell.categoryLabel,
        bonusPoints: TRIVI_YEAH_II_COLUMN_SWEEP_BONUS
    });
}

// Shared by both resolution paths below -- once a tile (normal or Doubler)
// has fully resolved and broadcast its own result, decide what's next:
// another pick this round, a round transition, or game over after round 3.
function scheduleTriviYeahIINextStep(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;

    console.log(`[Trivi-Yeah II] Room ${roomCode} tile ${ty2.activeCellIndex} resolved. Next picker: ${ty2.currentPicker}. Cleared ${ty2.clearedCount}/${ty2.grid.length}.`);

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (ty2.clearedCount >= ty2.grid.length) {
            if (ty2.round >= ty2.totalRounds) {
                startTriviYeahIIFinalWager(roomCode).catch(error => {
                    // Used to bounce the whole room back to the lobby, throwing
                    // away three full rounds of scores (a playtest lost its
                    // Final Wager this way). If the closer can't load, the
                    // game still ends properly, on its real final standings.
                    console.error(`❌ [Trivi-Yeah II] Failed to start Final Wager for Room ${roomCode}:`, error.message);
                    broadcastToRoom(roomCode, {
                        type: 'CONTENT_UNAVAILABLE',
                        message: `The Final Wager question couldn't load. Here are the final standings.`
                    });
                    endGame(roomCode);
                });
                return;
            }
            // Board's done but more rounds remain -- announce the round
            // change, give the room a beat to read it, then build and
            // broadcast the next board. currentPicker carries over untouched
            // (set earlier this tile), so whoever just earned the pick opens
            // the new round too.
            const completedRound = ty2.round;
            ty2.round += 1;
            // Between rounds is the venue's break, if the code has one.
            runVenueBreak(roomCode, () => {
                if (room.triviYeahII !== ty2) return;
                broadcastToRoom(roomCode, {
                    type: 'TRIVI_YEAH_II_ROUND_TRANSITION',
                    completedRound,
                    nextRound: ty2.round,
                    totalRounds: ty2.totalRounds
                });
                room.revealTimeout = setTimeout(() => {
                    room.revealTimeout = null;
                    startTriviYeahIIRound(roomCode).catch(error => {
                        console.error(`❌ [Trivi-Yeah II] Failed to start round ${ty2.round} for Room ${roomCode}:`, error.message);
                        broadcastContentUnavailable(roomCode, 'Thinking Pants', error);
                        resetRoomToLobby(roomCode);
                    });
                }, TRIVI_YEAH_II_ROUND_TRANSITION_MS);
            });
            return;
        }
        ty2.activeCellIndex = null;
        ty2.activeQuestionData = null;
        ty2.doubler = null;
        ty2.trap = null;
        const setter = ty2.pendingTrapSetter;
        ty2.pendingTrapSetter = null;
        if (setter && room.players[setter] && !room.players[setter].left) {
            startTriviYeahIITrapSetting(roomCode, setter);
            return;
        }
        openTriviYeahIIPickTurn(roomCode);
    }, REVEAL_DURATION_MS + (ty2.activeCellIndex != null && ty2.grid[ty2.activeCellIndex] && factOf(ty2.grid[ty2.activeCellIndex].row) ? FACT_EXTRA_MS : 0));
}

function openTriviYeahIIPickTurn(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    ty2.phase = 'PICK_TILE';
    ty2.trapSetter = null;
    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_PICK_TURN',
        currentPicker: ty2.currentPicker,
        grid: publicTriviYeahIIGrid(room)
    });
    startTriviYeahIIPickTimer(roomCode);
}

// The sweeper gets a private screen to hide a trap (or decline). Everyone
// else only sees that they're "up to something" -- and the outcome is the
// same "done" either way, so nobody can tell whether a trap was actually set.
function startTriviYeahIITrapSetting(roomCode, setter) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    ty2.phase = 'TRAP_SET';
    ty2.trapSetter = setter;
    console.log(`[Trivi-Yeah II] Room ${roomCode}: ${setter} swept a column and may set a trap.`);
    broadcastToRoom(roomCode, { type: 'TRIVI_YEAH_II_TRAP_SETTING', setter });

    let count = TRIVI_YEAH_II_TRAP_SET_SECONDS;
    room.gameSecondsLeft = count;
    if (room.timerInterval) clearInterval(room.timerInterval);
    broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: count + " s" });
    room.timerInterval = setInterval(() => {
        count--;
        room.gameSecondsLeft = count;
        if (ty2 !== room.triviYeahII || ty2.phase !== 'TRAP_SET') {
            clearInterval(room.timerInterval);
            room.timerInterval = null;
            return;
        }
        if (count > 0) {
            broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: count + " s" });
            return;
        }
        clearInterval(room.timerInterval);
        room.timerInterval = null;
        console.log(`[Trivi-Yeah II] Room ${roomCode}: ${setter} ran out of time -- no trap.`);
        openTriviYeahIIPickTurn(roomCode);
    }, 1000);
}

// type null = the setter chose "No trap". Returns nothing about whether the
// trap actually stuck -- a Doubler tile (or an already-trapped one) quietly
// swallows it, and the setter is never told.
function placeTriviYeahIITrap(roomCode, cellIndex, type) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    const cell = type ? ty2.grid[cellIndex] : null;
    if (cell && !cell.isDoubler && !cell.trap) {
        cell.trap = { type, setter: ty2.trapSetter };
        console.log(`[Trivi-Yeah II] Room ${roomCode}: ${ty2.trapSetter} hid ${type} on tile ${cellIndex}.`);
    } else if (cell) {
        console.log(`[Trivi-Yeah II] Room ${roomCode}: ${ty2.trapSetter}'s ${type} on tile ${cellIndex} fizzled (${cell.isDoubler ? 'Doubler' : 'already trapped'}).`);
    } else {
        console.log(`[Trivi-Yeah II] Room ${roomCode}: ${ty2.trapSetter} chose no trap.`);
    }
    openTriviYeahIIPickTurn(roomCode);
}

function revealTriviYeahIITrap(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;
    const ty2 = room.triviYeahII;
    const cell = ty2.grid[ty2.activeCellIndex];
    ty2.trap = { ...cell.trap, picker: ty2.currentPicker };
    ty2.phase = 'TRAP_REVEAL';
    const info = TRIVI_YEAH_II_TRAPS[ty2.trap.type];
    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_TRAP_REVEAL',
        trapType: ty2.trap.type,
        label: info.label,
        emoji: info.emoji,
        rule: info.rule,
        setter: ty2.trap.setter,
        picker: ty2.currentPicker,
        points: cell.points,
        categoryLabel: cell.categoryLabel
    });
    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        revealTriviYeahIIQuestion(roomCode);
    }, TRIVI_YEAH_II_TRAP_REVEAL_MS);
}

// Status-friendly view of the live trap (null when there isn't one).
export function triviYeahIITrapInfo(ty2) {
    if (!ty2 || !ty2.trap) return null;
    const info = TRIVI_YEAH_II_TRAPS[ty2.trap.type];
    return { type: ty2.trap.type, label: info.label, emoji: info.emoji, rule: info.rule, setter: ty2.trap.setter, picker: ty2.trap.picker };
}

// Hot Seat: the picker answered alone, double or nothing either way. The
// fastest-correct bolt isn't touched (same as a Doubler -- "fastest" means
// nothing with one answerer).
function evaluateTriviYeahIIHotSeat(room, roomCode, cell, correctLetter, pickerName) {
    const ty2 = room.triviYeahII;
    const pickerCorrect = ty2.answers[pickerName] === correctLetter;
    const delta = cell.points * 2 * (pickerCorrect ? 1 : -1);
    const picker = room.players[pickerName];
    if (picker) {
        picker.score += delta;
        picker.questionsFaced = (picker.questionsFaced || 0) + 1; // only the picker could answer a Hot Seat
        if (pickerCorrect) picker.correctAnswers = (picker.correctAnswers || 0) + 1;
    }
    const nextPicker = pickerCorrect && picker && !picker.left ? pickerName : pickRandomActivePlayer(room);
    const trapOutcome = { ...triviYeahIITrapInfo(ty2), pickerCorrect, delta };
    ty2.lastTrapOutcome = trapOutcome;

    ty2.currentPicker = nextPicker;
    setPhoneRecap(room, {
        kind: 'HOT_SEAT',
        label: `${cell.categoryLabel} · ${cell.points}`,
        answer: ty2.activeQuestionData[`choice${correctLetter}`],
        picker: pickerName,
        pickerCorrect,
        answered: pickerName in ty2.answers ? [pickerName] : [],
        right: pickerCorrect ? [pickerName] : [],
        fact: factOf(cell.row),
        stat: { kind: 'q', item: cell.row.id }
    });
    finalizeTriviYeahIITileClear(room, roomCode, cell, {
        right: pickerCorrect ? [pickerName] : [],
        lockedOut: Object.keys(room.players).filter(name => name !== pickerName)
    });

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_ROUND_REVEAL',
        index: ty2.activeCellIndex,
        correctLetter,
        answers: ty2.answers,
        nextPicker,
        grid: publicTriviYeahIIGrid(room),
        trap: trapOutcome,
        fact: factOf(cell.row)
    });
    broadcastToRoom(roomCode, {
        type: 'LEADERBOARD_UPDATE',
        players: Object.values(room.players).filter(p => !p.left)
    });
    scheduleTriviYeahIINextStep(roomCode);
}

function evaluateTriviYeahIIAnswers(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.triviYeahII) return;

    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }

    const ty2 = room.triviYeahII;
    // A Doubler or Hot Seat is the picker's alone, so the spread is out of one.
    const soloPick = ty2.doubler || (ty2.trap && ty2.trap.type === 'HOT_SEAT');
    const answering = Object.values(room.players).filter(p => !p.left);
    if (answerSpreadFirst(room, roomCode, Object.values(ty2.answers), soloPick ? 1 : answering.length,
        () => evaluateTriviYeahIIAnswers(roomCode))) return;

    const cell = ty2.grid[ty2.activeCellIndex];
    const correctLetter = ty2.activeQuestionData.correctLetter;
    const points = cell.points;

    ty2.phase = 'ROUND_REVEAL';
    broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: "TIME'S UP!" });

    if (ty2.doubler) {
        evaluateTriviYeahIIDoublerAnswer(room, roomCode, cell, correctLetter);
        return;
    }

    const trap = ty2.trap;
    const tilePicker = ty2.currentPicker; // still this tile's picker until nextPicker is set below
    if (trap && trap.type === 'HOT_SEAT') {
        evaluateTriviYeahIIHotSeat(room, roomCode, cell, correctLetter, tilePicker);
        return;
    }

    // Picker privilege: whoever answered correctly fastest earns the next
    // pick (answerOrder is submission order, so the first match is the
    // fastest). Nobody correct -- including nobody answering at all --
    // falls back to a random active player, same as the opening tile.
    const fastestCorrectName = ty2.answerOrder.find(name => ty2.answers[name] === correctLetter);
    const nextPicker = fastestCorrectName || pickRandomActivePlayer(room);
    const onFire = trap && trap.type === 'PANTS_ON_FIRE';

    Object.values(room.players).forEach(player => {
        if (player.left) return;
        player.questionsFaced = (player.questionsFaced || 0) + 1;
        const submitted = ty2.answers[player.name];
        if (submitted === correctLetter) {
            player.score += points;
            player.correctAnswers = (player.correctAnswers || 0) + 1;
        } else if (onFire) {
            // Pants on Fire: everyone MUST answer -- a wrong answer or no
            // answer at all costs double.
            player.score -= points * 2;
        } else if (submitted && submitted !== 'PASS') {
            // A real wrong guess costs the same amount the tile would have
            // paid out -- symmetric risk, scaling with how hard the question
            // was. PASS and silence (no submission at all) are both treated
            // as sitting this one out, never penalized -- the penalty is for
            // guessing wrong, not for being unsure.
            player.score -= points;
        }

        // The bolt is a live, contested status, not an accumulated streak --
        // it belongs to whoever earned picker privilege THIS tile (fastest
        // correct, same person the "next pick" banner already names), full
        // stop. Taken away from anyone else holding it, same as classic
        // Trivi-yeah!'s version, so it's always showing the room's current
        // fastest-correct player, never a stale one from a prior tile.
        player.awards = player.awards || {};
        if (player.name === fastestCorrectName) {
            player.awards.SPEED3 = 1;
            player.timesFastest = (player.timesFastest || 0) + 1;
        } else if (player.awards.SPEED3) {
            delete player.awards.SPEED3;
        }
    });

    // Wedgie: the picker missed (wrong, passed, or silent) -> the trap
    // setter collects the tile's points. Can't wedgie yourself.
    let trapOutcome = trap ? { ...triviYeahIITrapInfo(ty2) } : null;
    if (trap && trap.type === 'WEDGIE') {
        const pickerCorrect = ty2.answers[tilePicker] === correctLetter;
        const setterPlayer = room.players[trap.setter];
        const collected = !pickerCorrect && trap.setter !== tilePicker && setterPlayer && !setterPlayer.left ? points : 0;
        if (collected) setterPlayer.score += collected;
        trapOutcome = { ...trapOutcome, pickerCorrect, collected };
    }
    ty2.lastTrapOutcome = trapOutcome;

    ty2.currentPicker = nextPicker;
    setPhoneRecap(room, {
        label: `${cell.categoryLabel} · ${cell.points}`,
        answer: ty2.activeQuestionData[`choice${correctLetter}`],
        answered: Object.keys(ty2.answers).filter(name => ty2.answers[name] !== 'PASS'),
        right: Object.keys(ty2.answers).filter(name => ty2.answers[name] === correctLetter),
        fastest: fastestCorrectName || null,
        fact: factOf(cell.row),
        stat: { kind: 'q', item: cell.row.id }
    });
    finalizeTriviYeahIITileClear(room, roomCode, cell, {
        right: Object.keys(ty2.answers).filter(name => ty2.answers[name] === correctLetter)
    });

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_ROUND_REVEAL',
        index: ty2.activeCellIndex,
        correctLetter,
        answers: ty2.answers,
        nextPicker,
        grid: publicTriviYeahIIGrid(room),
        trap: trapOutcome,
        fact: factOf(cell.row)
    });
    broadcastToRoom(roomCode, {
        type: 'LEADERBOARD_UPDATE',
        players: Object.values(room.players).filter(p => !p.left)
    });

    scheduleTriviYeahIINextStep(roomCode);
}

// Doubler resolution -- only the picker actually answered (everyone else
// placed a side bet instead), so this is a solo win/lose on their own
// wager, plus every side bet resolving against that same outcome: For wins
// when the picker's right, Against wins when they're wrong, Pass is inert
// either way. SPEED3 (the bolt) is deliberately left untouched here -- it
// means "fastest," which doesn't mean anything when only one person answered.
function evaluateTriviYeahIIDoublerAnswer(room, roomCode, cell, correctLetter) {
    const ty2 = room.triviYeahII;
    const pickerName = ty2.currentPicker;
    const pickerCorrect = ty2.answers[pickerName] === correctLetter;
    const wagerAmount = ty2.doubler.wagerAmount;
    const payout = wagerAmount; // the picker's wager is never doubled (side bets are, in the last round)

    const picker = room.players[pickerName];
    if (picker) {
        picker.score += pickerCorrect ? payout : -payout;
        picker.questionsFaced = (picker.questionsFaced || 0) + 1; // only the picker answers a Doubler
        if (pickerCorrect) picker.correctAnswers = (picker.correctAnswers || 0) + 1;
    }

    // Every side bettor staked the same fixed amount -- the tile's own
    // value (bet.amount, set when the bet was placed) -- so this is simpler
    // than the picker's own wager, just a shared stake split by direction.
    const sideBetResults = {};
    const betWinners = [];
    Object.entries(ty2.doubler.sideBets).forEach(([name, bet]) => {
        const bettor = room.players[name];
        if (!bettor || bet.choice === 'PASS' || !bet.amount) { sideBetResults[name] = 0; return; }
        const won = (bet.choice === 'FOR' && pickerCorrect) || (bet.choice === 'AGAINST' && !pickerCorrect);
        bettor.score += won ? bet.amount : -bet.amount;
        sideBetResults[name] = won ? bet.amount : -bet.amount;
        if (won) betWinners.push(name);
    });

    // ty2.currentPicker is about to move on to whoever picks next -- stash
    // who actually answered this Doubler (and the result) on ty2.doubler
    // itself so a polling phone can still tell the two apart once the
    // "next picker" has already changed out from under it.
    ty2.doubler.pickerName = pickerName;
    ty2.doubler.resolved = true;
    ty2.doubler.pickerCorrect = pickerCorrect;
    ty2.doubler.sideBetResults = sideBetResults;

    // Daily-Double continuity: a correct picker keeps control and opens the
    // next tile themselves; a wrong one forfeits it, same random fallback
    // as nobody answering a normal tile correctly.
    const nextPicker = pickerCorrect ? pickerName : pickRandomActivePlayer(room);
    ty2.currentPicker = nextPicker;
    setPhoneRecap(room, {
        kind: 'DOUBLER',
        label: `${cell.categoryLabel} · Doubler`,
        answer: ty2.activeQuestionData[`choice${correctLetter}`],
        picker: pickerName,
        pickerCorrect,
        answered: pickerName in ty2.answers ? [pickerName] : [],
        right: pickerCorrect ? [pickerName] : [],
        fact: factOf(cell.row),
        stat: { kind: 'q', item: cell.row.id }
    });
    // A winning side bet counts toward a column sweep, same as a right answer.
    finalizeTriviYeahIITileClear(room, roomCode, cell, {
        right: (pickerCorrect ? [pickerName] : []).concat(betWinners)
    });

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_DOUBLER_RESULT',
        index: ty2.activeCellIndex,
        correctLetter,
        fact: factOf(cell.row),
        picker: pickerName,
        pickerCorrect,
        wagerAmount,
        payout,
        multiplier: ty2.doubler.multiplier || 1,
        sideBetResults,
        nextPicker,
        grid: publicTriviYeahIIGrid(room)
    });
    broadcastToRoom(roomCode, {
        type: 'LEADERBOARD_UPDATE',
        players: Object.values(room.players).filter(p => !p.left)
    });

    // ty2.doubler stays populated (now carrying the result) through the
    // ROUND_REVEAL pause so a polling phone can render the outcome --
    // cleared only once the next tile's pick phase actually opens, same
    // moment activeCellIndex/activeQuestionData reset below.
    scheduleTriviYeahIINextStep(roomCode);
}

// ==========================================
// PHASE 3C-2: TRIVI-YEAH II FINAL WAGER (Final-Jeopardy-style closer)
// ==========================================
// Free-text matching: trim, uppercase, collapse whitespace, and strip the
// handful of punctuation marks a typed answer might include -- "Mars."
// and "mars" both need to match 'Mars' without requiring a letter-perfect
// retype.
// Also folds accents ("Côte" = "Cote"), hyphens ("Guinea-Bissau" = "Guinea
// Bissau"), "&" vs "and", "Saint" vs "St", and a leading "The" -- small
// differences that shouldn't cost anyone a wager.
function normalizeFinalWagerAnswer(text) {
    return (text || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toUpperCase()
        .replace(/&/g, ' AND ')
        .replace(/[-–—/]/g, ' ')
        .replace(/[.,!?'"’()]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^THE /, '')
        .replace(/\bSAINT\b/g, 'ST');
}

// Standard dynamic-programming edit distance (insert/delete/substitute, all
// cost 1) between two already-normalized strings. No dependency needed --
// this is the whole algorithm.
function levenshteinDistance(a, b) {
    const m = a.length, n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    let prevRow = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
        const currRow = [i];
        for (let j = 1; j <= n; j++) {
            currRow[j] = a[i - 1] === b[j - 1]
                ? prevRow[j - 1]
                : 1 + Math.min(prevRow[j - 1], prevRow[j], currRow[j - 1]);
        }
        prevRow = currRow;
    }
    return prevRow[n];
}

// How many typo'd characters to forgive for a string this long -- short
// answers ("Atlas") still need a real match, longer ones ("Sleipnir",
// "Alexander Graham Bell") can absorb more drift before it stops looking
// like the same word. Deliberately modest: this is a safety net for
// genuine misspellings, not a license to guess loosely on a question
// worth real points.
function finalWagerFuzzyTolerance(normalizedLength) {
    if (normalizedLength <= 4) return 1;
    if (normalizedLength <= 8) return 2;
    if (normalizedLength <= 14) return 3;
    return 4;
}

// A Final Wager answer is correct if it exactly matches ANY authored
// variant (full name, surname-only, short title vs. long title -- whatever
// the question's own accepted_answers lists), or is within a small typo
// tolerance of one. Authored variants are for legitimately different
// phrasings; the fuzzy fallback is for misspellings of a phrasing nobody
// explicitly listed -- two different problems, two different mechanisms
// (see design chat).
//
// rivalAnswers (Country Monkey): other real answers the typo net must never
// reach. "Niger" is a close spelling of "Nigeria" but it's a different
// country -- so an answer that IS a rival, or is closer to a rival than to
// the real answer, is wrong. "Nigerria" still counts; "Niger", "Austria"
// (for Australia) and "Zambia" (for Gambia) don't. A dead-even typo
// ("Irak": one letter from Iraq and from Iran) gets the benefit of the
// doubt -- it's a wager, and the spirit of the answer was right.
function isFinalWagerAnswerCorrect(submittedRaw, acceptedAnswers, rivalAnswers = []) {
    const submitted = normalizeFinalWagerAnswer(submittedRaw);
    if (!submitted) return false;
    const accepted = acceptedAnswers.map(normalizeFinalWagerAnswer).filter(Boolean);
    if (accepted.includes(submitted)) return true;
    const acceptedSet = new Set(accepted);
    const rivals = rivalAnswers.map(normalizeFinalWagerAnswer).filter(r => r && !acceptedSet.has(r));
    if (rivals.includes(submitted)) return false;
    const closestRival = rivals.reduce((best, r) => Math.min(best, levenshteinDistance(submitted, r)), Infinity);
    return accepted.some(variant => {
        const tolerance = finalWagerFuzzyTolerance(variant.length);
        const distance = levenshteinDistance(submitted, variant);
        return tolerance > 0 && distance <= tolerance && distance <= closestRival;
    });
}

// One random question from its own 'FINAL_WAGER' category -- a pool
// entirely separate from the 5 regular board categories (never added to
// TRIVI_YEAH_II_CATEGORIES), so it can never show up mid-game and is only
// ever drawn here. subcategory doubles as the dramatic "topic" shown
// before wagering opens, same way real Final Jeopardy announces a category
// before the question itself.
async function pickFinalWagerQuestion() {
    let result;
    try {
        result = await pool.query(
            `SELECT id, question_text, correct_answer, subcategory, accepted_answers, visual_asset
             FROM questions
             WHERE game_mode = 'TRIVI_YEAH_II' AND category = 'FINAL_WAGER'
             ORDER BY random() LIMIT 1`
        );
    } catch (error) {
        // A database that never got the accepted_answers column (it came with
        // a later revision of trivi_yeah_ii_final_wager_content.sql) shouldn't
        // cost the room its Final Wager -- the fuzzy matcher still works off
        // correct_answer alone.
        console.error(`⚠️ [Trivi-Yeah II] Final Wager query failed (${error.message}) -- retrying without accepted_answers.`);
        result = await pool.query(
            `SELECT id, question_text, correct_answer, subcategory
             FROM questions
             WHERE game_mode = 'TRIVI_YEAH_II' AND category = 'FINAL_WAGER'
             ORDER BY random() LIMIT 1`
        );
    }
    if (result.rows.length === 0) {
        throw new Error('No Final Wager content available.');
    }
    const row = result.rows[0];
    // accepted_answers is the author's list of legitimate alternate
    // phrasings (surname-only, short title vs. long title, etc.) -- falls
    // back to just the one correct_answer for any row that doesn't bother
    // customizing it.
    const acceptedAnswers = (row.accepted_answers && row.accepted_answers.length > 0)
        ? row.accepted_answers
        : [row.correct_answer];
    return { questionText: row.question_text, correctAnswer: row.correct_answer, acceptedAnswers, topicLabel: row.subcategory || 'Final Wager', row };
}

async function startTriviYeahIIFinalWager(roomCode) {
    const { row, ...question } = await pickFinalWagerQuestion();
    // A few Final Wager questions carry a picture (Randy, Nov 2026: "an
    // interesting anomaly") -- a flag, painting, logo or landmark, always
    // with a clue in the text, shown once answering opens like Country
    // Monkey's. Same disguised address as every question picture.
    const room = activeRooms[roomCode];
    const visualAsset = room && row && row.visual_asset ? disguisedAssetUrl(room, row) : null;
    startFinalWager(roomCode, { ...question, visualAsset, modeLabel: 'Thinking Pants' });
}

// The Final Wager is shared: Thinking Pants and Country Monkey both close on
// it. The internal gameState keeps its original Thinking Pants name; what
// players see comes from modeLabel. visualAsset (optional) is the question's
// picture, shown once answering opens -- never during the wager, which is
// placed on the topic alone, same as Thinking Pants.
// Share of a correct wager a player still wins after the clues they opened.
export function finalWagerWinShare(fw, playerName) {
    const used = (fw && fw.hintsUsed && fw.hintsUsed[playerName]) || [];
    const cost = ((fw && fw.hints) || []).filter(h => used.includes(h.kind)).reduce((sum, h) => sum + h.cost, 0);
    return Math.max(0, 1 - cost);
}

function startFinalWager(roomCode, { questionText, correctAnswer, acceptedAnswers, topicLabel, visualAsset = null, rivalAnswers = [], modeLabel, hints = null }) {
    const room = activeRooms[roomCode];
    if (!room) return;

    room.gameState = 'TRIVI_YEAH_II_FINAL_WAGER';
    room.finalWager = {
        modeLabel,
        topicLabel,
        questionText,
        visualAsset,
        correctAnswer, // server-only -- never broadcast until the reveal step that needs it
        acceptedAnswers, // server-only -- the variants correct is actually checked against
        rivalAnswers, // server-only -- near-misses that are a different answer (see isFinalWagerAnswerCorrect)
        hints, // [{ kind, label, icon, cost, text | imageUrl }] -- each one a player opens takes its cost (a share) off their winnings
        hintsUsed: {}, // name -> kinds opened, e.g. ['REGION', 'MAP'] (server-only until the reveal)
        wagers: {},
        answers: {},
        phase: 'CATEGORY_REVEAL',
        revealSteps: [],
        revealIndex: -1
    };

    console.log(`[Final Wager] Room ${roomCode} (${modeLabel}) entering Final Wager. Topic: ${topicLabel}`);

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_FINAL_CATEGORY_REVEAL',
        topicLabel,
        modeLabel
    });

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        openTriviYeahIIFinalWagerPhase(roomCode);
    }, TRIVI_YEAH_II_FINAL_CATEGORY_REVEAL_MS);
}

function openTriviYeahIIFinalWagerPhase(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.finalWager) return;

    room.finalWager.phase = 'WAGER';

    // The picture (if any) downloads in the background while people wager,
    // so it's on screen the instant answering opens.
    broadcastToRoom(roomCode, { type: 'TRIVI_YEAH_II_FINAL_WAGER_OPEN', preloadAsset: room.finalWager.visualAsset });

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        // Any active player who never wagered defaults to 0 -- same "don't
        // leave the room stuck waiting forever" backstop as the Doubler.
        const activePlayers = Object.values(room.players).filter(p => !p.left);
        activePlayers.forEach(p => {
            if (!(p.name in room.finalWager.wagers)) room.finalWager.wagers[p.name] = 0;
        });
        openTriviYeahIIFinalAnswerPhase(roomCode);
    }, TRIVI_YEAH_II_FINAL_WAGER_TIMEOUT_MS);
}

function openTriviYeahIIFinalAnswerPhase(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.finalWager) return;
    const fw = room.finalWager;
    // Opens once. When everyone wagered early, the 30s wager backstop was
    // still pending and reopened answering 30s later -- restarting the
    // timer music and handing out a second 30 seconds.
    if (fw.phase !== 'WAGER') return;
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }

    fw.phase = 'ANSWER';

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_FINAL_ANSWER_OPEN',
        topicLabel: fw.topicLabel,
        questionText: fw.questionText,
        visualAsset: fw.visualAsset,
        modeLabel: fw.modeLabel,
        secondsLeft: TRIVI_YEAH_II_FINAL_ANSWER_SECONDS
    });

    // Deliberately no fast-forward-on-everyone-answered here, unlike every
    // other timed phase in this mode -- the full clock plays out no matter
    // what (see design chat), both for suspense and because its last 30
    // seconds are timed to match thirty-second-timer.mp3 exactly.
    let count = TRIVI_YEAH_II_FINAL_ANSWER_SECONDS;
    room.gameSecondsLeft = count;
    if (count <= TRIVI_YEAH_II_FINAL_MUSIC_AT_SECONDS) broadcastToRoom(roomCode, { type: 'TRIVI_YEAH_II_FINAL_MUSIC_START' });
    if (room.timerInterval) clearInterval(room.timerInterval);
    room.timerInterval = setInterval(() => {
        count--;
        room.gameSecondsLeft = count;
        if (count === TRIVI_YEAH_II_FINAL_MUSIC_AT_SECONDS) broadcastToRoom(roomCode, { type: 'TRIVI_YEAH_II_FINAL_MUSIC_START' });
        if (count > 0) {
            broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: count + " s" });
        } else {
            closeTriviYeahIIFinalAnswerPhase(roomCode);
        }
    }, 1000);
}

function closeTriviYeahIIFinalAnswerPhase(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.finalWager) return;
    const fw = room.finalWager;

    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    fw.phase = 'REVEAL';

    // Lowest score first, building to the leader last -- the deliberate
    // "comeback or confirm the win" climax a hidden wager is for. Ties keep
    // insertion order, which is fine; there's no meaningful tiebreak rule
    // for who reveals first among equals.
    const activePlayers = Object.values(room.players).filter(p => !p.left).sort((a, b) => a.score - b.score);

    fw.revealSteps = activePlayers.map(p => {
        const wagerAmount = fw.wagers[p.name] || 0;
        const rawAnswer = fw.answers[p.name] || '';
        const correct = rawAnswer.length > 0 && isFinalWagerAnswerCorrect(rawAnswer, fw.acceptedAnswers, fw.rivalAnswers);
        // Each clue opened takes its share off the winnings, rounded up to a
        // whole point; a wrong answer still loses the full wager.
        const hintsUsed = (fw.hintsUsed[p.name] || []).length;
        const winAmount = Math.ceil(wagerAmount * finalWagerWinShare(fw, p.name));
        const allIn = !!(fw.allIn && fw.allIn[p.name]);
        return { playerName: p.name, wagerAmount, winAmount, hintsUsed, answerText: rawAnswer, correct, allIn };
    });
    fw.revealIndex = -1;

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_FINAL_REVEAL_START',
        correctAnswer: fw.correctAnswer,
        totalSteps: fw.revealSteps.length
    });

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => advanceTriviYeahIIFinalReveal(roomCode), TRIVI_YEAH_II_FINAL_REVEAL_STEP_MS);
}

// One player's own Final Wager result for their phone, in step with the
// TV's reveal: the right answer from the start (the TV opens with it), the
// result only once the TV has reached this player's step. Never anyone
// else's -- the phone tells you about you (Randy, Oct 2026).
export function finalWagerRevealFor(fw, playerName) {
    const index = fw.revealSteps.findIndex(step => step.playerName === playerName);
    const step = index >= 0 ? fw.revealSteps[index] : null;
    const shown = !!step && fw.revealIndex >= index;
    return {
        correctAnswer: fw.correctAnswer,
        played: !!step,
        answerText: step ? step.answerText : null,
        wager: step ? step.wagerAmount : null,
        clueUsed: !!(step && fw.hints && step.hintsUsed),
        allIn: !!(step && step.allIn),
        shown,
        correct: shown ? step.correct : null,
        delta: shown ? (step.correct ? step.winAmount : -step.wagerAmount) : null
    };
}

// Score deltas are applied one at a time, right as each player's own step
// reveals -- not all at once up front -- so the TV leaderboard visibly
// shifts player by player instead of jumping straight to the final order.
function advanceTriviYeahIIFinalReveal(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.finalWager) return;
    const fw = room.finalWager;

    fw.revealIndex++;
    if (fw.revealIndex >= fw.revealSteps.length) {
        // Only now, with every result out on the TV, does the Info page's
        // "last question" card get the Final Wager (it lists who was right).
        setPhoneRecap(room, {
            label: 'Final Wager',
            answer: fw.correctAnswer,
            answered: fw.revealSteps.filter(step => step.answerText).map(step => step.playerName),
            right: fw.revealSteps.filter(step => step.correct).map(step => step.playerName),
            stat: { kind: 'fw', item: `${fw.modeLabel || ''}|${fw.correctAnswer}` }
        });
        if (room.revealTimeout) clearTimeout(room.revealTimeout);
        room.revealTimeout = setTimeout(() => endGame(roomCode), TRIVI_YEAH_II_FINAL_GAME_OVER_DELAY_MS);
        return;
    }

    const step = fw.revealSteps[fw.revealIndex];
    const player = room.players[step.playerName];
    if (player) {
        player.score += step.correct ? step.winAmount : -step.wagerAmount;
        player.questionsFaced = (player.questionsFaced || 0) + 1;
        if (step.correct) player.correctAnswers = (player.correctAnswers || 0) + 1;
    }

    broadcastToRoom(roomCode, {
        type: 'TRIVI_YEAH_II_FINAL_REVEAL_STEP',
        playerName: step.playerName,
        wagerAmount: step.wagerAmount,
        winAmount: step.winAmount,
        hintsUsed: fw.hints ? step.hintsUsed : null,
        answerText: step.answerText,
        correct: step.correct,
        allIn: step.allIn,
        newScore: player ? player.score : null,
        stepIndex: fw.revealIndex,
        totalSteps: fw.revealSteps.length
    });
    broadcastToRoom(roomCode, {
        type: 'LEADERBOARD_UPDATE',
        players: Object.values(room.players).filter(p => !p.left)
    });

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => advanceTriviYeahIIFinalReveal(roomCode), TRIVI_YEAH_II_FINAL_REVEAL_STEP_MS);
}

// Country Monkey's closer: a map, flag or body of water (Randy: "can be
// country, flag, or water feature" -- each type equally likely, among those
// the region has) from the region just played (World Wide: any), one nobody
// saw this game, from the easier middle difficulty levels -- typed in,
// with the usual typo net. accepted_answers carries alternate names
// ("Swaziland", "Burma", "Ivory Coast"/"Côte d'Ivoire"); every other answer
// and wrong answer in the mode becomes a rival, so a near-miss that's really
// a different country (Niger for Nigeria) is never accepted.
async function startCountryMonkeyFinalWager(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    const region = isRealCategoryKey(room.activeCategoryKey) ? room.activeCategoryKey : null; // null = World Wide
    // Newest columns first; each fallback drops one that may not exist yet
    // (hint: country_monkey_clues.sql; accepted_answers: the maps SQL).
    let result;
    const columnSets = ['accepted_answers, hint', 'accepted_answers', ''];
    for (const extra of columnSets) {
        try {
            result = await pool.query(
                `SELECT id, category, subcategory, question_text, correct_answer, wrong_answers, points, visual_asset${extra ? ', ' + extra : ''}
                 FROM questions WHERE game_mode = 'COUNTRY_MONKEY'`, []
            );
            break;
        } catch (error) {
            if (extra === '') throw error;
            console.error(`⚠️ [Country Monkey] Final Wager query failed (${error.message}) -- retrying with fewer columns.`);
        }
    }
    const allRows = result.rows;
    const asked = new Set(room.questionBank.map(row => row.correct_answer));
    const regionRows = allRows.filter(row => row.visual_asset && (!region || row.category === region) && !asked.has(row.correct_answer));
    if (regionRows.length === 0) throw new Error('No Country Monkey Final Wager question available.');
    let types = [...new Set(regionRows.map(countryMonkeyType))].filter(t => COUNTRY_MONKEY_FINAL_WAGER_TYPES.includes(t));
    if (!types.length) types = [...new Set(regionRows.map(countryMonkeyType))];
    const type = types[Math.floor(Math.random() * types.length)];
    const typeRows = regionRows.filter(r => countryMonkeyType(r) === type);
    // The easier half of the middle difficulty levels, for every type
    // (Randy, Oct 2026 -- "I don't want someone to fight me over this!",
    // then "I want all to have a chance at glory!"). The easiest (US flag,
    // Brazil's map) make a flat finale; the hardest (East African Community,
    // Eswatini's map, the White Nile) are a coin flip to type -- and typing
    // any answer from memory is already hard.
    const levels = [...new Set(typeRows.map(r => r.points))].sort((a, b) => a - b);
    const middle = levels.length >= 3 ? levels.slice(1, -1) : levels;
    const easierMiddle = middle.slice(0, Math.ceil(middle.length / 2));
    const row = shuffleArray(typeRows.filter(r => easierMiddle.includes(r.points)))[0];

    const acceptedAnswers = [row.correct_answer, ...(row.accepted_answers || [])];
    const rivalSet = new Set();
    allRows.forEach(other => {
        if (other.correct_answer === row.correct_answer) return;
        rivalSet.add(other.correct_answer);
        (other.accepted_answers || []).forEach(name => rivalSet.add(name));
    });
    allRows.forEach(other => (other.wrong_answers || []).forEach(name => rivalSet.add(name)));
    acceptedAnswers.forEach(name => rivalSet.delete(name));

    startFinalWager(roomCode, {
        questionText: `${row.question_text} Type its name!`,
        correctAnswer: row.correct_answer,
        acceptedAnswers,
        rivalAnswers: [...rivalSet],
        // "Africa · Flags" -- the wager is placed knowing the region and the
        // kind of question, never the picture itself.
        topicLabel: `${room.activeDeckName || 'World Wide!'} · ${COUNTRY_MONKEY_TYPE_LABELS[type]}`,
        visualAsset: disguisedAssetUrl(room, row),
        modeLabel: 'Country Monkey',
        hints: await countryMonkeyFinalWagerClue(type, row)
    });
}

// Country Monkey's Final Wager clue: ONE clue, opened privately on your
// phone for half your winnings (Randy, Oct 2026 -- the Flag Me Down clue
// mechanic "used elsewhere for handwritten answers", one clue only).
// Landmark -> its country; map or flag -> the capital (from Flag Me Down's
// country table); water -> a country it touches. No clue on file (a
// territory's flag, a row without a hint yet) -> no clue button.
const COUNTRY_MONKEY_CLUE_COST = 0.5;
let countryCapitalsCache = null;
async function countryCapitals() {
    if (countryCapitalsCache) return countryCapitalsCache;
    try {
        const { rows } = await pool.query('SELECT name, capital_clue FROM flag_me_down_countries', []);
        countryCapitalsCache = new Map(rows.map(r => [r.name, r.capital_clue]));
    } catch (error) {
        console.error(`⚠️ [Country Monkey] No capitals for the Final Wager clue (${error.message}).`);
        return new Map(); // not cached: try again next game
    }
    return countryCapitalsCache;
}
async function countryMonkeyFinalWagerClue(type, row) {
    let label = null, text = null;
    if (type === 'LANDMARK') { label = 'Where'; text = row.hint; } // "Where" not "Country": Jerusalem, "Zambia and Zimbabwe"
    else if (type === 'WATER') { label = 'Touches'; text = row.hint; }
    else { label = 'Capital'; text = (await countryCapitals()).get(row.correct_answer); }
    if (!text) return null;
    return [{ kind: 'CLUE', label, icon: { Where: '📍', Touches: '🧭', Capital: '🏛️' }[label], cost: COUNTRY_MONKEY_CLUE_COST, text }];
}

// ==========================================
// PHASE 3E: FLAG ME DOWN
// (name the flag before the clues give it away)
// ==========================================
// Randy's design (Oct 2026), after the family loved the flags in Country
// Monkey and asked where "Flag Me Down" went. Each round shows a flag and
// four countries; clues unlock one at a time -- the local region, then the
// capital, then the map -- and you can lock in at any moment. Lock in early
// and right for more points; one lock-in, no changing it, no penalty for a
// wrong answer. 15 rounds (5 easy, 5 medium, 5 hard, in that order), then a
// Final Wager where you can buy the same clues privately on your phone.
// Content: flag_me_down_countries (flag_me_down_countries.sql) -- countries
// only, each with a flag, a map, a local region and a capital.
// ==========================================
// LETTER RIP (working name; Randy, Nov 2026)
// ==========================================
// A letter race: a hidden phrase and its category, everyone playing at once.
// Each 12-second round, every player secretly picks a letter on their phone
// and learns privately whether it's in the phrase (and how many times). The
// TV then reveals only the room's two most-picked letters that are in it, so
// the board fills at the same pace for 3 players or 30. A correct letter is
// worth points per time it appears, split among everyone who picked it -- so
// a lone bold pick keeps it all and a vowel everyone picked pays little.
// Anyone can solve at any time by typing: the first right answer wins the
// pot, which shrinks as the board fills. One try per puzzle; a wrong solve
// costs the current pot (never below zero). No typo forgiveness (Randy: a
// "close enough" would anger the room) -- only capitals, spaces and
// punctuation are ignored. Puzzles: content/letter_rip.csv. A wheel was
// dropped on purpose: wheel + letter board + phrase is a TV show's format.
const LETTER_RIP_PUZZLES_PER_GAME = 6; // about 10 minutes (Randy, Nov 2026)
const LETTER_RIP_PICK_SECONDS = 15; // was 12; Randy, after the first family game: "pace is VERY fast"
const LETTER_RIP_REVEALS_PER_ROUND = 2; // the room's top 2 correct letters; try 3 if long phrases drag
const LETTER_RIP_LETTER_POINTS = 100; // per time the letter appears, split among its pickers
const LETTER_RIP_POT_START = 1000; // shrinks with how much of the phrase is showing
const LETTER_RIP_POT_MIN = 100;
const LETTER_RIP_REVEAL_MS = 6000; // was 4s; the reveal is when people study the board and think about solving (Randy, Nov 2026)
const LETTER_RIP_ALL_PICKED_MS = 2000; // a beat once everyone's picked, to fix a mis-key (Randy, Nov 2026: 1s was "a bit rushed" once picks could change; matches Trivi-yeah!)
const LETTER_RIP_DONE_MS = 7000; // the solved (or unsolved) board stays up this long

const letterRipLetters = phrase => phrase.replace(/[^A-Z]/g, '');

// The pot holds at full until the first letters drop (Randy, Nov 2026:
// "No one can guess from blank tiles alone"), then shrinks with the share
// of what was still hidden after that first reveal.
function letterRipPot(lr) {
    if (lr.potBase == null) return LETTER_RIP_POT_START;
    const all = letterRipLetters(lr.phrase);
    const hidden = [...all].filter(ch => !lr.revealed.has(ch)).length;
    const pot = Math.round((LETTER_RIP_POT_START * hidden / Math.max(1, lr.potBase)) / 50) * 50;
    return Math.max(LETTER_RIP_POT_MIN, pot);
}

// The board as words of tiles: a letter shows once revealed (or at the end),
// punctuation shows from the start, '' is a hidden tile.
// In The Spotlight a flip shows one square (by its position in the phrase).
function letterRipTiles(lr) {
    const showAll = lr.phase === 'DONE' || lr.phase === 'SPOT_REVEAL';
    const flipped = lr.spot ? lr.spot.flipped : null;
    let at = 0;
    return lr.phrase.split(' ').map(word => {
        const tiles = [...word].map((ch, k) => /[A-Z]/.test(ch) ? (showAll || lr.revealed.has(ch) || (flipped && flipped.has(at + k)) ? ch : '') : ch);
        at += word.length + 1;
        return tiles;
    });
}

async function startLetterRipGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;
    const result = await pool.query('SELECT category, phrase FROM letter_rip_puzzles');
    const all = result.rows.map(r => ({ category: r.category, phrase: String(r.phrase).toUpperCase().trim() }));
    // Puzzles this room hasn't played yet (room memory only); start over once
    // it has played them all.
    room.letterRipPlayed = room.letterRipPlayed || new Set();
    let fresh = all.filter(p => !room.letterRipPlayed.has(p.phrase));
    if (fresh.length < LETTER_RIP_PUZZLES_PER_GAME) { room.letterRipPlayed.clear(); fresh = all; }
    // One puzzle per category, so a game is six different clues.
    const puzzles = [];
    const usedCategories = new Set();
    for (const p of shuffleArray(fresh)) {
        if (puzzles.length >= LETTER_RIP_PUZZLES_PER_GAME) break;
        if (usedCategories.has(p.category)) continue;
        usedCategories.add(p.category);
        puzzles.push(p);
    }
    if (puzzles.length < LETTER_RIP_PUZZLES_PER_GAME) throw new Error(`Letter Rip needs ${LETTER_RIP_PUZZLES_PER_GAME} puzzles from different categories, found ${puzzles.length}.`);
    // The Spotlight's phrase: a long one from a 7th category (no final if none qualifies).
    const longEnough = p => letterRipLetters(p.phrase).length >= SPOTLIGHT_MIN_LETTERS && p.phrase.split(' ').length >= SPOTLIGHT_MIN_WORDS;
    const finalPool = fresh.filter(p => longEnough(p) && !usedCategories.has(p.category));
    const spotlightPuzzle = shuffleArray(finalPool.length ? finalPool : all.filter(p => longEnough(p) && !usedCategories.has(p.category)))[0] || null;
    room.gameState = 'LETTER_RIP_ROUND';
    room.letterRip = { puzzles, index: -1, total: puzzles.length, spotlightPuzzle, spot: null };
    console.log(`[Letter Rip] Room ${roomCode} starting ${puzzles.length} puzzles.`);
    startLetterRipPuzzle(roomCode);
}

function startLetterRipPuzzle(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.letterRip) return;
    const lr = room.letterRip;
    lr.index++;
    if (lr.index >= lr.total) { startSpotlight(roomCode); return; }
    const puzzle = lr.puzzles[lr.index];
    room.letterRipPlayed.add(puzzle.phrase);
    Object.assign(lr, {
        phrase: puzzle.phrase,
        category: puzzle.category,
        revealed: new Set(),
        banks: {},          // name -> { LETTER: times it appears (0 = not in it) }, private
        solveTried: new Set(),
        round: 0,
        picks: {},
        lastPicks: {},      // name -> { letter, count, points } from the last reveal
        lastReveal: [],     // [{ letter, pickers }] the TV just lit
        freeLetter: null,   // a letter shown when no pick hit, so every round moves
        solver: null,
        wrong: null,        // the latest wrong solve, for a short TV note
        potBase: null,      // hidden letters after the first reveal (see letterRipPot)
        phase: 'PICK'
    });
    Object.values(room.players).filter(p => !p.left).forEach(p => { p.questionsFaced = (p.questionsFaced || 0) + 1; });
    startLetterRipPickRound(roomCode);
}

function startLetterRipPickRound(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr) return;
    lr.phase = 'PICK';
    lr.round++;
    lr.picks = {};
    lr.wrong = null;
    room.gameSecondsLeft = LETTER_RIP_PICK_SECONDS;
    if (room.timerInterval) clearInterval(room.timerInterval);
    broadcastLetterRipState(roomCode);
    const puzzleAtStart = lr.index;
    room.timerInterval = setInterval(() => {
        if (room.letterRip !== lr || lr.index !== puzzleAtStart || lr.phase !== 'PICK') { clearInterval(room.timerInterval); room.timerInterval = null; return; }
        room.gameSecondsLeft = Math.max(0, room.gameSecondsLeft - 1);
        broadcastToRoom(roomCode, { type: 'LETTER_RIP_TICK', secondsLeft: room.gameSecondsLeft });
        if (room.gameSecondsLeft <= 0) revealLetterRipRound(roomCode);
    }, 1000);
}

function revealLetterRipRound(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || lr.phase !== 'PICK') return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    room.gameSecondsLeft = null;
    lr.phase = 'REVEAL';
    const letters = letterRipLetters(lr.phrase);
    const occurrences = letter => [...letters].filter(ch => ch === letter).length;
    // Who picked what this round.
    const pickers = {};
    Object.entries(lr.picks).forEach(([name, letter]) => { (pickers[letter] = pickers[letter] || []).push(name); });
    // Points: each correct letter's worth, split among its pickers.
    lr.lastPicks = {};
    Object.entries(pickers).forEach(([letter, names]) => {
        const count = occurrences(letter);
        const share = count ? Math.round(LETTER_RIP_LETTER_POINTS * count / names.length) : 0;
        names.forEach(name => {
            const player = room.players[name];
            (lr.banks[name] = lr.banks[name] || {})[letter] = count;
            lr.lastPicks[name] = { letter, count, points: share };
            if (player && share) player.score += share;
        });
    });
    // The TV lights the room's most-picked correct letters (ties at random).
    const correct = shuffleArray(Object.keys(pickers).filter(l => occurrences(l) && !lr.revealed.has(l)))
        .sort((a, b) => pickers[b].length - pickers[a].length)
        .slice(0, LETTER_RIP_REVEALS_PER_ROUND);
    lr.lastReveal = correct.map(letter => ({ letter, pickers: pickers[letter].length }));
    correct.forEach(l => lr.revealed.add(l));
    // Nobody hit: one hidden letter shows anyway, so every round moves on.
    lr.freeLetter = null;
    if (!correct.length) {
        const hidden = [...new Set(letters)].filter(l => !lr.revealed.has(l));
        if (hidden.length) { lr.freeLetter = shuffleArray(hidden)[0]; lr.revealed.add(lr.freeLetter); }
    }
    if (lr.potBase == null) lr.potBase = [...letters].filter(l => !lr.revealed.has(l)).length;
    broadcastLetterRipState(roomCode);
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
    const allShowing = [...letters].every(l => lr.revealed.has(l));
    const puzzleAtReveal = lr.index;
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.letterRip !== lr || lr.index !== puzzleAtReveal || lr.phase !== 'REVEAL') return;
        if (allShowing) finishLetterRipPuzzle(roomCode, null);
        else startLetterRipPickRound(roomCode);
    }, LETTER_RIP_REVEAL_MS);
}

function finishLetterRipPuzzle(roomCode, solverName) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || lr.phase === 'DONE') return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    room.gameSecondsLeft = null;
    const pot = letterRipPot(lr);
    if (solverName && room.players[solverName]) {
        const solver = room.players[solverName];
        solver.score += pot;
        solver.correctAnswers = (solver.correctAnswers || 0) + 1;
        lr.solver = { name: solverName, emoji: solver.emoji || null, points: pot };
    }
    lr.phase = 'DONE';
    setPhoneRecap(room, {
        label: `Puzzle ${lr.index + 1}`,
        answer: lr.phrase,
        answered: lr.solver ? [lr.solver.name] : [],
        right: lr.solver ? [lr.solver.name] : [],
        best: lr.solver ? { name: lr.solver.name, points: lr.solver.points } : null,
        stat: { kind: 'lr', item: lr.phrase, label: lr.category, total: lr.solver ? lr.solver.points : 0 }
    });
    broadcastLetterRipState(roomCode);
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
    const puzzleAtDone = lr.index;
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.letterRip === lr && lr.index === puzzleAtDone) startLetterRipPuzzle(roomCode);
    }, LETTER_RIP_DONE_MS);
}

// LRPICK <letter> or LRSOLVE <phrase>, from a phone.
function handleLetterRipAction(roomCode, room, playerName, cleanText) {
    const lr = room.letterRip;
    if (lr.spot) return handleSpotlightAction(roomCode, room, playerName, cleanText);
    const pick = /^LRPICK\s+([A-Za-z])$/.exec(cleanText);
    if (pick) {
        const letter = pick[1].toUpperCase();
        if (lr.phase !== 'PICK') return `⚠️ Wait for the next round to pick.`;
        if (lr.revealed.has(letter)) return `⚠️ ${letter} is already on the board.`;
        if (lr.banks[playerName] && letter in lr.banks[playerName]) return `⚠️ You already tried ${letter}.`;
        // A pick can change until the round closes, as answers can in
        // Thinking Pants and Trivi-yeah! (Randy's son, Nov 2026: a second
        // chance for a mis-key, with no confirm step). A change during the
        // all-picked beat restarts the beat.
        const changed = playerName in lr.picks;
        if (changed && lr.picks[playerName] === letter) return `Picked ${letter}.`;
        lr.picks[playerName] = letter;
        if (!changed) broadcastToRoom(roomCode, { type: 'ANSWER_SUBMITTED', playerName });
        broadcastLetterRipState(roomCode);
        checkLetterRipAllPicked(roomCode);
        return changed ? `Changed to ${letter}.` : `Picked ${letter}.`;
    }
    const solve = /^LRSOLVE\s+(.+)$/s.exec(cleanText);
    if (solve) {
        if (lr.phase === 'DONE') return `⚠️ This puzzle is over.`;
        if (lr.solveTried.has(playerName)) return `⚠️ You've had your one try on this puzzle.`;
        lr.solveTried.add(playerName);
        // Only capitals, spaces and punctuation are ignored; spelling must be exact.
        const guess = solve[1].toUpperCase().replace(/[^A-Z]/g, '');
        if (guess && guess === letterRipLetters(lr.phrase)) {
            finishLetterRipPuzzle(roomCode, playerName);
            return `Solved! +${room.letterRip.solver ? room.letterRip.solver.points : 0}`;
        }
        const pot = letterRipPot(lr);
        const player = room.players[playerName];
        const lost = player ? Math.min(player.score, pot) : 0;
        if (player) player.score -= lost;
        lr.wrong = { name: playerName, emoji: player ? player.emoji || null : null };
        broadcastLetterRipState(roomCode);
        broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
        return lost ? `⚠️ Not it. -${lost} points. Keep picking letters.` : `⚠️ Not it. Keep picking letters.`;
    }
    return `⚠️ That action isn't available right now.`;
}

// Everyone still here has picked (after a pick, or someone leaving): reveal
// after a short beat instead of waiting out the clock.
function checkLetterRipAllPicked(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || lr.phase !== 'PICK') return;
    const active = Object.values(room.players).filter(p => !p.left);
    if (active.length && active.every(p => p.name in lr.picks)) {
        if (room.revealTimeout) clearTimeout(room.revealTimeout);
        room.revealTimeout = setTimeout(() => { room.revealTimeout = null; revealLetterRipRound(roomCode); }, LETTER_RIP_ALL_PICKED_MS);
    }
}

// ---------- The Spotlight: Letter Rip's wager final (Randy, Nov 2026) ----------
// A 7th puzzle after the six. Everyone wagers, then each tap round everyone
// taps a hidden tile on their phone and their avatar jumps onto it on the TV
// (tap, not drag: phones poll, and a tap reaches the TV at once). Every
// spotlighted tile flips, up to 3 a round (in a big room the most popular
// 3; ties at random), so 2-3 players each get their own pick and a crowd has
// to agree. A flip shows that one square, not every copy of the letter.
// Lock in a solve whenever you like; the earlier, the more it pays. Answers
// stay secret until the results, which run lowest score first.
const SPOTLIGHT_WAGER_MS = 30000; // backstop, like the Final Wager's; ends early once everyone wagers
const SPOTLIGHT_TAP_SECONDS = 10;
const SPOTLIGHT_ROUNDS = 4;
const SPOTLIGHT_MAX_FLIPS = 3; // per round
const SPOTLIGHT_FLIP_MS = 3000;
const SPOTLIGHT_ALL_PLACED_MS = 1000; // a short beat once everyone has a tile lit (was 2s, a beat to move; taps now lock)
const SPOTLIGHT_LAST_SECONDS = 45; // last call to lock in after the final flip (was 10, then 25; Thanksgiving 2026: +20 to type and think)
const SPOTLIGHT_RESULT_MS = 2500; // per player in the results
// Right pays wager x this, by flips already done: before any 2x, after one 1.5x, then 1x.
const SPOTLIGHT_PAYOUT = [2, 1.5, 1];
// The final's phrase is long enough that 4 rounds of flips can't give it away.
const SPOTLIGHT_MIN_LETTERS = 14, SPOTLIGHT_MIN_WORDS = 3;

const spotlightPays = flips => SPOTLIGHT_PAYOUT[Math.min(flips, SPOTLIGHT_PAYOUT.length - 1)];

// Randy, Nov 2026: a player at 0 shouldn't sit out, and a flat stake isn't
// fair, so everyone may wager up to their own score or the room's floor --
// half the average score, to the nearest hundred, at least 100 -- whichever
// is bigger. A wrong answer never takes anyone below 0.
function spotlightFloor(room) {
    const active = Object.values(room.players).filter(p => !p.left);
    const avg = active.length ? active.reduce((s, p) => s + (p.score || 0), 0) / active.length : 0;
    return Math.max(100, Math.round(avg / 2 / 100) * 100);
}

function startSpotlight(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || !lr.spotlightPuzzle) { endGame(roomCode); return; }
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    room.letterRipPlayed.add(lr.spotlightPuzzle.phrase);
    const floor = spotlightFloor(room);
    const startScores = {};
    Object.values(room.players).filter(p => !p.left).forEach(p => { startScores[p.name] = p.score || 0; });
    Object.assign(lr, {
        phrase: lr.spotlightPuzzle.phrase,
        category: lr.spotlightPuzzle.category,
        revealed: new Set(),
        solver: null,
        wrong: null,
        picks: {},
        lastPicks: {},
        lastReveal: [],
        freeLetter: null,
        solveTried: new Set(),
        round: 0,
        phase: 'SPOT_WAGER',
        spot: {
            floor,
            startScores,
            wagers: {},
            spots: {},          // name -> tile index (a position in the phrase)
            flipped: new Set(), // tile indexes showing
            flips: 0,           // flip rounds done (sets the payout)
            lastFlipped: [],
            answers: {},        // name -> { text, pays } -- secret until the results
            drafts: {},         // name -> what they've typed so far (counts if time runs out)
            results: [],
            resultIndex: -1
        }
    });
    room.gameSecondsLeft = null;
    console.log(`[Letter Rip] Room ${roomCode}: The Spotlight (floor ${floor}).`);
    broadcastLetterRipState(roomCode);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        Object.values(room.players).filter(p => !p.left).forEach(p => { if (!(p.name in lr.spot.wagers)) lr.spot.wagers[p.name] = 0; });
        startSpotlightTapRound(roomCode);
    }, SPOTLIGHT_WAGER_MS);
}

const spotlightMaxWager = (lr, name, player) => Math.max(lr.spot.startScores[name] ?? (player ? player.score : 0), lr.spot.floor);

function startSpotlightTapRound(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || !lr.spot || !['SPOT_WAGER', 'SPOT_FLIP'].includes(lr.phase)) return;
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    lr.phase = 'SPOT_TAP';
    lr.round++;
    lr.spot.spots = {};
    lr.spot.lastFlipped = [];
    room.gameSecondsLeft = SPOTLIGHT_TAP_SECONDS;
    broadcastLetterRipState(roomCode);
    if (room.timerInterval) clearInterval(room.timerInterval);
    const roundAtStart = lr.round;
    room.timerInterval = setInterval(() => {
        if (room.letterRip !== lr || lr.phase !== 'SPOT_TAP' || lr.round !== roundAtStart) { clearInterval(room.timerInterval); room.timerInterval = null; return; }
        room.gameSecondsLeft = Math.max(0, room.gameSecondsLeft - 1);
        broadcastToRoom(roomCode, { type: 'LETTER_RIP_TICK', secondsLeft: room.gameSecondsLeft });
        if (room.gameSecondsLeft <= 0) flipSpotlightRound(roomCode);
    }, 1000);
}

function flipSpotlightRound(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || lr.phase !== 'SPOT_TAP') return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    room.gameSecondsLeft = null;
    const counts = {};
    Object.values(lr.spot.spots).forEach(i => { if (!lr.spot.flipped.has(i)) counts[i] = (counts[i] || 0) + 1; });
    let flip = shuffleArray(Object.keys(counts)).sort((a, b) => counts[b] - counts[a]).slice(0, SPOTLIGHT_MAX_FLIPS).map(Number);
    // Nobody tapped: one hidden tile flips anyway, so every round moves (like the free letter).
    if (!flip.length) {
        const hidden = [...lr.phrase].map((ch, i) => i).filter(i => /[A-Z]/.test(lr.phrase[i]) && !lr.spot.flipped.has(i));
        if (hidden.length) flip = [shuffleArray(hidden)[0]];
    }
    flip.forEach(i => lr.spot.flipped.add(i));
    lr.spot.lastFlipped = flip;
    lr.spot.flips++;
    lr.phase = 'SPOT_FLIP';
    broadcastLetterRipState(roomCode);
    const hiddenLeft = [...lr.phrase].some((ch, i) => /[A-Z]/.test(ch) && !lr.spot.flipped.has(i));
    const roundAtFlip = lr.round;
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.letterRip !== lr || lr.phase !== 'SPOT_FLIP' || lr.round !== roundAtFlip) return;
        if (lr.round >= SPOTLIGHT_ROUNDS || !hiddenLeft) startSpotlightLastCall(roomCode);
        else startSpotlightTapRound(roomCode);
    }, SPOTLIGHT_FLIP_MS);
}

function startSpotlightLastCall(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || !lr.spot || lr.phase === 'SPOT_LAST' || lr.phase === 'SPOT_REVEAL') return;
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    lr.phase = 'SPOT_LAST';
    lr.spot.spots = {};
    room.gameSecondsLeft = SPOTLIGHT_LAST_SECONDS;
    broadcastLetterRipState(roomCode);
    if (checkSpotlightAllLocked(roomCode)) return;
    if (room.timerInterval) clearInterval(room.timerInterval);
    room.timerInterval = setInterval(() => {
        if (room.letterRip !== lr || lr.phase !== 'SPOT_LAST') { clearInterval(room.timerInterval); room.timerInterval = null; return; }
        room.gameSecondsLeft = Math.max(0, room.gameSecondsLeft - 1);
        broadcastToRoom(roomCode, { type: 'LETTER_RIP_TICK', secondsLeft: room.gameSecondsLeft });
        if (room.gameSecondsLeft <= 0) revealSpotlight(roomCode);
    }, 1000);
}

// Last call ends as soon as everyone still here has locked in.
function checkSpotlightAllLocked(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || lr.phase !== 'SPOT_LAST') return false;
    const active = Object.values(room.players).filter(p => !p.left);
    if (active.length && active.every(p => p.name in lr.spot.answers)) { revealSpotlight(roomCode); return true; }
    return false;
}

// A tap round ends early (after a short beat to move) once everyone who
// hasn't locked in has a spotlight down.
function checkSpotlightAllPlaced(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || lr.phase !== 'SPOT_TAP') return;
    const waiting = Object.values(room.players).filter(p => !p.left && !(p.name in lr.spot.answers));
    // Everyone has locked in: nothing left to play for, straight to the results.
    if (!waiting.length) { revealSpotlight(roomCode); return; }
    if (waiting.length && waiting.every(p => p.name in lr.spot.spots) && !room.revealTimeout) {
        room.revealTimeout = setTimeout(() => { room.revealTimeout = null; flipSpotlightRound(roomCode); }, SPOTLIGHT_ALL_PLACED_MS);
    }
}

function revealSpotlight(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || !lr.spot || lr.phase === 'SPOT_REVEAL') return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    room.gameSecondsLeft = null;
    lr.phase = 'SPOT_REVEAL';
    const target = letterRipLetters(lr.phrase);
    // Typed but never locked in when the clock ran out (Randy, Nov 2026:
    // answers seemed to get dropped): what's in the box counts, at 1x.
    Object.entries(lr.spot.drafts).forEach(([name, text]) => {
        const p = room.players[name];
        if (p && !p.left && !(name in lr.spot.answers) && text.replace(/[^A-Za-z]/g, '')) lr.spot.answers[name] = { text, pays: 1 };
    });
    // Lowest score first, so the leader is revealed last (Randy: "always fun that way").
    const players = Object.values(room.players).filter(p => !p.left && ((lr.spot.wagers[p.name] || 0) > 0 || p.name in lr.spot.answers))
        .sort((a, b) => (a.score || 0) - (b.score || 0) || a.name.localeCompare(b.name));
    lr.spot.results = players.map(p => {
        const ans = lr.spot.answers[p.name] || null;
        const wager = lr.spot.wagers[p.name] || 0;
        const right = !!ans && ans.text.toUpperCase().replace(/[^A-Z]/g, '') === target;
        const delta = right ? Math.round(wager * ans.pays) : -Math.min(wager, p.score || 0);
        return { name: p.name, emoji: p.emoji || null, answer: ans ? ans.text.toUpperCase() : null, wager, pays: ans ? ans.pays : null, right, delta, shown: false };
    });
    lr.spot.resultIndex = -1;
    setPhoneRecap(room, {
        label: 'The Spotlight',
        answer: lr.phrase,
        answered: lr.spot.results.filter(r => r.answer).map(r => r.name),
        right: lr.spot.results.filter(r => r.right).map(r => r.name),
        best: null,
        stat: { kind: 'lr', item: lr.phrase, label: lr.category }
    });
    stepSpotlightResults(roomCode);
}

function stepSpotlightResults(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || lr.phase !== 'SPOT_REVEAL') return;
    const spot = lr.spot;
    if (spot.resultIndex >= spot.results.length - 1) {
        room.revealTimeout = setTimeout(() => { room.revealTimeout = null; if (room.letterRip === lr) endGame(roomCode); }, SPOTLIGHT_RESULT_MS * 2);
        return;
    }
    spot.resultIndex++;
    const r = spot.results[spot.resultIndex];
    r.shown = true;
    const player = room.players[r.name];
    if (player) {
        player.score = Math.max(0, (player.score || 0) + r.delta);
        if (r.right) player.correctAnswers = (player.correctAnswers || 0) + 1;
    }
    broadcastLetterRipState(roomCode);
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
    room.revealTimeout = setTimeout(() => { room.revealTimeout = null; stepSpotlightResults(roomCode); }, SPOTLIGHT_RESULT_MS);
}

// LRWAGER <n>, LRSPOT <tile>, LRSOLVE <phrase> during The Spotlight.
function handleSpotlightAction(roomCode, room, playerName, cleanText) {
    const lr = room.letterRip;
    const spot = lr.spot;
    const player = room.players[playerName];
    const wager = /^LRWAGER\s+(\d+)$/.exec(cleanText);
    if (wager) {
        if (lr.phase !== 'SPOT_WAGER') return `⚠️ Wagers are closed.`;
        if (playerName in spot.wagers) return `⚠️ Your wager is already in.`;
        const max = spotlightMaxWager(lr, playerName, player);
        const amount = Number(wager[1]);
        if (amount > max) return `⚠️ The most you can wager is ${max.toLocaleString('en-US')}.`;
        spot.wagers[playerName] = amount;
        broadcastToRoom(roomCode, { type: 'ANSWER_SUBMITTED', playerName });
        broadcastLetterRipState(roomCode);
        const active = Object.values(room.players).filter(p => !p.left);
        if (active.every(p => p.name in spot.wagers)) startSpotlightTapRound(roomCode);
        return `Wager locked: ${amount.toLocaleString('en-US')}.`;
    }
    const draft = /^LRDRAFT\s?(.*)$/s.exec(cleanText);
    if (draft) {
        if (['SPOT_TAP', 'SPOT_FLIP', 'SPOT_LAST'].includes(lr.phase) && !(playerName in spot.answers)) spot.drafts[playerName] = draft[1].slice(0, 80);
        return 'ok';
    }
    const tap = /^LRSPOT\s+(\d+)$/.exec(cleanText);
    if (tap) {
        if (lr.phase !== 'SPOT_TAP') return `⚠️ Wait for the next round.`;
        const i = Number(tap[1]);
        // One tap a round, and it locks (Randy, Nov 2026: with moving allowed,
        // "everyone is just spamming tiles").
        if (playerName in spot.spots) return `⚠️ Your tile is already lit this round.`;
        if (!/[A-Z]/.test(lr.phrase[i] || '') || spot.flipped.has(i)) return `⚠️ Pick a hidden tile.`;
        spot.spots[playerName] = i;
        broadcastLetterRipState(roomCode);
        checkSpotlightAllPlaced(roomCode);
        return `Spotlight on.`;
    }
    const solve = /^LRSOLVE\s+(.+)$/s.exec(cleanText);
    if (solve) {
        if (!['SPOT_TAP', 'SPOT_FLIP', 'SPOT_LAST'].includes(lr.phase)) return `⚠️ Not yet.`;
        if (playerName in spot.answers) return `⚠️ You've locked in already.`;
        if (!solve[1].replace(/[^A-Za-z]/g, '')) return `⚠️ Type the phrase first.`;
        const pays = spotlightPays(spot.flips);
        spot.answers[playerName] = { text: solve[1].trim(), pays };
        broadcastToRoom(roomCode, { type: 'ANSWER_SUBMITTED', playerName });
        broadcastLetterRipState(roomCode);
        if (lr.phase === 'SPOT_LAST') checkSpotlightAllLocked(roomCode);
        else checkSpotlightAllPlaced(roomCode);
        return `Locked in. Right pays ${pays}x.`;
    }
    return `⚠️ That action isn't available right now.`;
}

// Someone left mid-Spotlight: don't wait on them.
function checkSpotlightAfterLeave(roomCode) {
    const room = activeRooms[roomCode];
    const lr = room && room.letterRip;
    if (!lr || !lr.spot) return;
    const active = Object.values(room.players).filter(p => !p.left);
    if (lr.phase === 'SPOT_WAGER' && active.length && active.every(p => p.name in lr.spot.wagers)) startSpotlightTapRound(roomCode);
    else if (lr.phase === 'SPOT_TAP') checkSpotlightAllPlaced(roomCode);
    else if (lr.phase === 'SPOT_LAST') checkSpotlightAllLocked(roomCode);
}

// What the TV shows: the board, never a hidden letter or anyone's pick.
export function letterRipTvState(room) {
    const lr = room.letterRip;
    if (!lr) return null;
    const active = Object.values(room.players).filter(p => !p.left);
    return {
        type: 'LETTER_RIP_STATE',
        puzzle: lr.index + 1,
        total: lr.total,
        category: lr.category,
        tiles: letterRipTiles(lr),
        lrPhase: lr.phase,
        round: lr.round,
        pot: letterRipPot(lr),
        secondsLeft: lr.phase === 'PICK' ? room.gameSecondsLeft : null,
        pickedCount: Object.keys(lr.picks).length,
        playerCount: active.length,
        lastReveal: lr.phase === 'REVEAL' ? lr.lastReveal : [],
        freeLetter: lr.phase === 'REVEAL' ? lr.freeLetter : null,
        solver: lr.solver,
        wrong: lr.wrong,
        spotlight: lr.spot ? spotlightTvState(room, lr) : null
    };
}

// The Spotlight's public side: who's on which tile (taps are public, that's
// the point), how many wagered or locked in, the payout now, and the results
// shown so far. Never anyone's wager or answer before their result.
function spotlightTvState(room, lr) {
    const spot = lr.spot;
    const active = Object.values(room.players).filter(p => !p.left);
    return {
        floor: spot.floor,
        round: lr.round,
        rounds: SPOTLIGHT_ROUNDS,
        pays: spotlightPays(spot.flips),
        wageredCount: Object.keys(spot.wagers).filter(n => active.some(p => p.name === n)).length,
        lockedCount: Object.keys(spot.answers).filter(n => active.some(p => p.name === n)).length,
        spots: Object.entries(spot.spots).map(([name, tile]) => ({ name, emoji: room.players[name] ? room.players[name].emoji || null : null, tile })),
        lastFlipped: lr.phase === 'SPOT_FLIP' ? spot.lastFlipped : [],
        results: spot.results.filter(r => r.shown).map(({ shown, ...r }) => r),
        resultsTotal: spot.results.length
    };
}

function broadcastLetterRipState(roomCode) {
    const room = activeRooms[roomCode];
    if (room && room.letterRip) broadcastToRoom(roomCode, letterRipTvState(room));
}

// What one phone sees: the public board plus that player's private letters.
export function letterRipStatusFor(room, playerName) {
    const lr = room.letterRip;
    if (!lr) return null;
    const pub = letterRipTvState(room);
    return {
        ...pub,
        type: undefined,
        revealed: [...lr.revealed],
        bank: lr.banks[playerName] || {},
        myPick: lr.picks[playerName] || null,
        myLastPick: lr.phase === 'REVEAL' ? (lr.lastPicks[playerName] || null) : null,
        canSolve: lr.spot
            ? ['SPOT_TAP', 'SPOT_FLIP', 'SPOT_LAST'].includes(lr.phase) && !(playerName in lr.spot.answers)
            : lr.phase !== 'DONE' && !lr.solveTried.has(playerName),
        triedSolve: lr.solveTried.has(playerName),
        phrase: lr.phase === 'DONE' || lr.phase === 'SPOT_REVEAL' ? lr.phrase : null,
        mySpotlight: lr.spot ? {
            maxWager: spotlightMaxWager(lr, playerName, room.players[playerName]),
            wager: playerName in lr.spot.wagers ? lr.spot.wagers[playerName] : null,
            spot: playerName in lr.spot.spots ? lr.spot.spots[playerName] : null,
            answer: lr.spot.answers[playerName] ? lr.spot.answers[playerName].text.toUpperCase() : null,
            answerPays: lr.spot.answers[playerName] ? lr.spot.answers[playerName].pays : null,
            result: (lr.spot.results.find(r => r.name === playerName && r.shown) || null)
        } : null
    };
}

// ==========================================
// MEDIUM RARE (Randy, Dec 2026): right, and rare
// ==========================================
// "Name a country that borders Germany": eight answers on the TV and every
// phone, five right and three wrong, and everyone taps one at once. A right
// answer is worth 1,000 points split among everyone who picked it, so the
// one only you knew pays the most. A wrong answer costs the same way (-1,000
// split among its pickers): the rarer, the riskier (Randy: "I like punishing
// wrong answers. It keeps us honest. If you want to just play trivia, we
// have Trivi-yeah!"). Falling for a trap with half the room costs a little;
// falling alone costs a lot. No answer scores 0. Scores can go below zero,
// like a Thinking Pants Doubler. 12 rounds, 4 easy, 4 medium, 4 hard.
// 8 answers (5 right, 3 wrong), not 12: it reads on the TV and a phone, and
// three good traps a question keeps the writing honest (Randy, Dec 2026).
const MEDIUM_RARE_POT = 1000;
const MEDIUM_RARE_PICK_SECONDS = 30; // a backstop: the round ends once everyone has picked (Randy)
const MEDIUM_RARE_ALL_IN_MS = 1000;  // the beat after the last pick
const MEDIUM_RARE_REVEAL_MS = 8000;  // the wrong ones drop away, then who found what

async function startMediumRareGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;
    const all = await loadMediumRareQuestions();
    // Questions this room hasn't played first (room memory only); start over
    // once a difficulty runs dry.
    room.mediumRareSeen = room.mediumRareSeen || new Set();
    const rounds = [];
    for (const tier of [1, 2, 3]) {
        const need = MEDIUM_RARE_TIERS.filter(t => t === tier).length;
        const pool_ = all.filter(q => q.difficulty === tier);
        let fresh = pool_.filter(q => !room.mediumRareSeen.has(q.id));
        if (fresh.length < need) { pool_.forEach(q => room.mediumRareSeen.delete(q.id)); fresh = pool_; }
        if (fresh.length < need) throw new Error(`Medium Rare needs ${need} questions at difficulty ${tier}, found ${fresh.length}.`);
        rounds.push(...shuffleArray(fresh).slice(0, need));
    }
    room.gameState = 'MEDIUM_RARE_ROUND';
    room.mediumRare = { rounds, index: -1, total: rounds.length, phase: 'PICK', picks: {}, choices: [], reveal: null };
    console.log(`[Medium Rare] Room ${roomCode} starting ${rounds.length} rounds.`);
    startMediumRareRound(roomCode);
}

function startMediumRareRound(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.mediumRare) return;
    const mr = room.mediumRare;
    mr.index++;
    if (mr.index >= mr.total) { endGame(roomCode); return; }
    const q = mr.rounds[mr.index];
    room.mediumRareSeen.add(q.id);
    mr.question = q;
    mr.choices = shuffleArray([...q.right.map(text => ({ text, right: true })), ...q.wrong.map(text => ({ text, right: false }))]);
    mr.picks = {};
    mr.reveal = null;
    mr.phase = 'PICK';
    Object.values(room.players).filter(p => !p.left).forEach(p => { p.questionsFaced = (p.questionsFaced || 0) + 1; });
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    room.gameSecondsLeft = MEDIUM_RARE_PICK_SECONDS;
    broadcastMediumRareState(roomCode);
    room.timerInterval = setInterval(() => {
        room.gameSecondsLeft--;
        if (room.gameSecondsLeft > 0) broadcastToRoom(roomCode, { type: 'MEDIUM_RARE_TICK', secondsLeft: room.gameSecondsLeft });
        else revealMediumRareRound(roomCode);
    }, 1000);
}

// MRPICK <n>, from a phone: one tap, locked in.
function handleMediumRareAction(roomCode, room, playerName, cleanText) {
    const mr = room.mediumRare;
    const m = /^MRPICK\s+(\d+)$/.exec(cleanText);
    if (!m) return null;
    if (mr.phase !== 'PICK') return `⚠️ Wait for the next question.`;
    const i = Number(m[1]);
    if (!mr.choices[i]) return `⚠️ That answer isn't on the board.`;
    if (playerName in mr.picks) return `You're locked in.`;
    mr.picks[playerName] = i;
    broadcastToRoom(roomCode, { type: 'ANSWER_SUBMITTED', playerName });
    broadcastMediumRareState(roomCode);
    checkMediumRareAllPicked(roomCode);
    return `Locked in: ${mr.choices[i].text}.`;
}

function checkMediumRareAllPicked(roomCode) {
    const room = activeRooms[roomCode];
    const mr = room && room.mediumRare;
    if (!mr || mr.phase !== 'PICK' || mr.allInTimer) return;
    const active = Object.values(room.players).filter(p => !p.left);
    if (!active.length || !active.every(p => p.name in mr.picks)) return;
    mr.allInTimer = setTimeout(() => { mr.allInTimer = null; revealMediumRareRound(roomCode); }, MEDIUM_RARE_ALL_IN_MS);
}

function revealMediumRareRound(roomCode) {
    const room = activeRooms[roomCode];
    const mr = room && room.mediumRare;
    if (!mr || mr.phase !== 'PICK') return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (mr.allInTimer) { clearTimeout(mr.allInTimer); mr.allInTimer = null; }
    mr.phase = 'REVEAL';
    room.gameSecondsLeft = 0;
    // Who picked what, and each answer's share of the pot (+ right, - wrong).
    const pickers = mr.choices.map(() => []);
    Object.entries(mr.picks).forEach(([name, i]) => { if (room.players[name]) pickers[i].push(name); });
    const points = {};
    mr.choices.forEach((c, i) => {
        if (!pickers[i].length) return;
        const share = Math.round(MEDIUM_RARE_POT / pickers[i].length);
        pickers[i].forEach(name => {
            const p = room.players[name];
            points[name] = c.right ? share : -share;
            p.score = (p.score || 0) + points[name];
            if (c.right) p.correctAnswers = (p.correctAnswers || 0) + 1;
        });
    });
    // The lone finds: a right answer only one person picked.
    const loneFinds = mr.choices.map((c, i) => c.right && pickers[i].length === 1 ? { name: pickers[i][0], text: c.text } : null).filter(Boolean);
    mr.reveal = {
        choices: mr.choices.map((c, i) => ({
            text: c.text, right: c.right, count: pickers[i].length,
            points: pickers[i].length ? (c.right ? 1 : -1) * Math.round(MEDIUM_RARE_POT / pickers[i].length) : null,
            pickers: pickers[i].map(name => ({ name, emoji: room.players[name].emoji || null }))
        })),
        points,
        loneFinds
    };
    const answered = Object.keys(mr.picks);
    setPhoneRecap(room, {
        label: `Question ${mr.index + 1} · ${mr.question.topic}`,
        answer: mr.question.right.join(' · '),
        answered,
        right: answered.filter(name => mr.choices[mr.picks[name]].right),
        best: loneFinds.length ? { name: loneFinds[0].name, points: MEDIUM_RARE_POT } : null,
        stat: { kind: 'mr', item: mr.question.id, label: mr.question.question }
    });
    // Each of the 8 answers: how often it's picked, and whether it's right
    // (a trap nobody falls for, or a right answer everyone finds, shows up).
    mr.choices.forEach((c, i) => recordStat('mrpick', `${mr.question.id}|${c.text}`, {
        label: c.right ? 'right' : 'wrong', plays: 1, answers: pickers[i].length, hits: c.right ? pickers[i].length : 0
    }));
    broadcastMediumRareState(roomCode);
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
    room.revealTimeout = setTimeout(() => { room.revealTimeout = null; startMediumRareRound(roomCode); }, MEDIUM_RARE_REVEAL_MS);
}

// What the TV shows: the question and the eight answers; which are right,
// and who picked what, only at the reveal.
export function mediumRareTvState(room) {
    const mr = room.mediumRare;
    if (!mr || !mr.question) return null;
    const active = Object.values(room.players).filter(p => !p.left);
    const reveal = mr.phase === 'REVEAL' ? mr.reveal : null;
    return {
        type: 'MEDIUM_RARE_STATE',
        round: mr.index + 1,
        total: mr.total,
        topic: mr.question.topic,
        question: mr.question.question,
        mrPhase: mr.phase,
        choices: reveal ? reveal.choices : mr.choices.map(c => ({ text: c.text })),
        loneFinds: reveal ? reveal.loneFinds : [],
        pickedCount: Object.keys(mr.picks).filter(n => active.some(p => p.name === n)).length,
        playerCount: active.length,
        secondsLeft: mr.phase === 'PICK' ? room.gameSecondsLeft : null
    };
}

function broadcastMediumRareState(roomCode) {
    const room = activeRooms[roomCode];
    if (room && room.mediumRare) broadcastToRoom(roomCode, mediumRareTvState(room));
}

// What one phone sees: the board, its own pick, and its own points at the reveal.
export function mediumRareStatusFor(room, playerName) {
    const mr = room.mediumRare;
    if (!mr || !mr.question) return null;
    const pub = mediumRareTvState(room);
    return {
        ...pub,
        type: undefined,
        // Phones don't need everyone's names on every answer.
        choices: pub.choices.map(({ pickers, ...c }) => c),
        myPick: playerName in mr.picks ? mr.picks[playerName] : null,
        myPoints: mr.phase === 'REVEAL' && mr.reveal && playerName in mr.reveal.points ? mr.reveal.points[playerName] : null
    };
}

// ==========================================
// DOUBLE TAKE (Randy, Nov 2026): spot the difference, everyone at once
// ==========================================
// The TV shows the original and the altered photo side by side; each phone
// shows only the altered one and taps where it differs. First finder locks a
// spot (circled everywhere); tapping it again is "late, not wrong". A miss
// costs a little and dims that phone for 2 seconds. The clock is a points pot
// that drains over the round; if all 5 are found, what's left is split evenly
// among everyone who found one. Photos and their boxes come from
// /admin/double-take (double_take.sql); only pairs marked Ready are played.
// Numbers: Randy's yes to Claude's first guesses (Nov 22 2026), to be tuned
// in play.
const DOUBLE_TAKE_MAX_PHOTOS = 6; // a game plays whatever's Ready, up to 6 (Randy: test with 2 or 3)
const DOUBLE_TAKE_FIND_POINTS = 100;
const DOUBLE_TAKE_MISS_POINTS = 25; // never below 0
// The pot grows with the room (Randy, Nov 23 2026, after the first real
// game): 500 for up to 3 players, +100 for each one after, but no more than
// 700, since only 5 people can ever share it (there are 5 spots). Set once
// when each photo starts, so someone joining mid-photo can hunt and share,
// but changes the pot from the next photo on.
const DOUBLE_TAKE_POT_START = 500;
const DOUBLE_TAKE_POT_PER_PLAYER = 100;
const DOUBLE_TAKE_POT_FREE_PLAYERS = 3;
const DOUBLE_TAKE_POT_MAX = 700;
const DOUBLE_TAKE_ROUND_SECONDS = 90; // ends early once all 5 are found
const DOUBLE_TAKE_LOCKOUT_MS = 2000; // a miss dims that phone this long
const DOUBLE_TAKE_MUSCLE_FINDS = 3; // 3 of one photo's 5 earns the muscle badge...
const DOUBLE_TAKE_MUSCLE_BONUS = 100; // ...and this bonus
const DOUBLE_TAKE_LOST_MISSES = 2; // 2+ misses on one photo: Lost in Space (just for laughs)
// A box fits the change itself; a tap counts this far outside it (photo
// pixels, 1600 wide), since a finger on a phone isn't a mouse pointer.
const DOUBLE_TAKE_HIT_PAD = 30;
const DOUBLE_TAKE_DONE_MS = 7000; // all five circled, who found what
const DOUBLE_TAKE_INTRO_MS = 3000; // "Photo 2 of 6" before the clock starts
// The cheeky line on a missed tap, in turn (Randy, Nov 2026).
const DOUBLE_TAKE_MISS_LINES = [
    'Nope. Look again.',
    'Nice try. Not there.',
    'Your eyes deceive you.',
    'Close? Maybe. Right? No.',
    'That one\'s just a photo.',
    'Squint harder.'
];

async function startDoubleTakeGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;
    const result = await pool.query('SELECT name, spots FROM double_take_photos WHERE ready ORDER BY name');
    const onDisk = new Set(listPhotoPairs().pairs);
    // Only pairs whose files are here (a pair deleted on GitHub after it was
    // marked Ready is skipped) and that have at least one spot.
    const all = result.rows
        .filter(r => onDisk.has(r.name) && Array.isArray(r.spots) && r.spots.length)
        .map(r => ({ name: r.name, spots: r.spots }));
    if (!all.length) throw new Error('No Double Take photos are marked Ready.');
    // Photos this room hasn't played yet first, then the rest.
    room.doubleTakePlayed = room.doubleTakePlayed || new Set();
    const fresh = shuffleArray(all.filter(p => !room.doubleTakePlayed.has(p.name)));
    const seen = shuffleArray(all.filter(p => room.doubleTakePlayed.has(p.name)));
    const photos = [...fresh, ...seen].slice(0, DOUBLE_TAKE_MAX_PHOTOS);
    if (!fresh.length) room.doubleTakePlayed.clear();
    room.gameState = 'DOUBLE_TAKE_ROUND';
    room.doubleTake = { photos, index: -1, total: photos.length, missLine: 0 };
    console.log(`[Double Take] Room ${roomCode} starting ${photos.length} photo${photos.length === 1 ? '' : 's'}.`);
    startDoubleTakePhoto(roomCode);
}

function startDoubleTakePhoto(roomCode) {
    const room = activeRooms[roomCode];
    const dt = room && room.doubleTake;
    if (!dt) return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    dt.index++;
    if (dt.index >= dt.total) { endGame(roomCode); return; }
    const photo = dt.photos[dt.index];
    room.doubleTakePlayed.add(photo.name);
    Object.assign(dt, {
        name: photo.name,
        spots: photo.spots.map(s => ({ x: s.x, y: s.y, w: s.w, h: s.h, by: null })),
        finds: {},      // name -> spots found on this photo
        misses: {},     // name -> missed taps on this photo
        lockedUntil: {},
        lastTaps: {},   // name -> { x, y, hit } the phone draws its marker from
        split: null,    // the leftover pot's split, once all are found
        potStart: Math.min(DOUBLE_TAKE_POT_MAX, DOUBLE_TAKE_POT_START + DOUBLE_TAKE_POT_PER_PLAYER
            * Math.max(0, Object.values(room.players).filter(p => !p.left).length - DOUBLE_TAKE_POT_FREE_PLAYERS)),
        phase: 'INTRO'
    });
    room.gameSecondsLeft = DOUBLE_TAKE_ROUND_SECONDS;
    // Each difference is something you could have found (the Info page's "x of y").
    Object.values(room.players).filter(p => !p.left).forEach(p => { p.questionsFaced = (p.questionsFaced || 0) + photo.spots.length; });
    broadcastDoubleTakeState(roomCode);
    const photoAtStart = dt.index;
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.doubleTake !== dt || dt.index !== photoAtStart) return;
        dt.phase = 'HUNT';
        broadcastDoubleTakeState(roomCode);
        room.timerInterval = setInterval(() => {
            if (room.doubleTake !== dt || dt.index !== photoAtStart || dt.phase !== 'HUNT') { clearInterval(room.timerInterval); room.timerInterval = null; return; }
            room.gameSecondsLeft = Math.max(0, room.gameSecondsLeft - 1);
            broadcastToRoom(roomCode, { type: 'DOUBLE_TAKE_TICK', secondsLeft: room.gameSecondsLeft, pot: doubleTakePot(room) });
            if (room.gameSecondsLeft <= 0) finishDoubleTakePhoto(roomCode);
        }, 1000);
    }, DOUBLE_TAKE_INTRO_MS);
}

// The pot drains evenly with the clock, in steps of 10.
function doubleTakePot(room) {
    const left = Math.max(0, room.gameSecondsLeft || 0);
    const start = (room.doubleTake && room.doubleTake.potStart) || DOUBLE_TAKE_POT_START;
    return Math.round(start * left / DOUBLE_TAKE_ROUND_SECONDS / 10) * 10;
}

function finishDoubleTakePhoto(roomCode) {
    const room = activeRooms[roomCode];
    const dt = room && room.doubleTake;
    if (!dt || dt.phase !== 'HUNT') return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    const allFound = dt.spots.every(s => s.by);
    // All five found: what's left of the pot is split evenly among everyone
    // who found at least one (Claude's suggestion; Randy undecided, so it's
    // easy to change here).
    if (allFound) {
        const finders = Object.keys(dt.finds).filter(n => dt.finds[n] > 0 && room.players[n] && !room.players[n].left);
        const pot = doubleTakePot(room);
        const share = finders.length ? Math.floor(pot / finders.length / 10) * 10 : 0;
        if (share) finders.forEach(n => { room.players[n].score += share; });
        dt.split = { pot, share, count: finders.length };
    }
    room.gameSecondsLeft = null;
    dt.phase = 'DONE';
    const finders = Object.keys(dt.finds).filter(n => dt.finds[n] > 0);
    const best = finders.sort((a, b) => dt.finds[b] - dt.finds[a])[0];
    setPhoneRecap(room, {
        kind: 'DOUBLE_TAKE', // the phone already played your sound at each tap
        label: `Photo ${dt.index + 1}`,
        answer: `${dt.spots.filter(s => s.by).length} of ${dt.spots.length} found`,
        answered: [...new Set([...finders, ...Object.keys(dt.misses)])],
        right: finders,
        best: best ? { name: best, points: dt.finds[best] * DOUBLE_TAKE_FIND_POINTS } : null
    });
    broadcastDoubleTakeState(roomCode);
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
    const photoAtDone = dt.index;
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.doubleTake === dt && dt.index === photoAtDone) startDoubleTakePhoto(roomCode);
    }, DOUBLE_TAKE_DONE_MS);
}

// DTTAP <x> <y>, in the photo's own pixels, from a phone.
function handleDoubleTakeAction(roomCode, room, playerName, cleanText) {
    const dt = room.doubleTake;
    const tap = /^DTTAP\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)$/.exec(cleanText);
    if (!tap) return `⚠️ That action isn't available right now.`;
    if (dt.phase !== 'HUNT') return `⚠️ Wait for the photo.`;
    const player = room.players[playerName];
    if (!player || player.left) return `⚠️ You're not in this game.`;
    const now = Date.now();
    if ((dt.lockedUntil[playerName] || 0) > now) return `⚠️ One moment...`;
    const x = Number(tap[1]), y = Number(tap[2]);
    const pad = DOUBLE_TAKE_HIT_PAD;
    const near = s => x >= s.x - pad && x <= s.x + s.w + pad && y >= s.y - pad && y <= s.y + s.h + pad;
    // An unfound spot wins over a found one it overlaps (closest center first).
    const center = s => Math.hypot(x - (s.x + s.w / 2), y - (s.y + s.h / 2));
    const fresh = dt.spots.filter(s => !s.by && near(s)).sort((a, b) => center(a) - center(b))[0];
    if (fresh) {
        fresh.by = { name: playerName, emoji: player.emoji || null };
        dt.finds[playerName] = (dt.finds[playerName] || 0) + 1;
        player.score += DOUBLE_TAKE_FIND_POINTS;
        player.correctAnswers = (player.correctAnswers || 0) + 1;
        let bonus = 0;
        if (dt.finds[playerName] === DOUBLE_TAKE_MUSCLE_FINDS) {
            player.score += DOUBLE_TAKE_MUSCLE_BONUS;
            bonus = DOUBLE_TAKE_MUSCLE_BONUS;
            player.awards = player.awards || {};
            player.awards.DT_MUSCLE = 1;
        }
        dt.lastTaps[playerName] = { x: Math.round(x), y: Math.round(y), hit: true };
        broadcastDoubleTakeState(roomCode);
        broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
        if (dt.spots.every(s => s.by)) finishDoubleTakePhoto(roomCode);
        return bonus ? `Found one! +${DOUBLE_TAKE_FIND_POINTS}, and +${bonus} for 3 on one photo.` : `Found one! +${DOUBLE_TAKE_FIND_POINTS}`;
    }
    // Late, not wrong (Randy: no "I already touched that!").
    if (dt.spots.some(s => s.by && near(s))) {
        dt.lastTaps[playerName] = { x: Math.round(x), y: Math.round(y), hit: false };
        return `Already found.`;
    }
    const lost = Math.min(player.score, DOUBLE_TAKE_MISS_POINTS);
    player.score -= lost;
    dt.misses[playerName] = (dt.misses[playerName] || 0) + 1;
    if (dt.misses[playerName] === DOUBLE_TAKE_LOST_MISSES) {
        player.awards = player.awards || {};
        player.awards.DT_LOST = 1;
    }
    dt.lockedUntil[playerName] = now + DOUBLE_TAKE_LOCKOUT_MS;
    dt.lastTaps[playerName] = { x: Math.round(x), y: Math.round(y), hit: false };
    const line = DOUBLE_TAKE_MISS_LINES[dt.missLine++ % DOUBLE_TAKE_MISS_LINES.length];
    if (lost) broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
    return `⚠️ ${line}${lost ? ` -${lost}` : ''}`;
}

// What the TV shows. While hunting, only the spots already found (a phone
// reads this too, so an unfound spot never leaves the server); all of them
// once the photo is done.
export function doubleTakeTvState(room) {
    const dt = room.doubleTake;
    if (!dt) return null;
    const done = dt.phase === 'DONE';
    const base = `/double-take/${encodeURIComponent(dt.name)}`;
    return {
        type: 'DOUBLE_TAKE_STATE',
        photo: dt.index + 1,
        total: dt.total,
        original: `${base}-original.webp`,
        altered: `${base}-altered.webp`,
        dtPhase: dt.phase,
        secondsLeft: dt.phase === 'HUNT' ? room.gameSecondsLeft : null,
        pot: dt.phase === 'DONE' ? (dt.split ? dt.split.pot : 0) : doubleTakePot(room),
        spotCount: dt.spots.length,
        foundCount: dt.spots.filter(s => s.by).length,
        spots: dt.spots.filter(s => done || s.by).map(s => ({ x: s.x, y: s.y, w: s.w, h: s.h, by: s.by })),
        split: done ? dt.split : null,
        finders: done ? Object.entries(dt.finds).filter(([, n]) => n > 0)
            .map(([name, n]) => ({ name, emoji: room.players[name] ? room.players[name].emoji || null : null, finds: n }))
            .sort((a, b) => b.finds - a.finds) : []
    };
}

function broadcastDoubleTakeState(roomCode) {
    const room = activeRooms[roomCode];
    if (room && room.doubleTake) broadcastToRoom(roomCode, doubleTakeTvState(room));
}

// What one phone sees: the public state plus that player's own taps.
export function doubleTakeStatusFor(room, playerName) {
    const dt = room.doubleTake;
    if (!dt) return null;
    const lockedMs = Math.max(0, (dt.lockedUntil[playerName] || 0) - Date.now());
    return {
        ...doubleTakeTvState(room),
        type: undefined,
        myFinds: dt.finds[playerName] || 0,
        myMisses: dt.misses[playerName] || 0,
        myLockedMs: lockedMs,
        myLastTap: dt.lastTaps[playerName] || null,
        myShare: dt.phase === 'DONE' && dt.split && dt.finds[playerName] ? dt.split.share : 0
    };
}

// ==========================================
// PIN DROP (Randy, Nov 2026; a working name): find it on the world map
// ==========================================
// Each round is a place: a city by name, or one of Randy's landmark photos.
// Everyone drops a pin on the world map on their phone at once. Then the room
// sees everyone's first pins (plain dots, no names: Randy didn't want to give
// away too much too soon), and gets a second chance to move. Standing your
// ground pays x1.5 (Randy: "REALLY fun"), so the experts pin honestly in the
// first stage, the unsure can follow the crowd, and a decoy costs its maker
// the bonus. No first-stage pin means sitting the round out, so nobody can
// just wait and copy. Closer is more points; the reveal shows every pin, the
// true spot and the miles.
//
// All the numbers are first guesses (Nov 24 2026), to tune in play. Clues
// (a zoom box, a line through your pin) were discussed and parked: "the game
// itself should be fun out of the box" (Randy).
// 12 rounds on every map, the quick quiz modes' round count (16 for two
// days, Nov 29 2026, chasing more landmark photos; Randy, Dec 1: "My desire
// made the mini-games feel LOOONG. Back to 12"). The world: 4 at each
// difficulty, a landmark photo every third round; a local map: 3 at each of
// its 4 difficulties.
const PIN_DROP_WORLD_TIERS = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3];
const PIN_DROP_WORLD_LANDMARK_ROUNDS = [1, 4, 7, 10];
const PIN_DROP_LOCAL_TIERS = [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4];
function pinDropTiersFor(mapKey) {
    return PIN_DROP_MAPS[mapKey] && PIN_DROP_MAPS[mapKey].local ? PIN_DROP_LOCAL_TIERS : PIN_DROP_WORLD_TIERS;
}
const PIN_DROP_INTRO_MS = 2500; // "Round 2 of 12", then the prompt
const PIN_DROP_PLACE_SECONDS = 40; // drop and move your pin (was 25; Thanksgiving 2026: people rushed and lost points. Lock in still ends it early)
const PIN_DROP_SHOW_MS = 4000; // everyone's first pins, before the second chance
const PIN_DROP_MOVE_SECONDS = 35; // stay for the bonus, or move (was 15; Thanksgiving 2026, same reason)
const PIN_DROP_REVEAL_MS = 9000;
const PIN_DROP_CRUSHED_EXTRA_MS = 3000; // "This crowd CRUSHED it!" lingers (Randy, Nov 28 2026)
const PIN_DROP_STAY_BONUS = 1.5;
const PIN_DROP_MAX_POINTS = 1000;
// Points fall off with distance: 1000 * e^(-miles / 1000), so ~900 at 100
// miles, ~600 at 500, ~370 at 1,000, ~135 at 2,000.
const PIN_DROP_FALLOFF_MILES = 1000;
const PIN_DROP_CLOSE_MILES = 300; // "got it" for the phone's last-question card
// Lock in (Randy, Nov 24 2026: "the backstop timer is the right duration, but
// we wanted to move along on some of them"): once everyone still playing has
// locked in, the stage ends after this beat.
const PIN_DROP_ALL_LOCKED_MS = 800;
// The line clue (Randy, Nov 24 2026: "a great addition" once it's thin): in
// the second stage, once a round, a line through your pin and the true spot,
// edge to edge, with neither marked. It costs half that round's points.
const PIN_DROP_LINE_SHARE = 0.75; // the line clue keeps 75% of the round's points (was 50%; Thanksgiving 2026, Randy: staying often helps more, "the penalty doesn't match the potential")

function pinDropPoints(miles, falloffMiles = PIN_DROP_FALLOFF_MILES) {
    return Math.round(PIN_DROP_MAX_POINTS * Math.exp(-miles / falloffMiles) / 10) * 10;
}

// The maps this room can play: the world, plus the code's local maps that
// have a game's worth of places (pin_drop_local.sql).
function pinDropMapChoices(room) {
    const local = ((room && room.pinDropMaps) || []).filter(k => PIN_DROP_MAPS[k] && pinDropReadyCount(k) >= PIN_DROP_LOCAL_TIERS.length);
    return ['WORLD', ...local];
}
// No two places this close in one game (the Capitol and Harrisburg).
const PIN_DROP_LOCAL_MIN_APART_MILES = 3;

async function startPinDropGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;
    const map = pinDropMap(room.pinDropMapKey);
    const places = (await loadPinDropPlaces()).filter(p => p.mapKey === map.key);
    const tiers = pinDropTiersFor(map.key);
    if (places.length < tiers.length) throw new Error(`Pin Drop needs ${tiers.length} places, found ${places.length}.`);
    // Places this room hasn't played first (room memory only).
    room.pinDropSeen = room.pinDropSeen || new Set();
    if (places.every(p => room.pinDropSeen.has(p.id))) room.pinDropSeen.clear();
    const used = new Set();
    let rounds;
    if (map.local) {
        // A local map: easy to hard by difficulty, places the room hasn't
        // played first, never two places a few miles apart in one game.
        const tooClose = p => [...used].some(id => { const q = places.find(x => x.id === id); return milesBetween(p, q) < (map.minApartMiles || PIN_DROP_LOCAL_MIN_APART_MILES); });
        rounds = tiers.map(tier => {
            const fits = p => !used.has(p.id) && !tooClose(p);
            const ranked = [
                ...shuffleArray(places.filter(p => fits(p) && p.difficulty === tier && !room.pinDropSeen.has(p.id))),
                ...shuffleArray(places.filter(p => fits(p) && Math.abs(p.difficulty - tier) === 1 && !room.pinDropSeen.has(p.id))),
                ...shuffleArray(places.filter(p => fits(p) && !room.pinDropSeen.has(p.id))),
                ...shuffleArray(places.filter(p => fits(p))),
                ...shuffleArray(places.filter(p => !used.has(p.id)))
            ];
            used.add(ranked[0].id);
            return ranked[0];
        });
        rounds.sort((a, b) => a.difficulty - b.difficulty);
    } else {
    // Which rounds are landmarks: spread across easy, middle and hard.
    const landmarkRounds = new Set(PIN_DROP_WORLD_LANDMARK_ROUNDS);
    rounds = tiers.map((tier, i) => {
        const kind = landmarkRounds.has(i) ? 'LANDMARK' : 'CITY';
        const fits = p => !used.has(p.id) && p.kind === kind;
        const ranked = [
            ...shuffleArray(places.filter(p => fits(p) && p.difficulty === tier && !room.pinDropSeen.has(p.id))),
            ...shuffleArray(places.filter(p => fits(p) && !room.pinDropSeen.has(p.id))),
            ...shuffleArray(places.filter(p => fits(p))),
            ...shuffleArray(places.filter(p => !used.has(p.id)))
        ];
        const pick = ranked[0];
        used.add(pick.id);
        return pick;
    });
    }
    room.gameState = 'PIN_DROP_ROUND';
    room.pinDrop = { map, rounds, index: -1, total: rounds.length };
    console.log(`[Pin Drop] Room ${roomCode} starting ${rounds.length} rounds.`);
    startPinDropRound(roomCode);
}

function startPinDropRound(roomCode) {
    const room = activeRooms[roomCode];
    const pd = room && room.pinDrop;
    if (!pd) return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    pd.index++;
    if (pd.index >= pd.total) { endGame(roomCode); return; }
    const place = pd.rounds[pd.index];
    room.pinDropSeen.add(place.id);
    const truth = pd.map.toMap(place.lat, place.lon);
    Object.assign(pd, {
        place,
        truth: { x: Math.round(truth.x), y: Math.round(truth.y) },
        // The place's circle on the map (local maps): inside it is full points.
        truthRadius: pd.map.local ? Math.round((place.radiusMiles || 0) * pd.map.unitsPerMile) : 0,
        // A landmark's photo under a disguised address: its filename names it.
        imageUrl: place.imageUrl ? disguisedAssetUrl(room, { id: `pd-${place.id}`, visual_asset: place.imageUrl }) : null,
        pins: {},       // name -> { x, y } where it is now
        firstPins: {},  // name -> { x, y } at the end of the first stage
        moved: new Set(),
        locked: new Set(), // locked in this stage (cleared for the second)
        lines: {},         // name -> the line clue bought this round, map edge to map edge
        results: null,
        phase: 'INTRO'
    });
    Object.values(room.players).filter(p => !p.left).forEach(p => { p.questionsFaced = (p.questionsFaced || 0) + 1; });
    broadcastPinDropState(roomCode);
    const roundAtStart = pd.index;
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.pinDrop !== pd || pd.index !== roundAtStart) return;
        runPinDropClock(roomCode, 'PLACE', PIN_DROP_PLACE_SECONDS, () => showPinDropFirstPins(roomCode));
    }, PIN_DROP_INTRO_MS);
}

// One phase with a visible clock, then `next`.
function runPinDropClock(roomCode, phase, seconds, next) {
    const room = activeRooms[roomCode];
    const pd = room && room.pinDrop;
    if (!pd) return;
    pd.phase = phase;
    room.gameSecondsLeft = seconds;
    broadcastPinDropState(roomCode);
    const roundAtStart = pd.index;
    if (room.timerInterval) clearInterval(room.timerInterval);
    room.timerInterval = setInterval(() => {
        if (room.pinDrop !== pd || pd.index !== roundAtStart || pd.phase !== phase) { clearInterval(room.timerInterval); room.timerInterval = null; return; }
        room.gameSecondsLeft = Math.max(0, room.gameSecondsLeft - 1);
        broadcastToRoom(roomCode, { type: 'PIN_DROP_TICK', secondsLeft: room.gameSecondsLeft });
        if (room.gameSecondsLeft <= 0) {
            clearInterval(room.timerInterval);
            room.timerInterval = null;
            next();
        }
    }, 1000);
}

function showPinDropFirstPins(roomCode) {
    const room = activeRooms[roomCode];
    const pd = room && room.pinDrop;
    if (!pd || pd.phase !== 'PLACE') return;
    room.gameSecondsLeft = null;
    Object.entries(pd.pins).forEach(([name, pin]) => { pd.firstPins[name] = { ...pin }; });
    pd.locked = new Set();
    pd.phase = 'SHOW';
    broadcastPinDropState(roomCode);
    const roundAtShow = pd.index;
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.pinDrop !== pd || pd.index !== roundAtShow) return;
        // Nobody pinned: no second chance to give.
        if (!Object.keys(pd.firstPins).length) { pd.phase = 'MOVE'; revealPinDrop(roomCode); return; }
        runPinDropClock(roomCode, 'MOVE', PIN_DROP_MOVE_SECONDS, () => revealPinDrop(roomCode));
    }, PIN_DROP_SHOW_MS);
}

function revealPinDrop(roomCode) {
    const room = activeRooms[roomCode];
    const pd = room && room.pinDrop;
    if (!pd || pd.phase !== 'MOVE') return;
    room.gameSecondsLeft = null;
    const truthPlace = { lat: pd.place.lat, lon: pd.place.lon };
    pd.results = Object.entries(pd.pins)
        .filter(([name]) => room.players[name] && name in pd.firstPins)
        .map(([name, pin]) => {
            const player = room.players[name];
            // Measured from the edge of the place's circle (0 inside it);
            // tenths of a mile on a local map, whole miles on the world.
            const raw = Math.max(0, milesBetween(pd.map.fromMap(pin.x, pin.y), truthPlace) - (pd.map.local ? pd.place.radiusMiles || 0 : 0));
            const miles = pd.map.local ? Math.round(raw * 10) / 10 : Math.round(raw);
            const stayed = !pd.moved.has(name);
            const usedLine = !!pd.lines[name];
            const points = Math.round(pinDropPoints(raw, pd.map.falloffMiles) * (stayed ? PIN_DROP_STAY_BONUS : 1) * (usedLine ? PIN_DROP_LINE_SHARE : 1));
            player.score += points;
            if (miles <= pd.map.closeMiles) player.correctAnswers = (player.correctAnswers || 0) + 1;
            return { name, emoji: player.emoji || null, x: pin.x, y: pin.y, miles, points, stayed, usedLine };
        })
        .sort((a, b) => a.miles - b.miles);
    pd.phase = 'REVEAL';
    // Hometown heroes (Randy, Nov 28 2026): on a local map, when everyone
    // who pinned (two or more) landed inside the place's circle, the TV
    // drops "This crowd CRUSHED it!" and the reveal lingers a little.
    pd.crowdCrushed = pd.map.local && pd.results.length >= 2 && pd.results.every(r => r.miles === 0);
    const best = pd.results[0];
    setPhoneRecap(room, {
        kind: 'PIN_DROP',
        label: `Round ${pd.index + 1}`,
        answer: pd.place.label,
        answered: pd.results.map(r => r.name),
        right: pd.results.filter(r => r.miles <= pd.map.closeMiles).map(r => r.name),
        best: best ? { name: best.name, points: best.points } : null,
        stat: { kind: 'pd', item: pd.place.id, label: pd.place.label, total: pd.results.reduce((sum, r) => sum + r.miles, 0) }
    });
    broadcastPinDropState(roomCode);
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
    const roundAtReveal = pd.index;
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.pinDrop === pd && pd.index === roundAtReveal) startPinDropRound(roomCode);
    }, PIN_DROP_REVEAL_MS + (pd.crowdCrushed ? PIN_DROP_CRUSHED_EXTRA_MS : 0));
}

// The line through a pin and the true spot, cut where it leaves the map, so
// a phone learns the direction but never the spot. A pin right on the spot
// gets a line at a random angle through it (still true, still no help).
function pinDropLineThrough(pin, truth, MAP_W, MAP_H) {
    let dx = truth.x - pin.x, dy = truth.y - pin.y;
    if (Math.hypot(dx, dy) < 1) { const a = Math.random() * Math.PI; dx = Math.cos(a); dy = Math.sin(a); }
    const ts = [];
    if (dx) { ts.push(-pin.x / dx, (MAP_W - pin.x) / dx); }
    if (dy) { ts.push(-pin.y / dy, (MAP_H - pin.y) / dy); }
    const inside = t => { const x = pin.x + dx * t, y = pin.y + dy * t; return x >= -0.5 && x <= MAP_W + 0.5 && y >= -0.5 && y <= MAP_H + 0.5; };
    const hits = ts.filter(inside);
    const t1 = Math.min(...hits), t2 = Math.max(...hits);
    return { x1: Math.round(pin.x + dx * t1), y1: Math.round(pin.y + dy * t1), x2: Math.round(pin.x + dx * t2), y2: Math.round(pin.y + dy * t2) };
}

// Everyone still playing this stage has locked in: move along.
function checkPinDropAllLocked(roomCode) {
    const room = activeRooms[roomCode];
    const pd = room && room.pinDrop;
    if (!pd || (pd.phase !== 'PLACE' && pd.phase !== 'MOVE')) return;
    const active = Object.values(room.players).filter(p => !p.left).map(p => p.name);
    const playing = pd.phase === 'MOVE' ? active.filter(n => n in pd.firstPins) : active;
    if (!playing.length || !playing.every(n => pd.locked.has(n))) return;
    const phase = pd.phase, roundNow = pd.index;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.pinDrop !== pd || pd.index !== roundNow || pd.phase !== phase) return;
        if (phase === 'PLACE') showPinDropFirstPins(roomCode);
        else revealPinDrop(roomCode);
    }, PIN_DROP_ALL_LOCKED_MS);
}

// PDPIN <x> <y> (in the map image's pixels) or PDLOCK, from a phone.
function handlePinDropAction(roomCode, room, playerName, cleanText) {
    const pd = room.pinDrop;
    const player = room.players[playerName];
    if (!player || player.left) return `⚠️ You're not in this game.`;
    if (pd.phase !== 'PLACE' && pd.phase !== 'MOVE') return `⚠️ Wait for the next round.`;
    // The second stage is only for pins from the first.
    if (pd.phase === 'MOVE' && !(playerName in pd.firstPins)) return `⚠️ No pin this round. Sit this one out.`;
    if (/^PDLINE$/.test(cleanText)) {
        if (pd.phase !== 'MOVE') return `⚠️ The line clue comes in the second stage.`;
        if (pd.lines[playerName]) return `Line drawn.`;
        if (pd.locked.has(playerName)) return `⚠️ You've locked in.`;
        pd.lines[playerName] = pinDropLineThrough(pd.pins[playerName], pd.truth, pd.map.w, pd.map.h);
        return `Line drawn.`;
    }
    if (/^PDLOCK$/.test(cleanText)) {
        if (!(playerName in pd.pins)) return `⚠️ Drop a pin first.`;
        if (pd.locked.has(playerName)) return `Locked in.`;
        pd.locked.add(playerName);
        broadcastPinDropState(roomCode);
        checkPinDropAllLocked(roomCode);
        return pd.phase === 'MOVE' && !pd.moved.has(playerName) ? `Staying put.` : `Locked in.`;
    }
    const m = /^PDPIN\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/.exec(cleanText);
    if (!m) return `⚠️ That action isn't available right now.`;
    if (pd.locked.has(playerName)) return `⚠️ You've locked in.`;
    const pin = { x: Math.max(0, Math.min(pd.map.w, Math.round(Number(m[1])))), y: Math.max(0, Math.min(pd.map.h, Math.round(Number(m[2])))) };
    const first = !(playerName in pd.pins);
    pd.pins[playerName] = pin;
    if (pd.phase === 'MOVE') {
        const was = pd.firstPins[playerName];
        if (was.x !== pin.x || was.y !== pin.y) pd.moved.add(playerName);
        return `Moved.`;
    }
    if (first) {
        broadcastToRoom(roomCode, { type: 'ANSWER_SUBMITTED', playerName });
        broadcastPinDropState(roomCode);
    }
    return `Pinned.`;
}

// What the TV shows. Before the reveal, never the answer: a landmark's
// photo (under a disguised address) but not its name, and no pins at all
// until the first stage ends (then plain dots, no names).
export function pinDropTvState(room) {
    const pd = room.pinDrop;
    if (!pd || !pd.place) return null;
    const active = Object.values(room.players).filter(p => !p.left);
    const showDots = pd.phase === 'SHOW' || pd.phase === 'MOVE';
    const revealed = pd.phase === 'REVEAL';
    return {
        type: 'PIN_DROP_STATE',
        round: pd.index + 1,
        total: pd.total,
        pdPhase: pd.phase,
        // How the screens lay it out: a photo beside the map, or words above it.
        kind: pd.imageUrl ? 'LANDMARK' : 'CITY',
        // A name is its own prompt; a clue shows its prompt and a photo
        // nothing, until the reveal names the place.
        prompt: revealed ? pd.place.label : pd.imageUrl ? null : (pd.place.prompt || pd.place.label),
        imageUrl: pd.imageUrl,
        mapKey: pd.map.key,
        mapUrl: pd.map.imageUrl,
        tvMapUrl: pd.map.tvImageUrl,
        mapW: pd.map.w,
        mapH: pd.map.h,
        // Local maps measure in tenths of a mile, and draw the place's circle.
        milesDecimals: pd.map.local ? 1 : 0,
        truthRadius: revealed ? pd.truthRadius || 0 : 0,
        secondsLeft: pd.phase === 'PLACE' || pd.phase === 'MOVE' ? room.gameSecondsLeft : null,
        placedCount: Object.keys(pd.pins).filter(n => active.some(p => p.name === n)).length,
        lockedCount: [...pd.locked].filter(n => active.some(p => p.name === n)).length,
        movingCount: pd.phase === 'MOVE' ? Object.keys(pd.firstPins).filter(n => active.some(p => p.name === n)).length : null,
        playerCount: active.length,
        dots: showDots ? Object.values(pd.firstPins) : [],
        truth: revealed ? pd.truth : null,
        results: revealed ? pd.results : null,
        crowdCrushed: revealed && !!pd.crowdCrushed,
        stayBonus: PIN_DROP_STAY_BONUS
    };
}

function broadcastPinDropState(roomCode) {
    const room = activeRooms[roomCode];
    if (room && room.pinDrop && room.pinDrop.place) broadcastToRoom(roomCode, pinDropTvState(room));
}

// What one phone sees: the public state plus that player's own pin.
export function pinDropStatusFor(room, playerName) {
    const pd = room.pinDrop;
    if (!pd || !pd.place) return null;
    const pub = pinDropTvState(room);
    const hasFirst = playerName in pd.firstPins;
    return {
        ...pub,
        type: undefined,
        myPin: pd.pins[playerName] || null,
        myFirstPin: pd.firstPins[playerName] || null,
        sittingOut: (pd.phase === 'SHOW' || pd.phase === 'MOVE') && !hasFirst,
        moved: pd.moved.has(playerName),
        myLocked: pd.locked.has(playerName),
        myLine: pd.lines[playerName] || null,
        lineShare: PIN_DROP_LINE_SHARE,
        myResult: pd.results ? (pd.results.find(r => r.name === playerName) || null) : null
    };
}

// 12 flags, 4 of each, the quick quiz modes' round count (was 15, then 16
// for two days; Randy, Dec 1 2026: 12 "is the right number").
const FLAG_ME_DOWN_ROUNDS_BY_DIFFICULTY = { 1: 4, 2: 4, 3: 4 };
// How long each stage shows before the next clue: flag only, +region,
// +capital, +map. First guesses -- tune by feel in play.
const FLAG_ME_DOWN_STAGE_MS = [7000, 6000, 6000, 6000];
const FLAG_ME_DOWN_STAGE_POINTS = [400, 300, 200, 100]; // what a right lock-in is worth at each stage
const FLAG_ME_DOWN_STAGE_LABELS = ['Flag', 'Region', 'Capital', 'Map'];
const FLAG_ME_DOWN_REVEAL_MS = 6000;
const FLAG_ME_DOWN_ALL_LOCKED_MS = 1200; // short beat once everyone's locked in, then the reveal
// Final Wager clues: each one you peek at takes its share off what you can
// win (rounded up to a whole point); a wrong answer still loses the wager.
// Was a flat 25% each; re-weighted by how much a clue gives away (Randy,
// Oct 2026: "I use map almost exclusively, and it should cost me more").
// All three together still leave 15% to win.
const FLAG_ME_DOWN_HINT_COSTS = { REGION: 0.10, CAPITAL: 0.25, MAP: 0.50 };

function fmdAsset(room, kind, country) {
    return disguisedAssetUrl(room, { id: `fmd-${kind}-${country.name}`, visual_asset: kind === 'flag' ? country.flag_asset : country.map_asset });
}

// Three believable wrong answers: one from the same local region (so the
// region clue narrows things without settling them), two from elsewhere on
// the same continent -- then the capital decides, and the map is the
// safety net. Falls back to anywhere if a continent runs short.
function fmdChoices(country, pool) {
    const others = pool.filter(c => c.name !== country.name);
    const sameLocal = shuffleArray(others.filter(c => c.local_region === country.local_region));
    const sameContinent = shuffleArray(others.filter(c => c.continent === country.continent && c.local_region !== country.local_region));
    const picked = [];
    const take = (list, n) => { for (const c of list) { if (picked.length >= 3 || n <= 0) break; if (!picked.includes(c.name)) { picked.push(c.name); n--; } } };
    take(sameLocal, 1);
    take(sameContinent, 3 - picked.length);
    take(shuffleArray(others), 3 - picked.length);
    return shuffleArray([country.name, ...picked]);
}

async function startFlagMeDownGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;
    const result = await pool.query(
        `SELECT name, continent, local_region, capital, capital_clue, flag_asset, map_asset, accepted_answers, difficulty
         FROM flag_me_down_countries`
    );
    const countries = result.rows;
    const rounds = [];
    for (const difficulty of [1, 2, 3]) {
        const want = FLAG_ME_DOWN_ROUNDS_BY_DIFFICULTY[difficulty];
        const pick = shuffleArray(countries.filter(c => c.difficulty === difficulty)).slice(0, want);
        if (pick.length < want) throw new Error(`Flag Me Down needs ${want} countries of difficulty ${difficulty}, found ${pick.length}.`);
        rounds.push(...pick);
    }
    room.gameState = 'FLAG_ME_DOWN_ROUND';
    room.flagMeDown = {
        countries,
        rounds,
        roundIndex: -1,
        totalRounds: rounds.length,
        stage: 0,
        phase: 'CLUES', // CLUES | REVEAL
        choices: [],
        lockIns: {}, // name -> { choice, stage }
        lastResults: null
    };
    console.log(`[Flag Me Down] Room ${roomCode} starting ${rounds.length} rounds.`);
    startFlagMeDownRound(roomCode);
}

function startFlagMeDownRound(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.flagMeDown) return;
    const fmd = room.flagMeDown;
    fmd.roundIndex++;
    if (fmd.roundIndex >= fmd.totalRounds) {
        startFlagMeDownFinalWager(roomCode).catch(error => {
            console.error(`❌ [Flag Me Down] Failed to start Final Wager for Room ${roomCode}:`, error.message);
            endGame(roomCode);
        });
        return;
    }
    const country = fmd.rounds[fmd.roundIndex];
    fmd.current = country;
    fmd.choices = fmdChoices(country, fmd.countries);
    fmd.lockIns = {};
    fmd.lastResults = null;
    fmd.phase = 'CLUES';
    fmd.stage = 0;
    fmd.flagUrl = fmdAsset(room, 'flag', country);
    fmd.mapUrl = null; // sent only once the map clue unlocks
    const next = fmd.rounds[fmd.roundIndex + 1];
    broadcastToRoom(roomCode, {
        type: 'FLAG_ME_DOWN_ROUND',
        round: fmd.roundIndex + 1,
        totalRounds: fmd.totalRounds,
        flagUrl: fmd.flagUrl,
        choices: fmd.choices,
        stage: 0,
        stagePoints: FLAG_ME_DOWN_STAGE_POINTS[0],
        // The next round's flag downloads in the background meanwhile.
        preloadAsset: next ? fmdAsset(room, 'flag', next) : null
    });
    scheduleFlagMeDownStage(roomCode);
}

function scheduleFlagMeDownStage(roomCode) {
    const room = activeRooms[roomCode];
    const fmd = room.flagMeDown;
    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    const roundAtSchedule = fmd.roundIndex;
    room.gameSecondsLeft = Math.round(FLAG_ME_DOWN_STAGE_MS[fmd.stage] / 1000);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.flagMeDown !== fmd || fmd.roundIndex !== roundAtSchedule || fmd.phase !== 'CLUES') return;
        if (fmd.stage >= FLAG_ME_DOWN_STAGE_MS.length - 1) { revealFlagMeDownRound(roomCode); return; }
        fmd.stage++;
        const country = fmd.current;
        const clue = fmd.stage === 1 ? { region: country.local_region }
            : fmd.stage === 2 ? { capital: country.capital_clue }
            : { mapUrl: (fmd.mapUrl = fmdAsset(room, 'map', country)) };
        broadcastToRoom(roomCode, {
            type: 'FLAG_ME_DOWN_CLUE',
            stage: fmd.stage,
            stageLabel: FLAG_ME_DOWN_STAGE_LABELS[fmd.stage],
            stagePoints: FLAG_ME_DOWN_STAGE_POINTS[fmd.stage],
            ...clue,
            // The map downloads during the capital stage so it's instant.
            preloadAsset: fmd.stage === 2 ? fmdAsset(room, 'map', country) : null
        });
        scheduleFlagMeDownStage(roomCode);
    }, FLAG_ME_DOWN_STAGE_MS[fmd.stage]);
}

function revealFlagMeDownRound(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.flagMeDown) return;
    const fmd = room.flagMeDown;
    if (fmd.phase !== 'CLUES') return;
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    const locking = Object.values(room.players).filter(p => !p.left);
    const lockedLetters = locking.map(p => fmd.lockIns[p.name] && 'ABCD'[fmd.choices.indexOf(fmd.lockIns[p.name].choice)]);
    if (answerSpreadFirst(room, roomCode, lockedLetters, locking.length, () => revealFlagMeDownRound(roomCode))) return;
    fmd.phase = 'REVEAL';
    const country = fmd.current;
    const results = Object.values(room.players).filter(p => !p.left).map(player => {
        const lock = fmd.lockIns[player.name];
        const correct = !!lock && lock.choice === country.name;
        const points = correct ? FLAG_ME_DOWN_STAGE_POINTS[lock.stage] : 0;
        player.questionsFaced = (player.questionsFaced || 0) + 1;
        if (correct) {
            player.score += points;
            player.correctAnswers = (player.correctAnswers || 0) + 1;
        }
        return { name: player.name, choice: lock ? lock.choice : null, stage: lock ? lock.stage : null, stageLabel: lock ? FLAG_ME_DOWN_STAGE_LABELS[lock.stage] : null, correct, points };
    }).sort((a, b) => b.points - a.points);
    fmd.lastResults = results;
    const topPoints = results.length && results[0].correct ? results[0].points : 0;
    const topScorers = results.filter(r => r.correct && r.points === topPoints);
    setPhoneRecap(room, {
        label: `Flag ${fmd.roundIndex + 1}`,
        answer: country.name,
        answered: results.filter(r => r.choice).map(r => r.name),
        right: results.filter(r => r.correct).map(r => r.name),
        // Earliest clue stage wins here, not raw speed; only a clear winner is named.
        best: topScorers.length === 1 ? { name: topScorers[0].name, points: topPoints } : null,
        stat: { kind: 'fmd', item: country.name }
    });
    broadcastToRoom(roomCode, {
        type: 'FLAG_ME_DOWN_REVEAL',
        round: fmd.roundIndex + 1,
        totalRounds: fmd.totalRounds,
        answer: country.name,
        region: country.local_region,
        capital: country.capital,
        flagUrl: fmd.flagUrl,
        mapUrl: fmd.mapUrl || fmdAsset(room, 'map', country),
        results
    });
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        if (room.flagMeDown === fmd) startFlagMeDownRound(roomCode);
    }, FLAG_ME_DOWN_REVEAL_MS);
}

function handleFlagMeDownAction(roomCode, room, playerName, cleanText) {
    const fmd = room.flagMeDown;
    const match = /^FLAGLOCK\s+([A-D])$/i.exec(cleanText);
    if (!match) return `⚠️ That action isn't available right now.`;
    if (fmd.phase !== 'CLUES' || room.answerSpread) return `⚠️ Too late. This one's already revealed.`;
    if (playerName in fmd.lockIns) return `⚠️ Already locked in. No changing it.`;
    const choice = fmd.choices['ABCD'.indexOf(match[1].toUpperCase())];
    if (!choice) return `⚠️ That's not one of the choices.`;
    fmd.lockIns[playerName] = { choice, stage: fmd.stage };
    broadcastToRoom(roomCode, { type: 'ANSWER_SUBMITTED', playerName });
    checkFlagMeDownAllLocked(roomCode);
    return `Locked in: ${choice}. Worth ${FLAG_ME_DOWN_STAGE_POINTS[fmd.stage]} if you're right!`;
}

// Everyone's locked in (or left) -- no reason to sit through the rest of the clues.
function checkFlagMeDownAllLocked(roomCode) {
    const room = activeRooms[roomCode];
    const fmd = room && room.flagMeDown;
    if (!fmd || fmd.phase !== 'CLUES' || room.answerSpread) return;
    const active = Object.values(room.players).filter(p => !p.left);
    if (active.length && active.every(p => p.name in fmd.lockIns)) {
        if (room.revealTimeout) clearTimeout(room.revealTimeout);
        room.revealTimeout = setTimeout(() => { room.revealTimeout = null; revealFlagMeDownRound(roomCode); }, FLAG_ME_DOWN_ALL_LOCKED_MS);
    }
}

// Status for one phone: the round so far (never the answer before the reveal).
export function flagMeDownStatusFor(room, playerName) {
    const fmd = room.flagMeDown;
    if (!fmd) return null;
    const country = fmd.current;
    const lock = fmd.lockIns[playerName] || null;
    const mine = fmd.phase === 'REVEAL' && fmd.lastResults ? (fmd.lastResults.find(r => r.name === playerName) || null) : null;
    return {
        round: fmd.roundIndex + 1,
        totalRounds: fmd.totalRounds,
        fmdPhase: fmd.phase,
        stage: fmd.stage,
        stagePoints: FLAG_ME_DOWN_STAGE_POINTS[fmd.stage],
        flagUrl: fmd.flagUrl,
        choices: fmd.choices,
        region: fmd.stage >= 1 || fmd.phase === 'REVEAL' ? country.local_region : null,
        capital: fmd.phase === 'REVEAL' ? country.capital : (fmd.stage >= 2 ? country.capital_clue : null),
        mapUrl: fmd.mapUrl,
        myLock: lock ? { choice: lock.choice, stage: lock.stage, points: FLAG_ME_DOWN_STAGE_POINTS[lock.stage] } : null,
        answer: fmd.phase === 'REVEAL' ? country.name : null,
        myResult: mine,
        lockedCount: Object.keys(fmd.lockIns).length,
        totalPlayers: Object.values(room.players).filter(p => !p.left).length
    };
}

// The closer: a medium flag nobody saw this game, typed in. Each clue
// (region, capital, map) can be bought privately on your phone while
// answering, for a share of what you'd win.
async function startFlagMeDownFinalWager(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.flagMeDown) return;
    const fmd = room.flagMeDown;
    const used = new Set(fmd.rounds.map(c => c.name));
    const unused = fmd.countries.filter(c => !used.has(c.name));
    // Medium, like every Final Wager (Randy: "I want all to have a chance at glory!").
    const pool = unused.filter(c => c.difficulty === 2).length ? unused.filter(c => c.difficulty === 2) : unused;
    if (!pool.length) throw new Error('No unused country for the Final Wager.');
    const country = shuffleArray(pool)[0];
    const rivals = new Set();
    fmd.countries.forEach(c => { if (c.name !== country.name) { rivals.add(c.name); (c.accepted_answers || []).forEach(a => rivals.add(a)); } });
    const accepted = [country.name, ...(country.accepted_answers || [])];
    accepted.forEach(a => rivals.delete(a));
    startFinalWager(roomCode, {
        questionText: 'Whose flag is this? Type the country!',
        correctAnswer: country.name,
        acceptedAnswers: accepted,
        rivalAnswers: [...rivals],
        topicLabel: 'One last flag',
        visualAsset: fmdAsset(room, 'flag', country),
        modeLabel: 'Flag Me Down',
        hints: [
            { kind: 'REGION', label: 'Region', icon: '🧭', cost: FLAG_ME_DOWN_HINT_COSTS.REGION, text: country.local_region },
            { kind: 'CAPITAL', label: 'Capital', icon: '🏛️', cost: FLAG_ME_DOWN_HINT_COSTS.CAPITAL, text: country.capital_clue },
            { kind: 'MAP', label: 'Map', icon: '🗺️', cost: FLAG_ME_DOWN_HINT_COSTS.MAP, imageUrl: fmdAsset(room, 'map', country) }
        ]
    });
}

// ==========================================
// PHASE 3B: EMPOSSDURR ENGINE (impostor social-deduction mode)
// ==========================================

// Re-read at every game start (one small query), the same as On the
// Spectrum's statements, so a cleanup or new batch Randy runs in Neon
// reaches the next game without a server restart (Nov 25 2026: the
// Thanksgiving deck cleanup). The cache is only the mid-game fallback.
let empossDurrWordCache = null;
async function loadEmpossDurrWordPool() {
    const result = await pool.query('SELECT word, clue_1, clue_2, clue_3, clue_4 FROM empossdurr_words');
    empossDurrWordCache = result.rows.map(row => ({
        word: row.word,
        clues: [row.clue_1, row.clue_2, row.clue_3, row.clue_4]
    }));
    return empossDurrWordCache;
}

function clearEmpossDurrTimers(room) {
    if (!room.empossdurr) return;
    if (room.empossdurr.accuseTimerInterval) { clearInterval(room.empossdurr.accuseTimerInterval); room.empossdurr.accuseTimerInterval = null; }
    if (room.empossdurr.declareTimerInterval) { clearInterval(room.empossdurr.declareTimerInterval); room.empossdurr.declareTimerInterval = null; }
}

function clearOnTheSpectrumTimers(room) {
    if (!room.onTheSpectrum) return;
    if (room.onTheSpectrum.continueVoteTimeout) { clearTimeout(room.onTheSpectrum.continueVoteTimeout); room.onTheSpectrum.continueVoteTimeout = null; }
    if (room.onTheSpectrum.continueCountdownInterval) { clearInterval(room.onTheSpectrum.continueCountdownInterval); room.onTheSpectrum.continueCountdownInterval = null; }
}

// Entry point once EmpossDurr wins the lobby election and its (currently
// single) category phase resolves -- the equivalent of loadQuestionBank +
// startNextQuestion for the trivia modes, but EmpossDurr has no
// multiple-choice question bank at all, just a word deck.
// The deck for one game: words this room (or its venue, the last 28 days)
// hasn't played go on top, so they're drawn first (the deck is popped from
// the end). The family noticed repeats in the social games (Randy, Nov 23
// 2026); each game used to reshuffle the whole list. Once every word has
// been played, the room starts over.
function empossDurrDeck(room, words) {
    room.empossdurrSeen = room.empossdurrSeen || new Set();
    let fresh = words.filter(w => !room.empossdurrSeen.has(w.word));
    if (!fresh.length) { room.empossdurrSeen.clear(); fresh = words; }
    const seen = words.filter(w => room.empossdurrSeen.has(w.word));
    return [...shuffleArray(seen), ...shuffleArray(fresh)];
}

async function startEmpossDurrGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    const wordPool = empossDurrDeck(room, await loadEmpossDurrWordPool());
    const activePlayerCount = Object.values(room.players).filter(p => !p.left).length;
    const totalRounds = Math.max(EMPOSSDURR_MIN_ROUNDS, Math.min(activePlayerCount + 3, EMPOSSDURR_MAX_ROUNDS));

    room.empossdurr = {
        wordPool,
        totalRounds,
        currentRound: 0,
        secretWord: null,
        impostorClue: null,
        impostorName: null,
        phase: null, // DISCUSSION | ACCUSE_VOTE | DECLARE_VERDICT
        readyToAccuse: new Set(),
        skipVotes: new Set(), // majority-gated "skip this word/round" during DISCUSSION -- a repeat word or a clue nobody can work with
        accuseVotes: {}, // name -> { mode: 'accuse'|'abstain', target }
        declareVotes: {}, // name -> 'yes'|'no'
        // Score/badge changes from a "continue" accuse-vote outcome (the
        // round didn't end -- same word, same impostor, discussion resumes)
        // are held here instead of applied immediately. Revealing them right
        // away would hand the table exactly what "votes are secret" is
        // supposed to withhold: whose score just moved (who guessed right)
        // and a strong tell on the impostor's own score ticking up. Flushed
        // into real score/awards the instant this round actually ends (a
        // resolved accusation, right or wrong, or a declare verdict).
        pendingScoreDeltas: {}, // name -> accumulated, not-yet-applied score delta
        pendingBadges: {} // name -> array of award types, not yet granted
    };

    startEmpossDurrRound(roomCode);
}

function startEmpossDurrRound(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.empossdurr) return;

    clearEmpossDurrTimers(room);
    const ed = room.empossdurr;
    ed.currentRound += 1;

    if (ed.currentRound > ed.totalRounds) {
        endGame(roomCode);
        return;
    }

    if (ed.wordPool.length === 0) {
        // Ran through the whole deck this game -- reshuffle a fresh lap rather
        // than reusing the exact same draw order. (This used to reload in the
        // background and pop an empty deck in the meantime; the words are
        // already cached by the time a game is running.)
        ed.wordPool = shuffleArray(empossDurrWordCache || []);
    }
    const nextWord = ed.wordPool.pop();
    if (!nextWord) { endGame(roomCode); return; }
    room.empossdurrSeen.add(nextWord.word);

    const activePlayers = Object.values(room.players).filter(p => !p.left);
    const impostor = activePlayers[Math.floor(Math.random() * activePlayers.length)];
    const clue = nextWord.clues[Math.floor(Math.random() * nextWord.clues.length)];
    // Independent random draw, same reasoning as the impostor pick -- no
    // rotation/bag system, so it's possible (by design) for one player to
    // start more often than another across a game. Who starts reveals
    // nothing about who the impostor is, so this is safe to broadcast
    // openly to the TV, unlike the word/clue/impostor identity.
    const starter = activePlayers[Math.floor(Math.random() * activePlayers.length)];

    ed.secretWord = nextWord.word;
    ed.impostorClue = clue;
    ed.impostorName = impostor.name;
    ed.starterName = starter.name;
    ed.phase = 'DISCUSSION';
    ed.readyToAccuse = new Set();
    ed.skipVotes = new Set();
    ed.accuseVotes = {};
    ed.declareVotes = {};

    room.gameState = 'EMPOSSDURR_ROUND';

    console.log(`[EmpossDurr] Room ${roomCode} round ${ed.currentRound}/${ed.totalRounds}. Impostor: ${impostor.name}. Starts: ${starter.name}.`);

    // Deliberately no secret content in this broadcast -- the TV only ever
    // learns the round number, never the word or who the impostor is. Each
    // phone gets its own private content by polling /api/room-status.
    broadcastToRoom(roomCode, {
        type: 'EMPOSSDURR_ROUND_START',
        round: ed.currentRound,
        totalRounds: ed.totalRounds,
        starter: ed.starterName
    });
}

function broadcastEmpossDurrReadyUpdate(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.empossdurr) return;
    const activePlayers = Object.values(room.players).filter(p => !p.left);
    broadcastToRoom(roomCode, {
        type: 'EMPOSSDURR_READY_UPDATE',
        readyNames: Array.from(room.empossdurr.readyToAccuse),
        totalActive: activePlayers.length
    });
}

function broadcastEmpossDurrSkipUpdate(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.empossdurr) return;
    const activePlayers = Object.values(room.players).filter(p => !p.left);
    broadcastToRoom(roomCode, {
        type: 'EMPOSSDURR_SKIP_UPDATE',
        skipNames: Array.from(room.empossdurr.skipVotes),
        totalActive: activePlayers.length
    });
}

// A group mulligan for a repeat word or a clue nobody can work with -- no
// score or badge changes, and the impostor's identity stays hidden, same as
// any other still-in-progress round. Doesn't spend one of totalRounds: the
// round number is decremented first so startEmpossDurrRound's own increment
// lands back on the same round, just with a freshly-drawn word and impostor.
function skipEmpossDurrRound(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.empossdurr) return;
    clearEmpossDurrTimers(room);

    const ed = room.empossdurr;
    broadcastToRoom(roomCode, { type: 'EMPOSSDURR_ROUND_SKIPPED' });

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        ed.currentRound -= 1;
        startEmpossDurrRound(roomCode);
    }, REVEAL_DURATION_MS);
}

// Resolves as soon as everyone's submitted, or at EMPOSSDURR_VOTE_SECONDS
// with whoever has voted so far -- a non-voter simply isn't counted either
// way, same as tallyEmpossDurrAccuseVotes always worked for a partial vote.
function startEmpossDurrAccuseVote(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.empossdurr) return;
    clearEmpossDurrTimers(room);

    const ed = room.empossdurr;
    ed.phase = 'ACCUSE_VOTE';
    ed.accuseVotes = {};
    ed.readyToAccuse = new Set();
    ed.skipVotes = new Set();
    ed.accuseSecondsLeft = EMPOSSDURR_VOTE_SECONDS;

    // Same "impostor isn't part of the jury" treatment startEmpossDurrDeclare
    // already gives its own vote -- the impostor can still tap Abstain so
    // their hands move like everyone else's, but that tap (or any accusation
    // they cast as misdirection) never counts toward the RESOLUTION threshold
    // (tallyEmpossDurrAccuseVotes recomputes that on its own). The DISPLAYED
    // totalNeeded below is a different number on purpose -- see the matching
    // comment at the EMPOSSDURR_VOTE_SUBMITTED broadcast for why it's literal
    // activity (every active player) rather than an accuser-only count.
    const activePlayers = Object.values(room.players).filter(p => !p.left);
    broadcastToRoom(roomCode, {
        type: 'EMPOSSDURR_ACCUSE_VOTE_START',
        votedCount: 0,
        totalNeeded: activePlayers.length,
        secondsLeft: ed.accuseSecondsLeft
    });

    ed.accuseTimerInterval = setInterval(() => {
        ed.accuseSecondsLeft -= 1;
        if (ed.accuseSecondsLeft > 0) {
            broadcastToRoom(roomCode, { type: 'EMPOSSDURR_ACCUSE_TIMER_TICK', secondsLeft: ed.accuseSecondsLeft });
        } else {
            tallyEmpossDurrAccuseVotes(roomCode);
        }
    }, 1000);
}

// Mirrors the original single-device game's scoring exactly: every accuse
// vote scores regardless of outcome, a "continue" result nets the impostor
// a small survival bonus, and a resolved accusation ends the round --
// rewarding the impostor handsomely for a wrong accusation, giving them
// nothing for a correct one. A "continue" outcome doesn't end the round, so
// its scoring is queued (see pendingScoreDeltas) rather than applied and
// revealed immediately -- real family feedback: seeing scores move mid-round
// told the table who'd guessed right, defeating the point of a secret vote.
function applyEmpossDurrAccuseScoring(room, resolution) {
    const ed = room.empossdurr;
    const impostorPlayer = room.players[ed.impostorName];

    updateImpostorCatchStreaks(room, resolution);

    // The impostor's own entry (an abstain, or a decoy accusation cast as
    // misdirection) is never a real accuser's vote -- excluded here the same
    // way it's excluded from the tally itself, so it can't accidentally
    // score or badge the impostor as though they'd voted against themselves.
    const voterDeltas = {};
    Object.entries(ed.accuseVotes).forEach(([voterName, vote]) => {
        if (voterName === ed.impostorName || vote.mode !== 'accuse') return;
        voterDeltas[voterName] = vote.target === ed.impostorName ? 2 : -1;
    });

    if (resolution.type === 'continue') {
        Object.entries(voterDeltas).forEach(([voterName, delta]) => {
            ed.pendingScoreDeltas[voterName] = (ed.pendingScoreDeltas[voterName] || 0) + delta;
        });
        // Points for surviving this one vote -- IMPOSTOR_WIN is never in
        // play here regardless: it's reserved exclusively for a correct
        // declare (see tallyEmpossDurrDeclareVerdict), not for surviving an
        // accuse vote of any kind, "continue" or otherwise.
        if (impostorPlayer) {
            ed.pendingScoreDeltas[impostorPlayer.name] = (ed.pendingScoreDeltas[impostorPlayer.name] || 0) + 1;
        }
        return;
    }

    // The round is ending (accusation right or wrong) -- reveal everything
    // queued from earlier "continue" outcomes this round together with this
    // vote's own scoring, all at once.
    flushEmpossDurrPendingScoring(room);
    Object.entries(voterDeltas).forEach(([voterName, delta]) => {
        const voterPlayer = room.players[voterName];
        if (voterPlayer) voterPlayer.score += delta;
    });

    if (resolution.targetName !== ed.impostorName) {
        // Score-only, no badge -- surviving a wrong accusation reflects the
        // table's read, not something the impostor actually did. IMPOSTOR_WIN
        // is reserved for the one outcome that's genuinely the impostor's own
        // accomplishment: a correct declare (see tallyEmpossDurrDeclareVerdict).
        if (impostorPlayer) { impostorPlayer.score += 3; }
    }
    // Correctly-caught impostor gets 0 score for this outcome. SPYGLASS
    // itself is no longer awarded here -- updateImpostorCatchStreaks above
    // already handles it (and covers a personally-correct vote even when the
    // round's own majority got it wrong), so there's nothing outcome-specific
    // left to do in either branch.
}

// SPYGLASS now means "three correct accuse-vote calls in a row," not "caught
// them once" -- a deliberate rarity bump (mag-glass.svg's own art carries a
// baked-in "3" to match). Tracked per player across every accuse vote they
// personally cast: voting for the real impostor extends the streak; voting
// for anyone else, abstaining, or not voting at all before a timer/leave
// forces the tally breaks it -- the same "sitting it out costs you the same
// as getting it wrong" rule trivia's own STREAK already uses. A round where
// this player IS the impostor is skipped entirely (not a break, not real
// participation), so the streak survives their turn in the hot seat.
function updateImpostorCatchStreaks(room, resolution) {
    const ed = room.empossdurr;
    const isRoundEnding = resolution.type !== 'continue';
    const accusers = Object.values(room.players).filter(p => !p.left && p.name !== ed.impostorName);

    accusers.forEach(accuser => {
        const vote = ed.accuseVotes[accuser.name];
        const correct = !!vote && vote.mode === 'accuse' && vote.target === ed.impostorName;
        if (!correct) {
            accuser.impostorCatchStreak = 0;
            return;
        }
        accuser.impostorCatchStreak = (accuser.impostorCatchStreak || 0) + 1;
        if (accuser.impostorCatchStreak < 3) return;
        accuser.impostorCatchStreak = 0;
        // A "continue" outcome doesn't end the round, so awarding (and
        // thereby revealing) the badge right now would leak exactly what
        // the secret vote exists to hide -- who guessed right. Queue it the
        // same way pendingScoreDeltas already does, flushed the instant the
        // round actually ends (flushEmpossDurrPendingScoring already awards
        // any badge type generically, SPYGLASS included).
        if (isRoundEnding) {
            awardEmpossDurrBadge(accuser, 'SPYGLASS');
        } else {
            ed.pendingBadges[accuser.name] = ed.pendingBadges[accuser.name] || [];
            ed.pendingBadges[accuser.name].push('SPYGLASS');
        }
    });
}

// Sets a persistent, boolean-style EmpossDurr award the instant it's earned.
// Unlike SPEED3 (which is live/contested), every badge here is one-shot:
// once true, it stays on the leaderboard row for the rest of the game
// (cleared only on the next game-reset, alongside every other stat in
// player.awards).
function awardEmpossDurrBadge(player, type) {
    if (!player) return;
    player.awards = player.awards || {};
    player.awards[type] = 1;
}

// Applies and clears any score/badge changes queued by an earlier
// "continue" outcome this round -- called right before a round-ending event
// (a resolved accusation or a declare verdict) applies its own scoring, so
// the whole round's worth of changes lands and gets revealed in one shot.
function flushEmpossDurrPendingScoring(room) {
    const ed = room.empossdurr;
    if (!ed) return;
    Object.entries(ed.pendingScoreDeltas || {}).forEach(([name, delta]) => {
        const player = room.players[name];
        if (player) player.score += delta;
    });
    Object.entries(ed.pendingBadges || {}).forEach(([name, types]) => {
        const player = room.players[name];
        if (!player) return;
        types.forEach(type => awardEmpossDurrBadge(player, type));
    });
    ed.pendingScoreDeltas = {};
    ed.pendingBadges = {};
}

function tallyEmpossDurrAccuseVotes(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.empossdurr) return;
    // A resolution already fired and is just waiting out its reveal pause
    // before the next round starts -- ed.phase stays 'ACCUSE_VOTE' and
    // ed.accuseVotes stays populated for that whole gap, so a vote that
    // arrives late (the impostor's own decoy tap, submitted after every real
    // accuser already completed the vote) would otherwise re-satisfy the
    // "everyone's voted" check and re-tally the same votes a second time,
    // double-applying every score change. room.revealTimeout is the signal
    // that a resolution is already in flight.
    if (room.revealTimeout) return;
    clearEmpossDurrTimers(room);

    const ed = room.empossdurr;
    // The impostor isn't part of the jury -- same treatment declare-verdict
    // already gives its own vote. Real play with 4 players (1 impostor, 3
    // real accusers) found a 2/3 agreement among the actual accusers still
    // wasn't enough against a denominator of 4, effectively requiring
    // unanimity to ever resolve.
    const accusers = Object.values(room.players).filter(p => !p.left && p.name !== ed.impostorName);
    const neededForMajority = Math.floor(accusers.length / 2) + 1;

    const targetCounts = {};
    Object.entries(ed.accuseVotes).forEach(([voterName, vote]) => {
        if (voterName === ed.impostorName || vote.mode !== 'accuse') return;
        targetCounts[vote.target] = (targetCounts[vote.target] || 0) + 1;
    });

    let bestTarget = null, bestCount = 0, tie = false;
    Object.entries(targetCounts).forEach(([targetName, count]) => {
        if (count > bestCount) { bestTarget = targetName; bestCount = count; tie = false; }
        else if (count === bestCount) { tie = true; }
    });

    let resolution;
    if (bestTarget && bestCount >= neededForMajority && !tie) {
        resolution = { type: 'accuse', targetName: bestTarget };
    } else {
        resolution = { type: 'continue' };
    }

    applyEmpossDurrAccuseScoring(room, resolution);

    const activePlayersArray = Object.values(room.players).filter(p => !p.left);
    broadcastToRoom(roomCode, {
        type: 'EMPOSSDURR_ACCUSE_RESULT',
        resolution,
        impostorName: resolution.type === 'accuse' ? ed.impostorName : undefined
    });
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: activePlayersArray });

    if (resolution.type === 'accuse') {
        // Give the room a beat to actually read who got accused (and whether
        // they were right) before the next round's content overwrites it --
        // same REVEAL_DURATION_MS pause the trivia modes use between a
        // question's reveal and the next question.
        if (room.revealTimeout) clearTimeout(room.revealTimeout);
        room.revealTimeout = setTimeout(() => {
            room.revealTimeout = null;
            startEmpossDurrRound(roomCode);
        }, REVEAL_DURATION_MS);
    } else {
        // Same word, same impostor -- just re-open the floor for more talk,
        // after the same reveal pause so "the group couldn't agree" actually
        // gets read before discussion resumes.
        if (room.revealTimeout) clearTimeout(room.revealTimeout);
        room.revealTimeout = setTimeout(() => {
            room.revealTimeout = null;
            ed.phase = 'DISCUSSION';
            ed.readyToAccuse = new Set();
            ed.skipVotes = new Set();
            ed.accuseVotes = {};
            broadcastToRoom(roomCode, { type: 'EMPOSSDURR_RESUME_DISCUSSION' });
        }, REVEAL_DURATION_MS);
    }
}

// The impostor's own one-shot bet: always ends the round, win or lose. Can
// be pressed from either DISCUSSION or ACCUSE_VOTE -- it deliberately
// preempts an in-flight accuse vote (see design chat: this is what "handles
// the impostor being caught out immediately" down to the millisecond,
// something the original pass-around version had no clean way to do).
// Same 30s-or-everyone-in resolution as the accuse vote. Waits for every
// juror (every active player except the impostor) to submit a verdict.
function startEmpossDurrDeclare(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.empossdurr) return;
    clearEmpossDurrTimers(room);

    const ed = room.empossdurr;
    ed.phase = 'DECLARE_VERDICT';
    ed.declareVotes = {};
    ed.readyToAccuse = new Set();
    ed.skipVotes = new Set();
    ed.declareSecondsLeft = EMPOSSDURR_VOTE_SECONDS;

    const jurors = Object.values(room.players).filter(p => !p.left && p.name !== ed.impostorName);
    broadcastToRoom(roomCode, {
        type: 'EMPOSSDURR_DECLARE',
        impostorName: ed.impostorName,
        votedCount: 0,
        totalNeeded: jurors.length,
        secondsLeft: ed.declareSecondsLeft
    });

    ed.declareTimerInterval = setInterval(() => {
        ed.declareSecondsLeft -= 1;
        if (ed.declareSecondsLeft > 0) {
            broadcastToRoom(roomCode, { type: 'EMPOSSDURR_DECLARE_TIMER_TICK', secondsLeft: ed.declareSecondsLeft });
        } else {
            tallyEmpossDurrDeclareVerdict(roomCode);
        }
    }, 1000);
}

function tallyEmpossDurrDeclareVerdict(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.empossdurr) return;
    // Same re-entry guard as tallyEmpossDurrAccuseVotes -- a juror leaving
    // during the reveal pause recomputes a smaller jurors list, which could
    // spuriously match the already-cast declareVotes count and re-tally
    // (double-applying score) before the round actually transitions.
    if (room.revealTimeout) return;
    clearEmpossDurrTimers(room);

    const ed = room.empossdurr;
    const jurors = Object.values(room.players).filter(p => !p.left && p.name !== ed.impostorName);
    const neededForMajority = Math.floor(jurors.length / 2) + 1;

    let yesCount = 0;
    jurors.forEach(j => { if (ed.declareVotes[j.name] === 'yes') yesCount++; });
    const correct = yesCount >= neededForMajority;

    // Declaring always ends the round -- reveal anything queued from an
    // earlier "continue" outcome this round together with this verdict's
    // own scoring, same as a resolved accusation does.
    flushEmpossDurrPendingScoring(room);

    const impostorPlayer = room.players[ed.impostorName];
    if (impostorPlayer) {
        impostorPlayer.score += correct ? 5 : -2;
        if (correct) awardEmpossDurrBadge(impostorPlayer, 'IMPOSTOR_WIN');
    }

    const activePlayersArray = Object.values(room.players).filter(p => !p.left);
    broadcastToRoom(roomCode, { type: 'EMPOSSDURR_DECLARE_RESULT', correct, impostorName: ed.impostorName });
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: activePlayersArray });

    // Declaring always ends the round, right or wrong -- same reveal pause
    // as the accuse-vote result gets before the next round overwrites it.
    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        startEmpossDurrRound(roomCode);
    }, REVEAL_DURATION_MS);
}

// The one place that has to know every stat field a "fresh game" reset
// touches -- used by every reset path below (the plain lobby return, both
// "Play X Again" shortcuts) AND by a rejoining player who missed one of
// those resets entirely because they were marked left at the time (see
// player.statsEpoch / room.gameEpoch). Resets fields a given mode doesn't
// even use (categoryVote for On the Spectrum, bullseyeCount for EmpossDurr)
// -- harmless, and it means a future mode never has to remember the list.
function resetPlayerStatsForFreshGame(player) {
    player.requestedStart = false;
    player.categoryVote = null;
    player.score = 0;
    player.correctAnswers = 0;
    player.questionsFaced = 0;
    player.currentStreak = 0;
    player.timesFastest = 0;
    player.awards = {};
    player.bullseyeCount = 0;
    player.impostorCatchStreak = 0;
    player.teamActed = false; // teams: a fresh game, nothing taken part in yet
}

// Play Again: same roster, same mode, every stat cleared -- skips the mode
// election and goes straight into whatever that mode does first (its round,
// its board, or for Country Monkey its region vote, since replaying the same
// region would mostly repeat countries). One shared path for every mode so a
// new mode gets Play Again automatically -- this used to be a separate
// hand-built shortcut per mode, and only EmpossDurr and On the Spectrum ever
// got one.
function resetRoomForReplay(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    const mode = room.winningGameMode;
    // Trivi-yeah!'s Play Again keeps the topic (startGameForMode reads it).
    const replayTopic = mode === 'TRIVI_YEAH' ? room.triviaTopic : null;
    const activePlayers = clearRoomForFreshGame(room);
    room.triviaReplayTopic = replayTopic || null;

    console.log(`[Room Engine] Room ${roomCode} playing ${mode} again -- roster kept, stats cleared.`);

    // Without this the TV's Active Standings panel just keeps showing the
    // previous game's final scores until some unrelated event (a vote tally,
    // an answer) happens to redraw it -- same fix as resetRoomToLobby has.
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: activePlayers });

    startGameForMode(roomCode, mode);
}

// The Game Over screen's Play Again / Main Menu vote. A single tap used to
// reset the whole room instantly (one fast player could yank everyone off
// the leaderboard), then a majority did (still let 3 of 5 end things for
// the other 2). Now it waits for EVERYONE -- the group's already talked it
// over out loud by the time they're tapping -- with a backstop timer
// (started on the FIRST vote, not at game-over) so one player who wandered
// off can't strand the room.
// ---- Venue breaks (Randy, Oct 2026; access_codes_breaks.sql) ----
// A venue code can ask for a break between Thinking Pants rounds and after
// a Trivi-yeah! game: the TV shows the venue's big logo, the join QR code
// and the venue's notes (deals, event news, facts about the bride), never
// mid-game. No game leader: it ends on its own clock, or early once
// everyone taps "I'm back". Off unless a code turns it on.
const VENUE_BREAK_HEADSUP_SECONDS = 30;
function runVenueBreak(roomCode, then, lineupMinutes = 0) {
    const room = activeRooms[roomCode];
    if (!room) return;
    // While a lineup runs, breaks come only where it puts them (none
    // between Thinking Pants rounds), at the code's break length.
    if (room.lineupPlaying && !lineupMinutes) { then(); return; }
    const minutes = lineupMinutes || (room.venue && room.venue.breakMinutes);
    if (!minutes) { then(); return; }
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    let secondsLeft = minutes * 60;
    room.venueBreak = { resumeState: room.gameState, then, back: new Set(), secondsLeft };
    room.gameState = 'VENUE_BREAK';
    room.gameSecondsLeft = secondsLeft;
    // A home code with a lineup may have no venue settings at all.
    const venue = room.venue || {};
    broadcastToRoom(roomCode, {
        type: 'VENUE_BREAK_START',
        secondsLeft,
        notes: venue.breakNotes || [],
        venue: { name: venue.name || (venue.houseSet && venue.houseSet.label) || null, logoUrl: venue.logoUrl || null, tagline: venue.tagline || null },
        ...venueBreakTally(room)
    });
    console.log(`[Venue Break] Room ${roomCode}: ${minutes}-minute break.`);
    room.timerInterval = setInterval(() => {
        secondsLeft--;
        room.gameSecondsLeft = secondsLeft;
        if (room.venueBreak) room.venueBreak.secondsLeft = secondsLeft;
        // A heads-up so people at the bar have time to sit down: the TV
        // chimes (the opening of cat-select.wav) and says so (Randy, Oct 2026).
        if (secondsLeft === VENUE_BREAK_HEADSUP_SECONDS) broadcastToRoom(roomCode, { type: 'VENUE_BREAK_HEADSUP', secondsLeft });
        if (secondsLeft > 0) broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}` });
        else endVenueBreak(roomCode);
    }, 1000);
}

function venueBreakTally(room) {
    const active = Object.values(room.players).filter(p => !p.left);
    return { backCount: active.filter(p => room.venueBreak.back.has(p.name)).length, totalPlayers: active.length };
}

function endVenueBreak(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.venueBreak) return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    const { resumeState, then } = room.venueBreak;
    room.venueBreak = null;
    room.gameState = resumeState;
    broadcastToRoom(roomCode, { type: 'VENUE_BREAK_END' });
    then();
}

// ==========================================
// THE VENUE'S ANNOUNCEMENT (Randy, Nov 2026)
// ==========================================
// At a set time (8:00 pm, say) whatever game is on stops for the venue's
// announcement -- a post charter read aloud, a moment of silence -- with a
// flag (or the venue's picture) behind the words and the venue's own
// recorded narration, then carries on exactly where it was. From a Legion
// trivia night where the host did this by hand; Randy: a selling point.
//
// - It waits for the question on screen to finish, so nobody loses an
//   answer to it: it starts at the next moment no answer clock is running,
//   or after ANNOUNCEMENT_WAIT_LIMIT seconds regardless (answers kept,
//   clocks frozen).
// - Pausing is the timers' own (pauseRoomTimers): every clock in the room
//   stops and later picks up with the time it had left.
// - No game leader: the clock starts it, and it ends on its own. Phones
//   show it too, with nothing to tap; game input waits until it's over.
// - The time is the venue's local time (its time zone is set on /admin),
//   so a server in another zone doesn't matter.
const ANNOUNCEMENT_LEAD_MS = 3000;         // the words alone, before the narration starts
const ANNOUNCEMENT_TAIL_MS = 1500;         // a breath before the game comes back
const ANNOUNCEMENT_WAIT_LIMIT = 75;        // seconds of waiting for a question to finish (the longest clock is a 40s Doubler)
const ANNOUNCEMENT_LATE_MINUTES = 10;      // a room that opens a little after the time still gets it
const announcementZoneFormats = new Map();

// The venue's date, weekday (0 = Sunday) and minutes past midnight.
function venueLocalNow(timeZone) {
    let format = announcementZoneFormats.get(timeZone);
    if (!format) {
        try {
            format = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
        } catch (e) {
            return null;
        }
        announcementZoneFormats.set(timeZone, format);
    }
    const parts = Object.fromEntries(format.formatToParts(new Date()).map(p => [p.type, p.value]));
    return {
        date: `${parts.year}-${parts.month}-${parts.day}`,
        weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday),
        minutes: (Number(parts.hour) % 24) * 60 + Number(parts.minute)
    };
}

// Today's showing, if it's time and the room hasn't had it yet.
function announcementDueKey(room) {
    const a = room.venue && room.venue.announcement;
    if (!a || !a.on) return null;
    const now = venueLocalNow(a.timeZone);
    if (!now) return null;
    if (a.date ? now.date !== a.date : (a.days.length && !a.days.includes(now.weekday))) return null;
    const [hour, minute] = a.time.split(':').map(Number);
    const late = now.minutes - (hour * 60 + minute);
    if (late < 0 || late >= ANNOUNCEMENT_LATE_MINUTES) return null;
    const key = `${now.date} ${a.time}`;
    return room.announcementPlayed === key ? null : key;
}

// True when no answer clock is running: between questions, on a reveal,
// in the lobby, at Game Over, during a break.
function announcementGoodMoment(room) {
    const ty2 = room.triviYeahII, fw = room.finalWager, lr = room.letterRip, pf = room.profiler;
    const ots = room.onTheSpectrum, ed = room.empossdurr, fmd = room.flagMeDown;
    if (room.answerSpread) return false; // the one-second beat before a reveal
    switch (room.gameState) {
        case 'GAME_ROUND': return false; // a Trivi-yeah! or Country Monkey question is open
        case 'CATEGORY_VOTE': return false;
        case 'TRIVI_YEAH_II_ROUND': return !ty2 || !['CATEGORY_REVEAL', 'QUESTION_REVEAL', 'ANSWERING', 'DOUBLER_REVEAL', 'DOUBLER_WAGER', 'DOUBLER_SIDE_BET', 'TRAP_SET', 'TRAP_REVEAL'].includes(ty2.phase);
        case 'TRIVI_YEAH_II_FINAL_WAGER': return !fw || !['WAGER', 'ANSWER'].includes(fw.phase);
        case 'LETTER_RIP_ROUND': return !lr || !['PICK', 'SPOT_TAP', 'SPOT_FLIP', 'SPOT_LAST'].includes(lr.phase);
        case 'PROFILER_ROUND': return !pf || !['ANSWER', 'GUESS'].includes(pf.phase);
        case 'ON_THE_SPECTRUM_ROUND': return !ots || !['SET_TARGET', 'GUESSING'].includes(ots.phase);
        case 'EMPOSSDURR_ROUND': return !ed || !['ACCUSE_VOTE', 'DECLARE_VERDICT'].includes(ed.phase);
        case 'FLAG_ME_DOWN_ROUND': return !fmd || fmd.phase !== 'CLUES';
        case 'DOUBLE_TAKE_ROUND': return !room.doubleTake || room.doubleTake.phase !== 'HUNT';
        case 'PIN_DROP_ROUND': return !room.pinDrop || !['PLACE', 'SHOW', 'MOVE'].includes(room.pinDrop.phase);
        case 'MEDIUM_RARE_ROUND': return !room.mediumRare || room.mediumRare.phase !== 'PICK';
        default: return true;
    }
}

// What the TV and phones are told (no settings they don't need).
export function announcementMessage(room) {
    const a = room.announcement;
    if (!a) return null;
    return {
        type: 'ANNOUNCEMENT',
        step: a.step,                         // READ, then SILENCE if there is one
        title: a.title || '',
        text: a.text || '',
        backgroundUrl: a.backgroundUrl || null,
        narrationUrl: a.step === 'READ' ? a.narrationUrl || null : null,
        leadMs: ANNOUNCEMENT_LEAD_MS,
        silenceSeconds: a.silenceSeconds || 0,
        startedAt: a.startedAt
    };
}

function startAnnouncement(roomCode, settings, key) {
    const room = activeRooms[roomCode];
    if (!room || room.announcement) return;
    room.announcementPending = null;
    room.announcementPlayed = key;
    pauseRoomTimers(roomCode);
    const readMs = settings.narrationUrl && settings.narrationSeconds
        ? settings.narrationSeconds * 1000
        : (settings.title || settings.text ? settings.showSeconds * 1000 : 0);
    room.announcement = {
        title: settings.title, text: settings.text, backgroundUrl: settings.backgroundUrl,
        narrationUrl: settings.narrationUrl, silenceSeconds: settings.silenceSeconds,
        step: 'READ', startedAt: Date.now(), timer: null
    };
    console.log(`[Announcement] Room ${roomCode}: "${settings.title || 'announcement'}" (${Math.round(readMs / 1000)}s + ${settings.silenceSeconds}s silence).`);
    broadcastToRoom(roomCode, announcementMessage(room));
    // Its own timers run outside the room's (which are paused).
    const later = (fn, ms) => nativeSetTimeout(guardTimer(fn), ms);
    const current = room.announcement;
    const finish = () => {
        if (!activeRooms[roomCode] || room.announcement !== current) return;
        current.timer = later(() => endAnnouncement(roomCode), ANNOUNCEMENT_TAIL_MS);
    };
    current.timer = later(() => {
        if (!activeRooms[roomCode] || room.announcement !== current) return;
        if (!current.silenceSeconds) return finish();
        current.step = 'SILENCE';
        current.startedAt = Date.now();
        broadcastToRoom(roomCode, announcementMessage(room));
        current.timer = later(finish, current.silenceSeconds * 1000);
    }, ANNOUNCEMENT_LEAD_MS + readMs);
}

export function endAnnouncement(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.announcement) { resumeRoomTimers(roomCode); return; }
    if (room.announcement.timer) nativeClearTimeout(room.announcement.timer);
    room.announcement = null;
    broadcastToRoom(roomCode, { type: 'ANNOUNCEMENT_END' });
    console.log(`[Announcement] Room ${roomCode}: back to the game.`);
    resumeRoomTimers(roomCode);
}

// Once a second: is it time somewhere, and is this a good moment?
function checkAnnouncement(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || room.announcement || room.recoveringFromCrash) return;
    if (!room.announcementPending) {
        const key = announcementDueKey(room);
        if (!key) return;
        room.announcementPending = { key, settings: room.venue.announcement, waited: 0 };
    }
    const pending = room.announcementPending;
    pending.waited++;
    if (announcementGoodMoment(room) || pending.waited > ANNOUNCEMENT_WAIT_LIMIT) startAnnouncement(roomCode, pending.settings, pending.key);
}
nativeSetInterval(() => {
    Object.keys(activeRooms).forEach(code => {
        runInRoom(code, () => {
            try { checkAnnouncement(code); } catch (error) { handleRoomCrash(error, code); }
        });
    });
}, 1000);

// /admin's Play it now (testing, or the time slipped): every open room this
// code opened, at its next good moment. Also how a saved change reaches
// rooms already open. Returns how many rooms.
export function refreshAnnouncementForCode(accessCode, settings, playNow = false) {
    let rooms = 0;
    Object.entries(activeRooms).forEach(([code, room]) => {
        if (!accessCode || room.accessCode !== accessCode) return;
        rooms++;
        if (room.venue || settings) room.venue = { ...(room.venue || {}), announcement: settings };
        // Switched off: one waiting for its moment doesn't play either.
        if (!settings) room.announcementPending = null;
        if (playNow && settings && !room.announcement) room.announcementPending = { key: `now ${Date.now()}`, settings, waited: 0 };
    });
    return rooms;
}

// The bot smoke test's way in: this room, at its next good moment.
export function queueAnnouncement(roomCode, settings) {
    const room = activeRooms[roomCode];
    if (!room || room.announcement) return false;
    room.announcementPending = { key: `now ${Date.now()}`, settings, waited: 0 };
    return true;
}

function markBackFromBreak(roomCode, playerName) {
    const room = activeRooms[roomCode];
    if (!room || !room.venueBreak) return `⚠️ There's no break on right now.`;
    room.venueBreak.back.add(playerName);
    const tally = venueBreakTally(room);
    broadcastToRoom(roomCode, { type: 'VENUE_BREAK_UPDATE', ...tally });
    if (tally.backCount >= tally.totalPlayers) {
        endVenueBreak(roomCode);
        return `Everyone's back. Let's go!`;
    }
    return `Welcome back! (${tally.backCount}/${tally.totalPlayers} back)`;
}

// ---- Vote to end the game (Randy, Oct 2026) ----
// An escape hatch the room decides, not the host ("no game leader"): wrong
// mode picked, a game dragging, half the table gone. Anyone can vote from
// their phone's Room page (and take it back); once MORE than half the
// players still in the room have, it's straight back to the lobby -- Randy:
// "if people are ending a game there was some sort of discussion", so no
// standings screen. With two players that means both.
const NO_GAME_STATES = ['LOBBY', 'GAME_OVER', 'LINEUP_FINALE'];
export function endGameVoteFor(room, playerName) {
    if (!room || NO_GAME_STATES.includes(room.gameState)) return null;
    const active = Object.values(room.players).filter(p => !p.left);
    const votes = room.endVotes ? active.filter(p => room.endVotes.has(p.name)).length : 0;
    return { votes, total: active.length, needed: Math.floor(active.length / 2) + 1, mine: !!(room.endVotes && room.endVotes.has(playerName)) };
}

function castEndGameVote(roomCode, playerName, wantsEnd) {
    const room = activeRooms[roomCode];
    if (!room || NO_GAME_STATES.includes(room.gameState)) return `⚠️ There's no game to end right now.`;
    room.endVotes = room.endVotes || new Set();
    if (wantsEnd) room.endVotes.add(playerName); else room.endVotes.delete(playerName);
    const tally = endGameVoteFor(room, playerName);
    broadcastToRoom(roomCode, { type: 'END_VOTE_UPDATE', votes: tally.votes, total: tally.total, needed: tally.needed });
    if (tally.votes >= tally.needed) {
        console.log(`[Room Engine] Room ${roomCode}: ${tally.votes} of ${tally.total} voted to end the game -- back to the lobby.`);
        recordModeStat(room.winningGameMode, { answers: 1 });
        room.statsGameStartedAt = null;
        resetRoomToLobby(roomCode);
        return `The room voted to end the game. Back to the lobby!`;
    }
    return wantsEnd ? `Vote counted (${tally.votes} of ${tally.needed} needed).` : `Vote taken back.`;
}

function castReturnToLobbyVote(roomCode, playerName, action) {
    const room = activeRooms[roomCode];
    if (!room) return null;
    if (room.lineupPlaying) return castLineupNextVote(roomCode, playerName);
    if (!room.returnVotes) room.returnVotes = new Map();
    room.returnVotes.set(playerName, action);

    const activePlayers = Object.values(room.players).filter(p => !p.left);
    // The split, not just a count (Randy, Nov 2026: in a bigger room people
    // can't tell each other what they want, so the TV shows it).
    const split = { playAgain: 0, mainMenu: 0 };
    room.returnVotes.forEach(a => { if (a === 'PLAY_AGAIN') split.playAgain++; else split.mainMenu++; });
    broadcastToRoom(roomCode, {
        type: 'RETURN_VOTE_UPDATE',
        votedCount: room.returnVotes.size,
        totalNeeded: activePlayers.length,
        ...split
    });

    if (activePlayers.every(p => room.returnVotes.has(p.name))) {
        resolveReturnToLobbyVote(roomCode);
        return `Everyone's in. Moving on!`;
    }

    if (!room.returnVoteTimeout) {
        room.returnVoteTimeout = setTimeout(() => resolveReturnToLobbyVote(roomCode), GAME_OVER_RETURN_VOTE_SECONDS * 1000);
    }
    return `Vote recorded (${room.returnVotes.size}/${activePlayers.length}). Moves on once everyone's voted, or ${GAME_OVER_RETURN_VOTE_SECONDS}s after the first vote.`;
}

// A lineup game's Game Over: "Next game" from everyone moves on early
// (the clock does it anyway, LINEUP_GAME_OVER_SECONDS).
function castLineupNextVote(roomCode, playerName) {
    const room = activeRooms[roomCode];
    if (!room.returnVotes) room.returnVotes = new Map();
    room.returnVotes.set(playerName, 'START');
    const activePlayers = Object.values(room.players).filter(p => !p.left);
    broadcastToRoom(roomCode, { type: 'RETURN_VOTE_UPDATE', votedCount: room.returnVotes.size, totalNeeded: activePlayers.length, playAgain: 0, mainMenu: room.returnVotes.size, lineup: true });
    if (activePlayers.every(p => room.returnVotes.has(p.name))) {
        finishLineupGame(roomCode);
        return `Everyone's ready. Moving on!`;
    }
    return `Ready (${room.returnVotes.size}/${activePlayers.length}).`;
}

// Play Again needs STRICTLY more votes than Main Menu; a tie goes to the
// lobby, since it's always a valid choice whatever the last game was.
// Anyone who never voted simply isn't counted. Only ever called with at
// least one vote already cast -- either castReturnToLobbyVote just added
// one, or the backstop timer only starts once the first vote lands.
function resolveReturnToLobbyVote(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.returnVotes || room.returnVotes.size === 0) return;
    if (room.returnVoteTimeout) { clearTimeout(room.returnVoteTimeout); room.returnVoteTimeout = null; }

    const counts = { START: 0, PLAY_AGAIN: 0 };
    room.returnVotes.forEach(action => { if (action in counts) counts[action]++; });
    room.returnVotes = new Map();

    const next = () => {
        if (counts.PLAY_AGAIN > counts.START) resetRoomForReplay(roomCode);
        else resetRoomToLobby(roomCode);
    };
    // After the venue's Trivi-yeah!, the room has decided what's next; a
    // venue break (if the code has one) comes first.
    if (room.winningGameMode === 'TRIVI_YEAH') runVenueBreak(roomCode, next);
    else next();
}

// ---------- A pub night's running tally (Randy, Nov 2026) ----------
// "That could differentiate this platform from others." Each game played to
// the end at a pub adds placement points -- 10, 7, 5, 3, 2 for the top
// five, 1 for everyone else who finished -- so the night has one standing
// across different games (raw scores aren't comparable between modes). A
// game ended early by the room's vote doesn't count (it never reaches
// endGame). Room memory only, like everything else about players: it ends
// with the room. Every room keeps a tally (Randy, Nov 2026: the family
// played MORE to change theirs; it used to be pub rooms only).
const NIGHT_TALLY_POINTS = [10, 7, 5, 3, 2];
const NIGHT_TALLY_FINISHER_POINTS = 1;
function addToNightTally(room, roomCode, finalStandings) {
    if (!finalStandings.length) return;
    room.nightTally = room.nightTally || {};
    finalStandings.forEach((p, i) => {
        room.nightTally[p.name] = (room.nightTally[p.name] || 0) + (NIGHT_TALLY_POINTS[i] ?? NIGHT_TALLY_FINISHER_POINTS);
    });
    room.nightGames = (room.nightGames || 0) + 1;
    // Easter eggs (Randy and his oldest daughter, Nov 28 2026): the last
    // winner's name can stand in for "Rando" in the TV's lobby title, and
    // three wins in a row earns a hat trick (the muscle icon beside the
    // name in tonight's standings, for the rest of the night).
    const winner = finalStandings[0].name;
    room.lastWinner = winner;
    room.winStreak = room.winStreak && room.winStreak.name === winner ? { name: winner, count: room.winStreak.count + 1 } : { name: winner, count: 1 };
    room.hatTricks = room.hatTricks || [];
    if (room.winStreak.count >= 3 && !room.hatTricks.includes(winner)) room.hatTricks.push(winner);
    broadcastToRoom(roomCode, nightTallyMessage(room));
}
export function nightTallyMessage(room) {
    return { type: 'NIGHT_TALLY', tally: room.nightTally || {}, games: room.nightGames || 0, lastWinner: room.lastWinner || null, hatTricks: room.hatTricks || [], afterHours: !!room.afterHours };
}
// The phone's Tonight page (Randy, Nov 30 2026: "something a pub crowd
// might like"): the whole night's tally, everyone in it, since the TV's
// rail stops at 8 and shows the game's scores mid-game. It only changes
// when a game ends, so it can't give anything away; the phone gets it only
// when the version (games finished tonight) moves. null until a game has
// finished (the page stays hidden until then).
export function nightBoardVersion(room) {
    return room && room.nightGames ? `${room.afterHours ? 'after-' : ''}${room.nightGames}` : null;
}
export function nightBoardFor(room) {
    if (!room || !room.nightGames || !room.nightTally) return null;
    const hatTricks = room.hatTricks || [];
    const players = Object.entries(room.nightTally)
        .sort((a, b) => b[1] - a[1])
        .map(([name, points]) => ({ name, points, emoji: (room.players[name] && room.players[name].emoji) || null, hatTrick: hatTricks.includes(name) }));
    const teamTally = room.teamTally || {};
    const teams = Object.entries(teamTally)
        .sort((a, b) => b[1] - a[1])
        .map(([id, points]) => {
            const t = room.teams && room.teams[id];
            return { id, points, name: t ? t.name : 'A team', avatar: t ? t.avatar : null };
        });
    return { games: room.nightGames, players, teams, afterHours: !!room.afterHours };
}

// One phone's place in tonight's tally (null when there isn't one).
export function nightTallyFor(room, playerName) {
    const tally = room && room.nightTally;
    if (!tally || !(playerName in tally)) return null;
    const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    return { points: tally[playerName], rank: ranked.findIndex(([n]) => n === playerName) + 1, of: ranked.length, games: room.nightGames || 0, afterHours: !!room.afterHours };
}

// ---------- Teams (Randy and his son, Nov 2026) ----------
// Everyone still plays on their own phone; a team's score for each scoring
// moment is the AVERAGE of the members who took part in it, so "if you
// don't know, don't answer" (a wrong answer pulls the team down, sitting
// it out doesn't). Pub first, then the living room:
//   * The access code decides whether teams exist (teams_mode): ROOM puts a
//     Teams yes/no switch on every phone in the lobby (more than half saying
//     yes turns teams on, and it sticks until the room votes it off),
//     ALWAYS plays every game in teams, OFF never.
//   * "Start a team" gives a random two-word name and a random avatar (no
//     rerolls -- Randy: "that would take the fun out of it"); everyone else
//     taps the team they want to join, up to the code's cap (7 by default,
//     Randy: "lucky"). A lone player is a team of one.
//   * Switching is free in the lobby and locked during a game. Anyone who
//     hasn't picked by the time a game starts (or joins mid-game) goes to
//     the smallest team with room.
//   * A team owns what it earned: points stay with the team when a member
//     leaves or switches, and a team that empties keeps its place in
//     tonight's standings. Each player's own score and tally go wherever
//     they go. All room memory, gone when the room closes.
//   * Profiler, EmpossDurr and On the Spectrum are about individuals: they
//     stay individual even on a teams night.
// Shuffled teams were talked through and skipped for now (Randy, Nov 27).
const TEAM_SOLO_MODES = new Set(['PROFILER', 'EMPOSSDURR', 'ON_THE_SPECTRUM']);
// Family-friendly on purpose: a random pair must never land on anything rude.
// Team names: two random words (Randy, Nov 2026; family-safe). Grown to
// about 100 x 100 and much sillier on Nov 29 2026 (the family liked the
// names but wanted "more variety and much more silliness"): ~10,000 names.
const TEAM_WORDS_FIRST = [
    'Velvet', 'Turbo', 'Cosmic', 'Mighty', 'Sneaky', 'Jolly', 'Golden', 'Fuzzy', 'Electric', 'Midnight',
    'Rusty', 'Sparkly', 'Thunder', 'Crispy', 'Wobbly', 'Brave', 'Clever', 'Dapper', 'Lucky', 'Speedy',
    'Soggy', 'Grumpy', 'Wiggly', 'Unbothered', 'Suspicious', 'Caffeinated', 'Sleepy', 'Sassy', 'Dramatic', 'Fancy',
    'Hangry', 'Bashful', 'Spicy', 'Squishy', 'Clumsy', 'Feral', 'Majestic', 'Questionable', 'Overcooked', 'Unhinged',
    'Sweaty', 'Chunky', 'Bumbling', 'Fabulous', 'Gassy', 'Moody', 'Nervous', 'Peckish', 'Rowdy', 'Smug',
    'Tipsy', 'Toasty', 'Wacky', 'Zany', 'Bewildered', 'Chatty', 'Dizzy', 'Fluffy', 'Giggly', 'Grouchy',
    'Hyper', 'Jiggly', 'Lumpy', 'Mischievous', 'Noisy', 'Pompous', 'Puffy', 'Rambunctious', 'Scrappy', 'Shady',
    'Slippery', 'Snooty', 'Sticky', 'Stinky', 'Tangled', 'Tubby', 'Twitchy', 'Wonky', 'Yodeling', 'Zippy',
    'Breezy', 'Cheeky', 'Frosty', 'Groovy', 'Jazzy', 'Plucky', 'Quirky', 'Salty', 'Snappy', 'Zesty',
    'Neon', 'Royal', 'Tiny', 'Wild', 'Saucy', 'Sparkling', 'Disco', 'Bouncy', 'Crunchy', 'Flappy'
];
const TEAM_WORDS_SECOND = [
    'Walrus', 'Pickles', 'Penguins', 'Waffles', 'Llamas', 'Comets', 'Otters', 'Noodles', 'Badgers', 'Pretzels',
    'Owls', 'Turtles', 'Biscuits', 'Moose', 'Pancakes', 'Foxes', 'Dumplings', 'Yetis', 'Muffins', 'Narwhals',
    'Meatloaves', 'Spatulas', 'Goblins', 'Toasters', 'Hiccups', 'Potatoes', 'Burritos', 'Gerbils', 'Kazoos', 'Nachos',
    'Pigeons', 'Goats', 'Turnips', 'Socks', 'Wombats', 'Trolls', 'Sasquatches', 'Platypuses', 'Lemurs', 'Ducklings',
    'Hamsters', 'Cupcakes', 'Squirrels', 'Mittens', 'Geckos', 'Sloths', 'Puffins', 'Dragons', 'Raccoons', 'Bagels',
    'Pumpkins', 'Ferrets', 'Beagles', 'Teapots', 'Kittens', 'Tacos', 'Beavers', 'Meatballs', 'Hedgehogs', 'Nuggets',
    'Flamingos', 'Gnomes', 'Lobsters', 'Pirates', 'Robots', 'Wizards', 'Koalas', 'Sprinkles', 'Bison', 'Sardines',
    'Llamacorns', 'Hippos', 'Chickens', 'Doughnuts', 'Pickleballs', 'Marshmallows', 'Unicorns', 'Alpacas', 'Armadillos', 'Zucchinis',
    'Grandmas', 'Goldfish', 'Chipmunks', 'Jellybeans', 'Accordions', 'Bananas', 'Slippers', 'Snorkels', 'Rutabagas', 'Tater Tots',
    'Fruitcakes', 'Moonpies', 'Pandas', 'Possums', 'Corndogs', 'Scarecrows', 'Toucans', 'Yaks', 'Hot Dogs', 'Lightbulbs'
];
// Team badges: a colored shape, never one of the players' drawn avatars
// (Randy, Nov 29 2026: the eye went to the individual avatars). Colors go
// first, so the first six teams are six colors; then shapes. Drawn by
// avatarHtml in public/avatars.js from "tb:<color>-<shape>".
const TEAM_BADGE_COLORS = ['orange', 'blue', 'purple', 'pink', 'cyan', 'cream'];
const TEAM_BADGE_SHAPES = ['circle', 'square', 'triangle', 'diamond', 'hexagon', 'star'];
function pickTeamBadge(room) {
    const used = new Set(Object.values(room.teams || {}).map(t => t.avatar));
    const usedColors = new Set([...used].map(a => (/^tb:([a-z]+)-/.exec(a || '') || [])[1]).filter(Boolean));
    const usedShapes = new Set([...used].map(a => (/^tb:[a-z]+-([a-z]+)$/.exec(a || '') || [])[1]).filter(Boolean));
    const pick = list => list[Math.floor(Math.random() * list.length)];
    const freeColors = TEAM_BADGE_COLORS.filter(c => !usedColors.has(c));
    const freeShapes = TEAM_BADGE_SHAPES.filter(sh => !usedShapes.has(sh));
    const color = pick(freeColors.length ? freeColors : TEAM_BADGE_COLORS);
    let shape = pick(freeShapes.length ? freeShapes : TEAM_BADGE_SHAPES);
    // Past six teams: any color/shape pair nobody has yet.
    if (used.has(`tb:${color}-${shape}`)) {
        const free = TEAM_BADGE_COLORS.flatMap(c => TEAM_BADGE_SHAPES.map(sh => `tb:${c}-${sh}`)).filter(b => !used.has(b));
        if (free.length) return pick(free);
    }
    return `tb:${color}-${shape}`;
}

// Who has voted in the lobby, for the TV rail's dots (Randy, Nov 29 2026:
// see who's holding the room up, like the answered dots in a game).
function lobbyVoters(room) {
    return Object.values(room.players || {}).filter(p => !p.left && p.vote && room.votes && room.votes[p.vote] !== undefined).map(p => p.name);
}

function teamsAvailable(room) {
    return !!room && (room.teamsMode === 'ROOM' || room.teamsMode === 'ALWAYS');
}
// Teams are on for this room (the room voted them on, or the code says always).
export function teamsActive(room) {
    if (!teamsAvailable(room)) return false;
    return room.teamsMode === 'ALWAYS' || !!room.teamsOn;
}
// This game is scored by team (teams are on, and it isn't a social mode).
function teamsScoreThisGame(room) {
    return teamsActive(room) && !!room.winningGameMode && !TEAM_SOLO_MODES.has(room.winningGameMode);
}
function teamMembers(room, teamId) {
    return Object.values(room.players).filter(p => !p.left && p.teamId === teamId);
}
function createTeam(room) {
    room.teams = room.teams || {};
    room.teamSeq = (room.teamSeq || 0) + 1;
    const used = new Set(Object.values(room.teams).map(t => t.name));
    let name = '';
    for (let tries = 0; tries < 50; tries++) {
        name = `${TEAM_WORDS_FIRST[Math.floor(Math.random() * TEAM_WORDS_FIRST.length)]} ${TEAM_WORDS_SECOND[Math.floor(Math.random() * TEAM_WORDS_SECOND.length)]}`;
        if (!used.has(name)) break;
    }
    const id = `t${room.teamSeq}`;
    room.teams[id] = { id, name, avatar: pickTeamBadge(room), createdAt: Date.now() };
    return room.teams[id];
}
// The smallest team with room for one more; a new team when all are full.
function teamForStraggler(room) {
    const open = Object.values(room.teams || {})
        .map(t => ({ t, n: teamMembers(room, t.id).length }))
        .filter(x => x.n > 0 && x.n < (room.teamSizeMax || 7))
        .sort((a, b) => a.n - b.n || a.t.createdAt - b.t.createdAt);
    return open.length ? open[0].t : createTeam(room);
}
// Before a game (and for anyone joining mid-game): everyone gets a team.
function placeTeamlessPlayers(room) {
    if (!teamsActive(room)) return;
    Object.values(room.players).filter(p => !p.left).forEach(p => {
        if (!p.teamId || !room.teams || !room.teams[p.teamId]) p.teamId = teamForStraggler(room).id;
    });
}

// The team scores for the game being played, kept in step with the
// players' scores at every scoreboard update. A member "took part" in a
// scoring moment if their score moved or they sent the game an answer
// since the last update (see markTeamAction).
function updateTeamScores(room) {
    if (!teamsScoreThisGame(room) || room.gameState === 'LOBBY') return;
    const epoch = room.gameEpoch || 0;
    if (!room.teamGame || room.teamGame.epoch !== epoch || room.teamGame.mode !== room.winningGameMode) {
        // A new game: every score started at 0.
        room.teamGame = { epoch, mode: room.winningGameMode, scores: {}, snap: {} };
    }
    const tg = room.teamGame;
    const byTeam = {};
    Object.values(room.players).forEach(p => {
        const before = tg.snap[p.name] || 0;
        const delta = (p.score || 0) - before;
        tg.snap[p.name] = p.score || 0;
        const tookPart = delta !== 0 || p.teamActed;
        p.teamActed = false;
        if (!p.teamId || !tookPart) return;
        (byTeam[p.teamId] = byTeam[p.teamId] || []).push(delta);
    });
    Object.entries(byTeam).forEach(([teamId, deltas]) => {
        const avg = deltas.reduce((a, b) => a + b, 0) / deltas.length;
        tg.scores[teamId] = Math.round((tg.scores[teamId] || 0) + avg);
    });
}
// A game answer from this player (any in-game input but the room's own
// controls: leave, vote to end, start, play again, I'm back, teams).
function markTeamAction(room, player, text) {
    if (!teamsScoreThisGame(room) || !player) return;
    if (['LOBBY', 'GAME_OVER', 'VENUE_BREAK', 'CATEGORY_VOTE', 'LINEUP_FINALE'].includes(room.gameState)) return;
    if (/^(LEAVE|START|PLAY_AGAIN|BACK|ENDVOTE|TEAMS?\b)/i.test(text)) return;
    player.teamActed = true;
}
function teamStandings(room) {
    const scores = (room.teamGame && room.teamGame.epoch === (room.gameEpoch || 0) && room.teamGame.mode === room.winningGameMode) ? room.teamGame.scores : {};
    return Object.values(room.teams || {})
        .map(t => ({ id: t.id, name: t.name, avatar: t.avatar, score: scores[t.id] || 0,
            members: teamMembers(room, t.id).map(p => ({ name: p.name, emoji: p.emoji || null })) }))
        .filter(t => t.members.length || t.score)
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
// The TV's view of the room's teams.
export function teamsMessage(room) {
    const active = Object.values(room.players).filter(p => !p.left);
    return {
        type: 'TEAMS_UPDATE',
        available: teamsAvailable(room),
        always: room.teamsMode === 'ALWAYS',
        on: teamsActive(room),
        scoring: teamsScoreThisGame(room) && room.gameState !== 'LOBBY',
        yes: active.filter(p => p.teamsPref).length,
        total: active.length,
        teams: teamsActive(room) ? teamStandings(room) : [],
        tally: room.teamTally || {}
    };
}
function broadcastTeams(roomCode) {
    const room = activeRooms[roomCode];
    if (room && teamsAvailable(room)) broadcastToRoom(roomCode, teamsMessage(room));
}
// One phone's view: the switch, its team, and (in the lobby) the teams to pick.
export function teamsStatusFor(room, playerName) {
    if (!teamsAvailable(room)) return null;
    const me = room.players[playerName];
    const on = teamsActive(room);
    const myTeam = on && me && me.teamId && room.teams && room.teams[me.teamId] ? room.teams[me.teamId] : null;
    const tally = room.teamTally || {};
    let tonight = null;
    if (myTeam && myTeam.id in tally) {
        const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1]);
        tonight = { points: tally[myTeam.id], rank: ranked.findIndex(([id]) => id === myTeam.id) + 1, of: ranked.length };
    }
    return {
        always: room.teamsMode === 'ALWAYS',
        on,
        myPref: !!(me && me.teamsPref),
        yes: Object.values(room.players).filter(p => !p.left && p.teamsPref).length,
        total: Object.values(room.players).filter(p => !p.left).length,
        canSwitch: on && room.gameState === 'LOBBY',
        sizeMax: room.teamSizeMax || 7,
        myTeam: myTeam ? { id: myTeam.id, name: myTeam.name, avatar: myTeam.avatar } : null,
        tonight,
        list: on && room.gameState === 'LOBBY'
            ? Object.values(room.teams || {}).map(t => ({ id: t.id, name: t.name, avatar: t.avatar,
                members: teamMembers(room, t.id).map(p => ({ name: p.name, emoji: p.emoji || null })) }))
                .filter(t => t.members.length)
            : []
    };
}
// The phone's team commands: TEAMS YES|NO (the lobby switch), TEAM NEW,
// TEAM JOIN <id>. Returns a reply, or null when it isn't a team command.
function handleTeamCommand(roomCode, player, text) {
    const room = activeRooms[roomCode];
    const m = /^(TEAMS (YES|NO)|TEAM NEW|TEAM JOIN (\S+))$/i.exec(text);
    if (!m) return null;
    if (!teamsAvailable(room)) return "⚠️ Teams aren't on for this room.";
    if (room.gameState !== 'LOBBY') return '⚠️ Teams can change in the lobby, between games.';
    const word = m[1].toUpperCase();
    if (word.startsWith('TEAMS ')) {
        if (room.teamsMode === 'ALWAYS') return 'This room always plays in teams.';
        player.teamsPref = word === 'TEAMS YES';
        const active = Object.values(room.players).filter(p => !p.left);
        // More than half, like every other room vote. Sticky: it's only
        // re-counted when someone flips their switch, not when people leave.
        room.teamsOn = active.filter(p => p.teamsPref).length > active.length / 2;
        broadcastTeams(roomCode);
        return room.teamsOn ? 'Teams are on.' : (player.teamsPref ? 'Your vote for teams is in.' : 'Your vote is in.');
    }
    if (!teamsActive(room)) return "⚠️ Teams aren't on right now.";
    if (word === 'TEAM NEW') {
        const team = createTeam(room);
        player.teamId = team.id;
        broadcastTeams(roomCode);
        return `You started ${team.name}.`;
    }
    const team = room.teams && room.teams[m[3]];
    if (!team) return "⚠️ That team isn't here any more.";
    if (player.teamId === team.id) return `You're on ${team.name}.`;
    if (teamMembers(room, team.id).length >= (room.teamSizeMax || 7)) return `⚠️ ${team.name} is full.`;
    player.teamId = team.id;
    broadcastTeams(roomCode);
    return `You joined ${team.name}.`;
}
// A game played to the end: team placements join tonight's team tally,
// with the same 10, 7, 5, 3, 2, 1 points players get.
function addToTeamTally(room, roomCode) {
    if (!teamsScoreThisGame(room)) return;
    updateTeamScores(room);
    const standings = teamStandings(room).filter(t => t.members.length);
    if (!standings.length) return;
    room.teamTally = room.teamTally || {};
    standings.forEach((t, i) => {
        room.teamTally[t.id] = (room.teamTally[t.id] || 0) + (NIGHT_TALLY_POINTS[i] ?? NIGHT_TALLY_FINISHER_POINTS);
    });
    broadcastTeams(roomCode);
}


// Releases a room entirely -- broadcasts the TV back to its gateway/lobby-code
// screen and frees the room code for reuse. Used both when the last active
// player leaves (see the LEAVE handler) and by the admin force-reset endpoint.
export function closeRoom(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return false;
    if (room.timerInterval) clearInterval(room.timerInterval);
    if (room.lobbyTimerInterval) clearInterval(room.lobbyTimerInterval);
    if (room.categoryTimerInterval) clearInterval(room.categoryTimerInterval);
    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    if (room.returnVoteTimeout) clearTimeout(room.returnVoteTimeout);
    if (room.emptyRoomTimeout) clearTimeout(room.emptyRoomTimeout);
    clearOnTheSpectrumTimers(room);
    clearEmpossDurrTimers(room);
    if (room.announcement && room.announcement.timer) nativeClearTimeout(room.announcement.timer);
    broadcastToRoom(roomCode, { type: 'ROOM_CLOSED' });
    delete activeRooms[roomCode];
    clearAllRoomTimers(roomCode);
    return true;
}

// Wipes every game-specific stat and timer clean while keeping the room code
// and roster intact (nobody rescans a QR code or retypes their name), per
// the explicit "no score/badges/streaks carry over" design: what comes next
// is a fresh game, not a running Game Night total. Shared by
// resetRoomToLobby and resetRoomForReplay. Returns the active players.
function clearRoomForFreshGame(room) {
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.categoryTimerInterval) { clearInterval(room.categoryTimerInterval); room.categoryTimerInterval = null; }
    if (room.categoryTimeout) { clearTimeout(room.categoryTimeout); room.categoryTimeout = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    if (room.returnVoteTimeout) { clearTimeout(room.returnVoteTimeout); room.returnVoteTimeout = null; }
    if (room.answerSpread) { clearTimeout(room.answerSpread.timeout); room.answerSpread = null; }
    room.returnVotes = new Map();
    room.venueBreak = null;
    room.endVotes = new Set();
    clearOnTheSpectrumTimers(room);
    clearEmpossDurrTimers(room);

    room.activeQuestionData = null;
    room.currentQuestionData = null;
    room.activeDeckName = null;
    room.activeCategoryKey = null;
    room.answers = {};
    room.answerOrder = [];
    room.questionBank = [];
    room.questionGroups = {};
    room.currentQuestionIndex = -1;
    room.askedQuestionIds = new Set();
    room.categoryVotes = {};
    room.empossdurr = null;
    room.onTheSpectrum = null;
    room.triviYeahII = null;
    room.finalWager = null;
    room.profiler = null;
    room.profilerOnExpire = null;
    room.flagMeDown = null;
    room.letterRip = null;
    room.mediumRare = null;
    room.doubleTake = null;
    room.pinDrop = null;

    const activePlayers = Object.values(room.players).filter(p => !p.left);
    // Bumping this marks "a fresh game started" -- a player who left before
    // this reset and rejoins afterward gets caught by the epoch mismatch in
    // the join handler and reset then too, instead of carrying a stale score
    // into whatever this room plays next.
    room.gameEpoch = (room.gameEpoch || 0) + 1;
    activePlayers.forEach(player => {
        resetPlayerStatsForFreshGame(player);
        player.statsEpoch = room.gameEpoch;
    });
    return activePlayers;
}

// Main Menu from Game Over: back to the mode election. Mode votes are the
// one thing left untouched -- they're cast once at join time with no
// separate "change your vote" command, so clearing them would leave a
// player with no way to ever vote again.
function resetRoomToLobby(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    const activePlayers = clearRoomForFreshGame(room);
    room.gameState = 'LOBBY';
    room.winningGameMode = null;
    // A lineup game is done, however it ended (played out, the room's vote
    // to end it, a game that couldn't load): on to the next one.
    if (room.lineupGameOverTimer) { clearTimeout(room.lineupGameOverTimer); room.lineupGameOverTimer = null; }
    if (room.lineupPlaying) {
        room.lineupPlaying = false;
        room.itineraryIndex = (room.itineraryIndex || 0) + 1;
        // The lineup's last game: the night's official end (the finale),
        // then after hours in the same room.
        if (!lineupActive(room) && room.nightGames && !room.afterHours) {
            startLineupFinale(roomCode);
            return;
        }
    }

    room.votes = emptyModeVotes(room);
    activePlayers.forEach(player => {
        if (room.votes[player.vote] !== undefined) room.votes[player.vote]++;
    });

    console.log(`[Room Engine] Room ${roomCode} returned to the lobby for a fresh game -- roster kept, all stats cleared.`);

    broadcastToRoom(roomCode, { type: 'RETURN_TO_LOBBY' });
    broadcastToRoom(roomCode, { type: 'VOTE_UPDATE', votes: room.votes, totalVotes: activePlayers.length, voters: lobbyVoters(room) });
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: activePlayers });

    room.lobbyWaitingForVote = false;
    broadcastLineup(roomCode);
    const seconds = lobbySecondsFor(room);
    startLobbyCountdown(roomCode, seconds);
    broadcastToRoom(roomCode, { type: 'LOBBY_TIMER_TICK', secondsLeft: `${seconds} s` });
}

// ---------- The night's finale and after hours (Randy, Nov 30 2026) ----------
// A league would need a defined end of the evening, so the lineup is the
// official night: its last game is the final whistle. The TV shows
// "Tonight's winners" (the top 3 of the night's tally, frozen: the night's
// result), and every phone asks "Keep playing?" for 30 seconds. Whoever taps
// stays; whoever doesn't is moved out of the room (one tap on Rejoin brings
// them back). That clears phones left in pockets without a re-scan (Randy
// weighed a second room: a re-scan clears them too, but it's friction, and
// someone would have to open it). Then the room carries on as after hours:
// normal voting with a fresh tally, titled "After hours", which never counts
// toward the night (nobody pads a league standing at 11 pm).
const LINEUP_FINALE_SECONDS = 30; // Randy: 30s, and the finale holds for all of it
function lineupFinaleMessage(room) {
    const f = room.lineupFinale;
    const tally = f.tally;
    const players = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([name, points]) => ({ name, score: points, emoji: (room.players[name] && room.players[name].emoji) || null }));
    const teams = Object.entries(f.teamTally || {}).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([id, points]) => ({ name: room.teams && room.teams[id] ? room.teams[id].name : 'A team', emoji: room.teams && room.teams[id] ? room.teams[id].avatar : null, score: points }));
    const venue = room.venue && (room.venue.name || room.venue.logoUrl)
        ? { name: room.venue.name || null, logoUrl: room.venue.logoUrl || null, tagline: room.venue.tagline || null } : null;
    return { type: 'LINEUP_FINALE', players, teams, venue, ...lineupFinaleTally(room) };
}
function lineupFinaleTally(room) {
    const active = Object.values(room.players).filter(p => !p.left);
    return { keptCount: active.filter(p => room.lineupFinale.kept.has(p.name)).length, totalPlayers: active.length, secondsLeft: room.lineupFinale.secondsLeft };
}
function startLineupFinale(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;
    room.gameState = 'LINEUP_FINALE';
    room.lineupFinale = {
        tally: { ...(room.nightTally || {}) },
        teamTally: { ...(room.teamTally || {}) },
        games: room.nightGames || 0,
        kept: new Set(),
        // Anyone who arrives during the finale came to play: they stay.
        roster: new Set(Object.values(room.players).filter(p => !p.left).map(p => p.name)),
        secondsLeft: LINEUP_FINALE_SECONDS
    };
    console.log(`[Lineup] Room ${roomCode}: the lineup is done. Tonight's winners, then after hours.`);
    broadcastToRoom(roomCode, lineupFinaleMessage(room));
    if (room.lobbyTimerInterval) { clearInterval(room.lobbyTimerInterval); room.lobbyTimerInterval = null; }
    room.timerInterval = setInterval(() => {
        const f = room.lineupFinale;
        if (!f) return;
        f.secondsLeft--;
        room.gameSecondsLeft = f.secondsLeft;
        if (f.secondsLeft > 0) broadcastToRoom(roomCode, { type: 'LINEUP_FINALE_UPDATE', ...lineupFinaleTally(room) });
        else endLineupFinale(roomCode);
    }, 1000);
}
function keepPlaying(roomCode, playerName) {
    const room = activeRooms[roomCode];
    if (!room || !room.lineupFinale) return `⚠️ Nothing to answer right now.`;
    room.lineupFinale.kept.add(playerName);
    broadcastToRoom(roomCode, { type: 'LINEUP_FINALE_UPDATE', ...lineupFinaleTally(room) });
    return `You're in. More games in a moment.`;
}
function endLineupFinale(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.lineupFinale) return;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    const f = room.lineupFinale;
    room.lineupFinale = null;
    // The roll call: whoever didn't tap (and was here when it started) is
    // moved out, exactly as if they'd tapped Leave Room.
    Object.values(room.players).forEach(p => {
        if (!p.left && f.roster.has(p.name) && !f.kept.has(p.name)) { p.left = true; p.requestedStart = false; }
    });
    // After hours: a fresh tally (the night's is the finale's, frozen).
    room.afterHours = true;
    room.nightTally = {};
    room.nightGames = 0;
    room.teamTally = {};
    room.hatTricks = [];
    room.winStreak = null;
    broadcastToRoom(roomCode, nightTallyMessage(room));
    broadcastTeams(roomCode);
    const stayed = Object.values(room.players).filter(p => !p.left).length;
    console.log(`[Lineup] Room ${roomCode}: after hours, ${stayed} stayed.`);
    if (!stayed) {
        // Nobody stayed: the night's over; the room closes like any empty room.
        room.gameState = 'LOBBY';
        if (room.emptyRoomTimeout) clearTimeout(room.emptyRoomTimeout);
        room.emptyRoomTimeout = setTimeout(() => { room.emptyRoomTimeout = null; closeRoom(roomCode); }, ROOM_EMPTY_GRACE_MS);
        broadcastToRoom(roomCode, { type: 'RETURN_TO_LOBBY' });
        broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: [] });
        return;
    }
    resetRoomToLobby(roomCode);
}
export function lineupFinaleStatusFor(room, playerName) {
    if (!room || !room.lineupFinale) return null;
    const f = room.lineupFinale;
    const ranked = Object.entries(f.tally).sort((a, b) => b[1] - a[1]);
    const i = ranked.findIndex(([n]) => n === playerName);
    return { kept: f.kept.has(playerName), rank: i >= 0 ? i + 1 : null, points: i >= 0 ? ranked[i][1] : null, of: ranked.length, games: f.games, ...lineupFinaleTally(room) };
}
export function lineupFinaleSnapshot(room) {
    return room && room.lineupFinale ? lineupFinaleMessage(room) : null;
}

// The lobby's clock: between lineup games a short "Up next" beat; the first
// lineup game (the room still filling) and free-for-all voting get the
// full lobby clock.
function lobbySecondsFor(room) {
    return lineupActive(room) && room.itineraryIndex > 0 ? LINEUP_LOBBY_SECONDS : LOBBY_SECONDS;
}

// ==========================================
// PHASE 3D: PROFILER ENGINE
// (how well do you know each other)
// ==========================================
// Each round: everyone privately answers a personality/values question, the
// TV posts ONE answer that was given ("2 of you said: Gentle truth"), and
// everyone picks exactly that many people they think said it. Detective
// points for reading people, open-book points for being read -- so answering
// honestly pays, and lying only hurts yourself. Home mode: it only works
// among people who know each other, so it needs at least 4 players to start.

const PROFILER_MIN_PLAYERS = 4; // with 3, every post is close to a coin flip
const PROFILER_MIN_PLAYERS_MIDGAME = 3; // below this after leavers, skip to the results
const PROFILER_TOTAL_ROUNDS = 12;
// All three got +5s after the first family playtest -- the pace was fun,
// but a few players felt pressured.
const PROFILER_ANSWER_SECONDS = 20; // up to 7 options to read, so longer than trivia's 10
const PROFILER_GUESS_SECONDS = 25; // picking people takes real thought
// The reveal waits for everyone to tap Continue (60s backstop) instead of a
// fixed beat -- the family kept wanting to talk about the answers, and the
// old 8s (then 13s) clock cut those conversations off. Everyone, not a
// majority, same reasoning as the Game Over vote: nobody's mid-sentence
// gets cut short by the people who are already done.
const PROFILER_CONTINUE_SECONDS = 60;
const PROFILER_UNANIMOUS_MS = 3500; // "Unanimous!" beat before a replacement question
const PROFILER_MAX_REPLACEMENTS_PER_ROUND = 2; // then the round just counts, so a game always ends
const PROFILER_AWARDS_MS = 15000; // long enough to read the TV awards and your own phone
// A perfect read is worth the same however many people gave the answer --
// split evenly across the people you have to find (6 divides by 1, 2 and 3).
// The bonus only applies when there was more than one person to find.
const PROFILER_PERFECT_READ_POINTS = 6;
const PROFILER_PERFECT_READ_BONUS = 2;
const PROFILER_OPEN_BOOK_POINTS = 2; // per person who correctly picked you
const PROFILER_OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

// Cached once per process, same as On the Spectrum's statements -- a server
// restart picks up newly-added questions.
let profilerQuestionCache = null;
async function loadProfilerQuestions() {
    if (profilerQuestionCache) return profilerQuestionCache;
    const result = await pool.query(
        `SELECT id, question_text, intensity, option_a, option_b, option_c, option_d, option_e, option_f, option_g
           FROM profiler_questions WHERE active = true`
    );
    profilerQuestionCache = result.rows.map(row => ({
        id: row.id,
        text: row.question_text,
        intensity: row.intensity,
        options: PROFILER_OPTION_KEYS
            .map(key => ({ key, text: row[`option_${key.toLowerCase()}`] }))
            .filter(option => option.text)
    })).filter(q => q.options.length >= 2);
    return profilerQuestionCache;
}

function activePlayerNames(room) {
    return Object.values(room.players).filter(p => !p.left).map(p => p.name);
}

// Roughly one deeper question for every two lighter ones, so the game never
// stays heavy for long: light, medium, deep, light, medium, deep...
function profilerIntensityForRound(round) {
    return [1, 2, 3][(round - 1) % 3];
}

function drawProfilerQuestion(pf, intensity, room) {
    const bucket = pf.deck[intensity];
    const fallback = [1, 2, 3].map(i => pf.deck[i]).find(b => b && b.length);
    const question = bucket && bucket.length ? bucket.pop() : fallback ? fallback.pop() : null;
    if (question && room && room.profilerSeen) room.profilerSeen.add(question.id);
    return question;
}

function profilerStatsFor(pf, name) {
    if (!pf.stats[name]) {
        pf.stats[name] = { correctPicks: 0, picksNeeded: 0, timesFeatured: 0, timesFound: 0, timesSought: 0 };
    }
    return pf.stats[name];
}

async function startProfilerGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    const questionPool = await loadProfilerQuestions();
    if (questionPool.length < PROFILER_TOTAL_ROUNDS) throw new Error(`Profiler needs at least ${PROFILER_TOTAL_ROUNDS} questions, found ${questionPool.length}.`);

    // Questions this room (or its venue, the last 28 days) hasn't asked go
    // on top of each pile, so they're drawn first (piles are popped from the
    // end). The family noticed repeats over a full game night (Randy, Nov 23
    // 2026); every game used to reshuffle all of them. Once a room has seen
    // every question, it starts over.
    room.profilerSeen = room.profilerSeen || new Set();
    if (questionPool.every(q => room.profilerSeen.has(q.id))) room.profilerSeen.clear();
    const deck = { 1: [], 2: [], 3: [] };
    const seenFirst = [...shuffleArray(questionPool.filter(q => room.profilerSeen.has(q.id))),
        ...shuffleArray(questionPool.filter(q => !room.profilerSeen.has(q.id)))];
    seenFirst.forEach(q => { (deck[q.intensity] || deck[2]).push(q); });

    room.profiler = {
        round: 0,
        totalRounds: PROFILER_TOTAL_ROUNDS,
        replacementsThisRound: 0,
        phase: null, // ANSWER | GUESS | REVEAL | UNANIMOUS | AWARDS
        deck,
        roster: [], // who's playing THIS round -- a mid-round joiner waits for the next one
        question: null,
        answers: {}, // name -> option key
        post: null, // { key, text, choosers: [names] }
        guesses: {}, // name -> [picked names]
        lastReveal: null,
        stats: {}, // name -> running totals for the awards
        reads: {}, // reads[guesser][target] = { hits, chances }
        results: null // filled in at AWARDS
    };

    startProfilerRound(roomCode, false);
}

// isReplacement: the last question was unanimous, so draw a new one without
// using up a round.
function startProfilerRound(roomCode, isReplacement) {
    const room = activeRooms[roomCode];
    if (!room || !room.profiler) return;
    const pf = room.profiler;

    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }

    if (isReplacement) {
        pf.replacementsThisRound += 1;
    } else {
        pf.round += 1;
        pf.replacementsThisRound = 0;
    }
    if (pf.round > pf.totalRounds) { finishProfilerGame(roomCode); return; }

    const roster = activePlayerNames(room);
    if (roster.length < PROFILER_MIN_PLAYERS_MIDGAME) { finishProfilerGame(roomCode); return; }

    const question = drawProfilerQuestion(pf, profilerIntensityForRound(pf.round), room);
    if (!question) { finishProfilerGame(roomCode); return; }

    pf.roster = roster;
    pf.question = question;
    pf.answers = {};
    pf.post = null;
    pf.guesses = {};
    pf.lastReveal = null;
    pf.phase = 'ANSWER';
    room.gameState = 'PROFILER_ROUND';

    console.log(`[Profiler] Room ${roomCode} round ${pf.round}/${pf.totalRounds}${isReplacement ? ' (replacement)' : ''}: ${question.text}`);

    broadcastToRoom(roomCode, {
        type: 'PROFILER_QUESTION',
        round: pf.round,
        totalRounds: pf.totalRounds,
        questionText: question.text,
        options: question.options,
        rosterCount: roster.length,
        isReplacement: !!isReplacement
    });

    startProfilerCountdown(roomCode, PROFILER_ANSWER_SECONDS, () => resolveProfilerAnswers(roomCode));
}

// Shared clock for both the answer and the guess phase -- same GAME_TIMER_TICK
// shape every other mode uses, so the TV's countdown and its low-time chime
// work unchanged.
function startProfilerCountdown(roomCode, seconds, onExpire) {
    const room = activeRooms[roomCode];
    if (!room) return;
    let count = seconds;
    room.gameSecondsLeft = count;
    room.profilerOnExpire = onExpire;
    if (room.timerInterval) clearInterval(room.timerInterval);
    room.timerInterval = setInterval(() => {
        count--;
        room.gameSecondsLeft = count;
        if (count > 0) {
            broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: count + " s" });
        } else {
            clearInterval(room.timerInterval);
            room.timerInterval = null;
            onExpire();
        }
    }, 1000);
}

// Everyone's in -- snap to a short beat instead of waiting out the clock,
// same as every other mode. Flagged so the TV doesn't play the low-time
// chime for it (see the Thinking Pants fix).
function fastForwardProfiler(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.profilerOnExpire) return;
    if (room.gameSecondsLeft > FAST_FORWARD_SECONDS) {
        broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: FAST_FORWARD_SECONDS + " s", fastForward: true });
        startProfilerCountdown(roomCode, FAST_FORWARD_SECONDS, room.profilerOnExpire);
    }
}

function profilerActiveRoster(room) {
    return room.profiler.roster.filter(name => room.players[name] && !room.players[name].left);
}

// How many people this player is actually trying to FIND (for scoring): if
// you gave the posted answer yourself, you're finding the others who did --
// and if you were the only one, nobody.
function profilerPicksNeeded(pf, name) {
    if (!pf.post) return 0;
    return pf.post.choosers.includes(name) ? pf.post.choosers.length - 1 : pf.post.choosers.length;
}

// ...but EVERY phone makes the same number of picks from the same list
// (their own name included), so nobody's screen gives them away. People who
// gave the answer just pick themselves as one of them -- a dummy tap that
// looks like everyone else's and never scores. Family playtest: a phone
// showing "that's you!" with nothing to tap was a dead giveaway at a glance.
function profilerPickCount(pf) {
    return pf.post ? pf.post.choosers.length : 0;
}

function profilerGuessers(room) {
    return profilerActiveRoster(room); // everyone picks -- see profilerPickCount
}

function checkProfilerPhaseComplete(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.profiler) return;
    const pf = room.profiler;
    if (pf.phase === 'ANSWER') {
        const roster = profilerActiveRoster(room);
        if (roster.length > 0 && roster.every(name => name in pf.answers)) fastForwardProfiler(roomCode);
    } else if (pf.phase === 'GUESS') {
        const guessers = profilerGuessers(room);
        if (guessers.every(name => name in pf.guesses)) fastForwardProfiler(roomCode);
    } else if (pf.phase === 'REVEAL') {
        const roster = profilerActiveRoster(room);
        broadcastToRoom(roomCode, { type: 'PROFILER_CONTINUE_UPDATE', votedCount: roster.filter(n => pf.continueVotes.has(n)).length, totalNeeded: roster.length });
        if (roster.length > 0 && roster.every(name => pf.continueVotes.has(name))) startProfilerRound(roomCode, false);
    }
}

function resolveProfilerAnswers(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.profiler) return;
    const pf = room.profiler;
    room.profilerOnExpire = null;

    const answered = profilerActiveRoster(room).filter(name => name in pf.answers);
    const choosersByKey = {};
    answered.forEach(name => { (choosersByKey[pf.answers[name]] = choosersByKey[pf.answers[name]] || []).push(name); });

    // Only an answer SOME but not all of the answerers gave is guessable.
    const candidates = Object.entries(choosersByKey).filter(([, choosers]) => choosers.length < answered.length);

    if (candidates.length === 0) {
        // Everyone agreed (or almost nobody answered): show the beat, then a
        // fresh question -- unless this round has already been replaced
        // enough times, in which case it just counts and the game moves on.
        const unanimousKey = Object.keys(choosersByKey)[0];
        const unanimousOption = unanimousKey ? pf.question.options.find(o => o.key === unanimousKey) : null;
        pf.phase = 'UNANIMOUS';
        broadcastToRoom(roomCode, {
            type: 'PROFILER_UNANIMOUS',
            questionText: pf.question.text,
            answerText: answered.length >= 2 && unanimousOption ? unanimousOption.text : null
        });
        const replace = pf.replacementsThisRound < PROFILER_MAX_REPLACEMENTS_PER_ROUND;
        room.revealTimeout = setTimeout(() => {
            room.revealTimeout = null;
            startProfilerRound(roomCode, replace);
        }, PROFILER_UNANIMOUS_MS);
        return;
    }

    // Post the RAREST answer -- that's where knowing each other matters most.
    // Ties go to whoever's been featured least, so everyone gets a turn in
    // the spotlight; still tied, chance decides.
    const featuredScore = choosers => choosers.reduce((sum, name) => sum + profilerStatsFor(pf, name).timesFeatured, 0);
    const [postKey, postChoosers] = shuffleArray(candidates).sort((a, b) =>
        a[1].length - b[1].length || featuredScore(a[1]) - featuredScore(b[1])
    )[0];
    const postOption = pf.question.options.find(o => o.key === postKey);
    postChoosers.forEach(name => { profilerStatsFor(pf, name).timesFeatured += 1; });

    pf.post = { key: postKey, text: postOption.text, choosers: postChoosers };
    pf.guesses = {};
    pf.phase = 'GUESS';

    console.log(`[Profiler] Room ${roomCode} posting "${postOption.text}" (${postChoosers.length} of ${answered.length}).`);

    broadcastToRoom(roomCode, {
        type: 'PROFILER_POST',
        round: pf.round,
        totalRounds: pf.totalRounds,
        questionText: pf.question.text,
        answerText: postOption.text,
        count: postChoosers.length,
        answeredCount: answered.length,
        guessersNeeded: profilerGuessers(room).length
    });

    // Nobody has anything to pick (can't happen with 2+ distinct answers, but
    // cheap insurance) -- go straight to the reveal.
    if (profilerGuessers(room).length === 0) { revealProfilerRound(roomCode); return; }
    startProfilerCountdown(roomCode, PROFILER_GUESS_SECONDS, () => revealProfilerRound(roomCode));
}

function revealProfilerRound(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.profiler) return;
    const pf = room.profiler;
    room.profilerOnExpire = null;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    pf.phase = 'REVEAL';

    const choosers = pf.post.choosers;
    const foundBy = {};
    choosers.forEach(name => { foundBy[name] = []; });

    const results = Object.entries(pf.guesses).map(([guesser, picks]) => {
        const needed = profilerPicksNeeded(pf, guesser);
        const hits = picks.filter(name => choosers.includes(name) && name !== guesser);
        if (needed === 0) {
            // The only one who said it -- their pick was the dummy tap.
            return { name: guesser, picks, hits: [], needed: 0, points: 0, perfect: false };
        }
        hits.forEach(name => foundBy[name].push(guesser));
        const perfect = hits.length === needed;
        const points = Math.round(PROFILER_PERFECT_READ_POINTS * hits.length / needed)
            + (perfect && needed >= 2 ? PROFILER_PERFECT_READ_BONUS : 0);

        const stats = profilerStatsFor(pf, guesser);
        stats.correctPicks += hits.length;
        stats.picksNeeded += needed;
        // Who-knows-who bookkeeping: every chooser this guesser was looking
        // for counts as one chance to read them.
        choosers.filter(name => name !== guesser).forEach(target => {
            const row = (pf.reads[guesser] = pf.reads[guesser] || {});
            const cell = (row[target] = row[target] || { hits: 0, chances: 0 });
            cell.chances += 1;
            if (hits.includes(target)) cell.hits += 1;
        });

        const player = room.players[guesser];
        if (player) {
            player.score += points;
            player.correctAnswers = (player.correctAnswers || 0) + hits.length;
        }
        return { name: guesser, picks, hits, needed, points, perfect };
    });

    const openBook = {};
    choosers.forEach(name => {
        const finders = foundBy[name];
        const stats = profilerStatsFor(pf, name);
        stats.timesFound += finders.length;
        stats.timesSought += results.filter(r => r.name !== name).length;
        openBook[name] = finders.length * PROFILER_OPEN_BOOK_POINTS;
        if (room.players[name]) room.players[name].score += openBook[name];
    });

    pf.lastReveal = {
        questionText: pf.question.text,
        answerText: pf.post.text,
        choosers,
        foundBy,
        openBook,
        results: results.sort((a, b) => b.points - a.points)
    };

    pf.continueVotes = new Set();
    broadcastToRoom(roomCode, {
        type: 'PROFILER_REVEAL', round: pf.round, totalRounds: pf.totalRounds, ...pf.lastReveal,
        continueTotalNeeded: profilerActiveRoster(room).length, secondsLeft: PROFILER_CONTINUE_SECONDS
    });
    broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: Object.values(room.players).filter(p => !p.left) });

    startProfilerCountdown(roomCode, PROFILER_CONTINUE_SECONDS, () => startProfilerRound(roomCode, false));
    room.profilerOnExpire = null; // the continue clock is never fast-forwarded -- only "everyone's in" ends it early
}

// "Who knows who best": ratio of hits to chances, preferring more evidence on
// a tie (2/2 beats 1/1).
function bestRead(cells) {
    return cells
        .filter(c => c.chances > 0)
        .sort((a, b) => (b.hits / b.chances) - (a.hits / a.chances) || b.chances - a.chances)[0] || null;
}

function computeProfilerResults(room) {
    const pf = room.profiler;
    const names = activePlayerNames(room);
    const accuracy = name => {
        const s = profilerStatsFor(pf, name);
        return s.picksNeeded ? s.correctPicks / s.picksNeeded : 0;
    };

    // One bar per player: how well they read the room.
    const bars = names
        .map(name => ({ name, accuracy: Math.round(accuracy(name) * 100), score: room.players[name].score }))
        .sort((a, b) => b.accuracy - a.accuracy || b.score - a.score);

    const awards = [];
    const detective = [...names].sort((a, b) => profilerStatsFor(pf, b).correctPicks - profilerStatsFor(pf, a).correctPicks || accuracy(b) - accuracy(a))[0];
    if (detective && profilerStatsFor(pf, detective).correctPicks > 0) {
        awards.push({ key: 'DETECTIVE', title: 'Best Detective', emoji: '🔍', names: [detective], detail: `${profilerStatsFor(pf, detective).correctPicks} correct picks` });
    }
    const featured = names.filter(name => profilerStatsFor(pf, name).timesSought > 0);
    const foundRatio = name => profilerStatsFor(pf, name).timesFound / profilerStatsFor(pf, name).timesSought;
    const openBook = [...featured].sort((a, b) => foundRatio(b) - foundRatio(a) || profilerStatsFor(pf, b).timesFound - profilerStatsFor(pf, a).timesFound)[0];
    if (openBook && profilerStatsFor(pf, openBook).timesFound > 0) {
        awards.push({ key: 'OPEN_BOOK', title: 'Open Book', emoji: '📖', names: [openBook], detail: 'Easiest to read' });
    }
    const mystery = [...featured].sort((a, b) => foundRatio(a) - foundRatio(b) || profilerStatsFor(pf, b).timesSought - profilerStatsFor(pf, a).timesSought)[0];
    if (mystery && mystery !== openBook) {
        awards.push({ key: 'MYSTERY', title: 'Total Mystery', emoji: '🌀', names: [mystery], detail: 'Hardest to read' });
    }

    // Soulmates: the pair who read EACH OTHER best, both directions combined.
    let soulmates = null;
    for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j < names.length; j++) {
            const a = names[i], b = names[j];
            const ab = (pf.reads[a] && pf.reads[a][b]) || { hits: 0, chances: 0 };
            const ba = (pf.reads[b] && pf.reads[b][a]) || { hits: 0, chances: 0 };
            const hits = ab.hits + ba.hits, chances = ab.chances + ba.chances;
            if (chances < 2 || hits === 0) continue;
            const candidate = { names: [a, b], hits, chances, ratio: hits / chances };
            if (!soulmates || candidate.ratio > soulmates.ratio || (candidate.ratio === soulmates.ratio && candidate.hits > soulmates.hits)) {
                soulmates = candidate;
            }
        }
    }
    if (soulmates) {
        awards.push({ key: 'SOULMATES', title: 'Soulmates', emoji: '💞', names: soulmates.names, detail: 'Read each other best' });
    }

    // Per-player lines for their own phone.
    const personal = {};
    names.forEach(me => {
        const iRead = bestRead(names.filter(n => n !== me).map(n => ({ name: n, ...((pf.reads[me] && pf.reads[me][n]) || { hits: 0, chances: 0 }) })));
        const readMe = bestRead(names.filter(n => n !== me).map(n => ({ name: n, ...((pf.reads[n] && pf.reads[n][me]) || { hits: 0, chances: 0 }) })));
        personal[me] = {
            accuracy: Math.round(accuracy(me) * 100),
            youKnowBest: iRead && iRead.hits > 0 ? iRead.name : null,
            knowsYouBest: readMe && readMe.hits > 0 ? readMe.name : null
        };
    });

    return { bars, awards, personal };
}

function finishProfilerGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.profiler) return;
    const pf = room.profiler;
    if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; }
    if (room.revealTimeout) { clearTimeout(room.revealTimeout); room.revealTimeout = null; }
    room.profilerOnExpire = null;

    pf.phase = 'AWARDS';
    pf.results = computeProfilerResults(room);
    console.log(`[Profiler] Room ${roomCode} finished after ${Math.min(pf.round, pf.totalRounds)} rounds.`);

    broadcastToRoom(roomCode, { type: 'PROFILER_AWARDS', bars: pf.results.bars, awards: pf.results.awards, secondsLeft: PROFILER_AWARDS_MS / 1000 });
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        endGame(roomCode);
    }, PROFILER_AWARDS_MS);
}

// Phone-side view of the round for /api/room-status -- only what this player
// is allowed to see. Nobody learns who gave the posted answer until REVEAL.
export function profilerStatusFor(room, playerName) {
    const pf = room.profiler;
    if (!pf) return null;
    const inRoster = pf.roster.includes(playerName);
    const showQuestion = ['ANSWER', 'GUESS', 'REVEAL', 'UNANIMOUS'].includes(pf.phase);
    const picksNeeded = pf.phase === 'GUESS' && inRoster ? profilerPickCount(pf) : 0;
    return {
        profilerPhase: pf.phase,
        round: pf.round,
        totalRounds: pf.totalRounds,
        replacement: pf.replacementsThisRound,
        inRoster,
        questionText: showQuestion && pf.question ? pf.question.text : null,
        options: pf.phase === 'ANSWER' && pf.question ? pf.question.options : null,
        myAnswer: pf.answers[playerName] || null,
        answeredCount: Object.keys(pf.answers).length,
        rosterCount: pf.roster.length,
        post: pf.post && pf.phase !== 'ANSWER' ? { answerText: pf.post.text, count: pf.post.choosers.length } : null,
        // Never sent while picking -- every phone has to look identical then.
        iGaveThisAnswer: pf.phase === 'REVEAL' && !!(pf.post && pf.post.choosers.includes(playerName)),
        picksNeeded,
        pickCandidates: pf.phase === 'GUESS' ? profilerActiveRoster(room) : [], // your own name included -- see profilerPickCount
        myPicks: pf.guesses[playerName] || null,
        guessedCount: Object.keys(pf.guesses).length,
        guessersNeeded: pf.phase === 'GUESS' ? profilerGuessers(room).length : 0,
        reveal: pf.phase === 'REVEAL' ? pf.lastReveal : null,
        continueVotedCount: pf.phase === 'REVEAL' && pf.continueVotes ? profilerActiveRoster(room).filter(n => pf.continueVotes.has(n)).length : 0,
        continueTotalNeeded: pf.phase === 'REVEAL' ? profilerActiveRoster(room).length : 0,
        iHaveVotedContinue: !!(pf.phase === 'REVEAL' && pf.continueVotes && pf.continueVotes.has(playerName)),
        personal: pf.results ? (pf.results.personal[playerName] || null) : null,
        awards: pf.results ? pf.results.awards : null,
        gameSecondsLeft: room.gameSecondsLeft
    };
}

// TV-side snapshot for a reloaded TV (STATE_CATCH_UP) -- everything the TV
// would have been shown by the live broadcasts for the current phase.
export function profilerTvSnapshot(room) {
    const pf = room.profiler;
    if (!pf) return null;
    return {
        phase: pf.phase,
        round: pf.round,
        totalRounds: pf.totalRounds,
        questionText: pf.question ? pf.question.text : null,
        options: pf.question ? pf.question.options : null,
        rosterCount: pf.roster.length,
        answeredNames: Object.keys(pf.answers),
        post: pf.post ? { answerText: pf.post.text, count: pf.post.choosers.length } : null,
        guessedNames: Object.keys(pf.guesses),
        guessersNeeded: pf.phase === 'GUESS' ? profilerGuessers(room).length : 0,
        reveal: pf.phase === 'REVEAL' ? pf.lastReveal : null,
        continueVotedCount: pf.phase === 'REVEAL' && pf.continueVotes ? profilerActiveRoster(room).filter(n => pf.continueVotes.has(n)).length : 0,
        continueTotalNeeded: pf.phase === 'REVEAL' ? profilerActiveRoster(room).length : 0,
        results: pf.phase === 'AWARDS' ? { bars: pf.results.bars, awards: pf.results.awards } : null
    };
}

// Phone actions: PROFILER_ANSWER:<key> and PROFILER_PICK:<JSON array of names>.
function handleProfilerAction(roomCode, room, playerName, cleanText) {
    const pf = room.profiler;
    if (!pf) return `⚠️ That action isn't available right now.`;
    if (!pf.roster.includes(playerName)) return `You'll join in at the start of the next round.`;

    if (cleanText.toUpperCase().startsWith('PROFILER_ANSWER:')) {
        if (pf.phase !== 'ANSWER') return `⚠️ Answering is closed for this round.`;
        if (playerName in pf.answers) return `Answer already locked in.`;
        const key = cleanText.slice('PROFILER_ANSWER:'.length).trim().toUpperCase();
        if (!pf.question.options.some(o => o.key === key)) return `⚠️ That isn't one of the options.`;
        pf.answers[playerName] = key;
        broadcastToRoom(roomCode, { type: 'ANSWER_SUBMITTED', playerName });
        checkProfilerPhaseComplete(roomCode);
        return `Locked in!`;
    }

    if (cleanText.toUpperCase().startsWith('PROFILER_PICK:')) {
        if (pf.phase !== 'GUESS') return `⚠️ Picking is closed for this round.`;
        if (playerName in pf.guesses) return `Picks already locked in.`;
        const needed = profilerPickCount(pf);
        let picks;
        try { picks = JSON.parse(cleanText.slice('PROFILER_PICK:'.length)); } catch (e) { picks = null; }
        const valid = profilerActiveRoster(room);
        if (!Array.isArray(picks) || new Set(picks).size !== picks.length || picks.length !== needed || !picks.every(name => valid.includes(name))) {
            return `⚠️ Pick exactly ${needed} ${needed === 1 ? 'person' : 'people'}.`;
        }
        pf.guesses[playerName] = picks;
        broadcastToRoom(roomCode, { type: 'PROFILER_GUESS_SUBMITTED' }); // no name: who's locked in hints at who gave the answer
        checkProfilerPhaseComplete(roomCode);
        return `Picks locked in!`;
    }

    if (cleanText.toUpperCase() === 'PROFILER_CONTINUE') {
        if (pf.phase !== 'REVEAL') return `⚠️ Nothing to continue right now.`;
        pf.continueVotes.add(playerName);
        checkProfilerPhaseComplete(roomCode);
        return `Ready for the next one!`;
    }

    return `⚠️ That action isn't available right now.`;
}

// Someone left mid-round: the game may now be too small, or they may have
// been the last one the phase was waiting on.
function handleProfilerLeave(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.profiler || room.profiler.phase === 'AWARDS') return;
    if (activePlayerNames(room).length < PROFILER_MIN_PLAYERS_MIDGAME) { finishProfilerGame(roomCode); return; }
    checkProfilerPhaseComplete(roomCode);
}

// ==========================================
// PHASE 3C: ON THE SPECTRUM ENGINE
// (agree/disagree slider-guessing mode)
// ==========================================

// Read once per game start (not per round), so statements Randy adds in
// Neon show up in the next game without a server restart. The rounds use
// this copy.
let onTheSpectrumStatementCache = null;
async function loadOnTheSpectrumStatements() {
    const result = await pool.query('SELECT id, statement_text FROM on_the_spectrum_statements');
    onTheSpectrumStatementCache = result.rows;
    return onTheSpectrumStatementCache;
}

function pointsForSpectrumDistance(distance) {
    if (distance === 0) return ON_THE_SPECTRUM_EXACT_POINTS;
    if (distance <= 3) return ON_THE_SPECTRUM_WITHIN_3_POINTS;
    if (distance <= 5) return ON_THE_SPECTRUM_WITHIN_5_POINTS;
    if (distance <= 8) return ON_THE_SPECTRUM_WITHIN_8_POINTS;
    return 0;
}

async function startOnTheSpectrumGame(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    const statementPool = await loadOnTheSpectrumStatements();
    if (statementPool.length === 0) throw new Error('Statement pool is empty.');

    // Deliberately the SAME shuffled order run twice, not two independent
    // shuffles -- that guarantees the seam between the two passes always
    // lands on two different people (the shuffle's last name, then its own
    // first name), so nobody's ever named twice back-to-back, with zero
    // extra seam-handling logic needed.
    const activePlayers = Object.values(room.players).filter(p => !p.left);
    const shuffledOnce = shuffleArray(activePlayers.map(p => p.name));
    const rotation = shuffledOnce.concat(shuffledOnce);

    room.onTheSpectrum = {
        rotation,
        roundIndex: -1, // incremented by startOnTheSpectrumRound before use
        totalRounds: rotation.length,
        namedPlayerName: null,
        statementId: null,
        statementText: null,
        phase: null, // SET_TARGET | GUESSING | REVEAL
        targetValue: null,
        guesses: {}, // name -> locked-in guess value (0-100)
        lastResults: null, // sorted [{name, value, distance, points}] from the most recent reveal
        continueVotes: new Set(),
        continueVoteTimeout: null,
        continueCountdownInterval: null
    };

    startOnTheSpectrumRound(roomCode);
}

function startOnTheSpectrumRound(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.onTheSpectrum) return;
    const ots = room.onTheSpectrum;

    clearOnTheSpectrumTimers(room);

    // Skip forward past any slot whose scheduled named player is no longer
    // active (left before their turn came up) -- they simply lose that turn,
    // no makeup round later, same as leaving forfeits a role anywhere else
    // in this app.
    let namedPlayerName;
    do {
        ots.roundIndex += 1;
        if (ots.roundIndex >= ots.totalRounds) {
            endGame(roomCode);
            return;
        }
        namedPlayerName = ots.rotation[ots.roundIndex];
    } while (!room.players[namedPlayerName] || room.players[namedPlayerName].left);

    // No repeats (Randy, Nov 2026: "Seeing duplicates" -- picks used to be
    // random every round): a statement isn't used again in this room until
    // the room has seen them all (room memory only, like Letter Rip).
    const statementPool = onTheSpectrumStatementCache || [];
    room.otsSeen = room.otsSeen || new Set();
    let fresh = statementPool.filter(s => !room.otsSeen.has(s.id));
    if (!fresh.length) { room.otsSeen.clear(); fresh = statementPool; }
    const pick = fresh[Math.floor(Math.random() * fresh.length)];
    room.otsSeen.add(pick.id);

    ots.namedPlayerName = namedPlayerName;
    ots.statementId = pick.id;
    ots.statementText = pick.statement_text;
    ots.phase = 'SET_TARGET';
    ots.targetValue = null;
    ots.guesses = {};
    ots.lastResults = null;
    ots.continueVotes = new Set();

    room.gameState = 'ON_THE_SPECTRUM_ROUND';

    console.log(`[On the Spectrum] Room ${roomCode} round ${ots.roundIndex + 1}/${ots.totalRounds}. Named: ${namedPlayerName}.`);

    // No statement content here -- the TV never needs it during SET_TARGET,
    // and it's included in every phone's own /api/room-status poll instead.
    broadcastToRoom(roomCode, {
        type: 'ON_THE_SPECTRUM_ROUND_START',
        namedPlayerName,
        statementText: ots.statementText,
        roundNumber: ots.roundIndex + 1,
        totalRounds: ots.totalRounds
    });
}

// Progressive lock-in status only -- never the guessed values themselves,
// so a slow guesser can't just copy someone else's number instead of
// guessing independently. Actual values all arrive together at reveal.
function broadcastOnTheSpectrumLockInUpdate(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.onTheSpectrum) return;
    const ots = room.onTheSpectrum;
    const activePlayers = Object.values(room.players).filter(p => !p.left);
    const guessersNeeded = activePlayers.filter(p => p.name !== ots.namedPlayerName).length;
    broadcastToRoom(roomCode, {
        type: 'ON_THE_SPECTRUM_LOCKIN_UPDATE',
        lockedInNames: Object.keys(ots.guesses),
        totalGuessersNeeded: guessersNeeded
    });
}

function revealOnTheSpectrumRound(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.onTheSpectrum) return;
    const ots = room.onTheSpectrum;
    ots.phase = 'REVEAL';

    const results = Object.entries(ots.guesses).map(([name, value]) => {
        const distance = Math.abs(value - ots.targetValue);
        const points = pointsForSpectrumDistance(distance);
        const player = room.players[name];
        if (player) {
            player.score += points;
            // Mutually exclusive by design -- Sharpshooter means "close but
            // not perfect" (1-3 away), not "within 3 including a bullseye."
            if (distance === 0) {
                player.bullseyeCount = (player.bullseyeCount || 0) + 1;
                awardEmpossDurrBadge(player, 'SPECTRUM_BULLSEYE');
            } else if (distance <= 3) {
                awardEmpossDurrBadge(player, 'SPECTRUM_SHARPSHOOTER');
            } else if (distance >= ON_THE_SPECTRUM_LOST_IN_SPACE_DISTANCE) {
                // Purely for laughs -- every guesser this far off in the same
                // round gets it, so a room full of wild misses is funnier,
                // not penalized further.
                awardEmpossDurrBadge(player, 'SPECTRUM_LOST_IN_SPACE');
            }
        }
        return { name, value, distance, points };
    }).sort((a, b) => a.distance - b.distance);

    ots.lastResults = results;

    // The subject scores too (Randy, Nov 29 2026: the family pushed back that
    // being read well earned nothing): the average of what the guessers
    // scored this round, a miss counting 0, rounded. It tops out at 7 like a
    // bullseye and doesn't grow with the size of the room, so being the
    // subject never outweighs guessing well.
    const subjectPoints = results.length
        ? Math.round(results.reduce((sum, r) => sum + r.points, 0) / results.length)
        : 0;
    const subject = room.players[ots.namedPlayerName];
    if (subject && subjectPoints > 0) subject.score += subjectPoints;
    ots.lastSubjectPoints = subjectPoints;

    console.log(`[On the Spectrum] Room ${roomCode} round ${ots.roundIndex + 1} revealed. Target: ${ots.targetValue}. ${results.length} guesses scored.`);

    broadcastToRoom(roomCode, {
        type: 'ON_THE_SPECTRUM_REVEAL',
        namedPlayerName: ots.namedPlayerName,
        subjectPoints,
        statementText: ots.statementText,
        targetValue: ots.targetValue,
        results,
        tvLimit: ON_THE_SPECTRUM_TV_REVEAL_LIMIT,
        secondsLeft: ON_THE_SPECTRUM_CONTINUE_SECONDS
    });
    // Scoring above changes standings -- without this the TV's Active
    // Standings panel just sits frozen on pre-round numbers until some
    // unrelated event (like a new player joining) happens to redraw it.
    broadcastToRoom(roomCode, {
        type: 'LEADERBOARD_UPDATE',
        players: Object.values(room.players).filter(p => !p.left)
    });

    startOnTheSpectrumContinueCountdown(roomCode);
}

// Per-second ticks for the reveal screen's 45s backstop -- same shape as
// startCategoryCountdown/the EmpossDurr accuse-vote timer, so the TV's
// shared countdown clock behaves identically here. castOnTheSpectrumContinueVote's
// own continueVoteTimeout still does the actual resolving; this is purely
// the visual tick alongside it, cleared whenever that vote resolves early.
function startOnTheSpectrumContinueCountdown(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || !room.onTheSpectrum) return;
    const ots = room.onTheSpectrum;

    if (ots.continueCountdownInterval) clearInterval(ots.continueCountdownInterval);

    let count = ON_THE_SPECTRUM_CONTINUE_SECONDS;
    ots.continueCountdownInterval = setInterval(() => {
        count--;
        const r = activeRooms[roomCode];
        if (!r || !r.onTheSpectrum || r.onTheSpectrum !== ots || ots.phase !== 'REVEAL' || count <= 0) {
            clearInterval(ots.continueCountdownInterval);
            ots.continueCountdownInterval = null;
            return;
        }
        broadcastToRoom(roomCode, { type: 'ON_THE_SPECTRUM_CONTINUE_TIMER_TICK', secondsLeft: count });
    }, 1000);
}

// Same majority-with-backstop-timer shape as the GAME_OVER return vote, but
// deliberately not the same function -- that one resolves BETWEEN two
// competing destinations (plain lobby vs. EmpossDurr shortcut), which this
// doesn't need: there's only one action, continue to the next round, so a
// simpler dedicated version reads more clearly than threading an unused
// "which action wins" parameter through a shared one.
function castOnTheSpectrumContinueVote(roomCode, playerName) {
    const room = activeRooms[roomCode];
    if (!room || !room.onTheSpectrum) return null;
    const ots = room.onTheSpectrum;
    ots.continueVotes.add(playerName);

    const activePlayers = Object.values(room.players).filter(p => !p.left);
    broadcastToRoom(roomCode, {
        type: 'ON_THE_SPECTRUM_CONTINUE_UPDATE',
        votedCount: ots.continueVotes.size,
        totalNeeded: activePlayers.length
    });

    const neededForMajority = Math.floor(activePlayers.length / 2) + 1;
    if (ots.continueVotes.size >= neededForMajority) {
        startOnTheSpectrumRound(roomCode);
        return "Majority's in. Next topic!";
    }

    if (!ots.continueVoteTimeout) {
        ots.continueVoteTimeout = setTimeout(() => {
            const r = activeRooms[roomCode];
            if (!r || !r.onTheSpectrum) return;
            r.onTheSpectrum.continueVoteTimeout = null;
            startOnTheSpectrumRound(roomCode);
        }, ON_THE_SPECTRUM_CONTINUE_SECONDS * 1000);
    }
    return `Vote recorded (${ots.continueVotes.size}/${activePlayers.length}). Resolves once a majority agrees, or in ${ON_THE_SPECTRUM_CONTINUE_SECONDS}s.`;
}

function calculateCategoryWinner(room) {
    const votes = room.categoryVotes;
    let maxVotes = -1;
    let candidates = [];

    for (const key in votes) {
        if (votes[key] > maxVotes) {
            maxVotes = votes[key];
            candidates = [key];
        } else if (votes[key] === maxVotes) {
            candidates.push(key);
        }
    }
    const randomIndex = Math.floor(Math.random() * candidates.length);
    return candidates[randomIndex];
}

// ==========================================
// PHASE 3: CORE QUESTIONS ENGINE
// ==========================================
// ---- The answer spread (Randy, Oct 2026) ----
// When time's up, the TV's answer buttons fill to show how the room split
// (fills only -- no names or counts, Randy's call), and a beat later the
// right answer lights up. A reason to look up at the TV: playtesting with
// his brother found the phones' side pages made the TV easy to ignore.
// Phones learn the answer only at the reveal, so the beat spoils nothing.
// Each reveal function calls this first: the first call shows the spread
// and schedules the real reveal (the same function, called again), which
// clears the marker and carries on as before.
const ANSWER_SPREAD_MS = 1000;
function answerSpreadFirst(room, roomCode, letters, total, reveal) {
    if (room.answerSpread) {
        room.answerSpread = null;
        return false;
    }
    const counts = { A: 0, B: 0, C: 0, D: 0 };
    letters.forEach(letter => { if (letter in counts) counts[letter]++; });
    const epoch = room.gameEpoch;
    room.answerSpread = {
        timeout: setTimeout(() => {
            if (activeRooms[roomCode] !== room || room.gameEpoch !== epoch || !room.answerSpread) return;
            reveal();
        }, ANSWER_SPREAD_MS)
    };
    broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: "TIME'S UP!" });
    broadcastToRoom(roomCode, { type: 'ANSWER_SPREAD', counts, total: Math.max(1, total) });
    return true;
}

function startGameRoundCountdown(roomCode, startCount = GAME_ROUND_DURATION_SECONDS) {
    const room = activeRooms[roomCode];
    if (!room) return;

    let count = startCount;
    room.gameSecondsLeft = count;
    if (room.timerInterval) clearInterval(room.timerInterval);

    room.timerInterval = setInterval(() => {
        count--;
        room.gameSecondsLeft = count;
        if (count > 0) {
            broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: count + " s" });
        } else {
            evaluateRoundAndRevealAnswer(roomCode);
        }
    }, 1000);
}

// Once every player has answered, don't reveal instantly -- snap the remaining
// time down to a short beat (never lengthening it) so the room gets a "3...2...1"
// moment instead of a jarring instant cut to the answer.
function fastForwardToReveal(roomCode) {
    const room = activeRooms[roomCode];
    if (!room || room.answerSpread) return;

    if (room.gameSecondsLeft > FAST_FORWARD_SECONDS) {
        // The countdown interval decrements before it broadcasts, so without this
        // the display would jump straight to "2 s" and skip showing "3 s" at all.
        broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: FAST_FORWARD_SECONDS + " s" });
        startGameRoundCountdown(roomCode, FAST_FORWARD_SECONDS);
    }
}

function evaluateRoundAndRevealAnswer(roomCode) {
    const room = activeRooms[roomCode];
    if (!room) return;

    if (room.timerInterval) {
        clearInterval(room.timerInterval);
        room.timerInterval = null;
    }

    const answering = Object.values(room.players).filter(p => !p.left);
    if (answerSpreadFirst(room, roomCode, answering.map(p => room.answers[p.name]), answering.length,
        () => evaluateRoundAndRevealAnswer(roomCode))) return;

    room.gameState = 'ROUND_REVEAL';
    broadcastToRoom(roomCode, { type: 'GAME_TIMER_TICK', secondsLeft: "TIME'S UP!" });

    const correctLetter = room.currentQuestionData ? room.currentQuestionData.correctLetter : null;
    const points = room.currentQuestionData ? room.currentQuestionData.points : 0;

    if (correctLetter) {
        // Iterates every player, not just those who answered, so a player who
        // sat this one out (no submission) has their streak broken same as a
        // wrong answer -- only an unbroken run of *correct* answers counts.
        // First name to submit any answer this round (right or wrong) -- fastest
        // is a raw-speed achievement, independent of whether it was correct.
        const fastestPlayerName = room.answerOrder && room.answerOrder[0];

        Object.values(room.players).forEach(player => {
            const submittedLetter = room.answers[player.name];
            // Every player in the room could have answered this one.
            if (!player.left) player.questionsFaced = (player.questionsFaced || 0) + 1;
            if (submittedLetter === correctLetter) {
                player.score += points;
                player.correctAnswers = (player.correctAnswers || 0) + 1; // tiebreak for the final leaderboard
                player.currentStreak = (player.currentStreak || 0) + 1;
                // Flat, one-shot badge (same style as SPYGLASS/IMPOSTOR_WIN)
                // rather than a climbing bronze/silver/gold ladder --
                // real play found even the first 3-in-a-row rung rare enough on
                // its own that the 6/9 tiers above it were never actually
                // reached, so the escalation was dead weight. Streak still
                // resets after hitting 3 (not carried further), so this stays
                // a genuine "did it happen this game" moment, not a one-time
                // permanent unlock from an early lucky run.
                if (player.currentStreak >= 3) {
                    player.currentStreak = 0;
                    player.awards = player.awards || {};
                    player.awards.STREAK = 1;
                }
            } else {
                player.currentStreak = 0;
            }

            // The bolt is a live, contested status, not an accumulated streak --
            // it belongs to whoever answered fastest THIS round, full stop. It's
            // taken away from anyone else holding it the moment someone else wins
            // the round, so it's always showing the room's current fastest player.
            player.awards = player.awards || {};
            if (player.name === fastestPlayerName) {
                player.awards.SPEED3 = 1;
                // Unlike the badge, this lifetime count never resets -- it exists
                // solely as the final leaderboard's tiebreaker (compareByRank),
                // one step more meaningful than falling straight to join order.
                player.timesFastest = (player.timesFastest || 0) + 1;
            } else if (player.awards.SPEED3) {
                delete player.awards.SPEED3;
            }
        });
    }

    if (correctLetter) {
        const answers = room.answers || {};
        setPhoneRecap(room, {
            label: `Question ${room.currentQuestionIndex + 1}`,
            answer: room.currentQuestionData[`choice${correctLetter}`],
            answered: Object.keys(answers),
            right: Object.keys(answers).filter(name => answers[name] === correctLetter),
            fastest: (room.answerOrder || []).find(name => answers[name] === correctLetter) || null,
            fact: room.currentQuestionData.fact || null,
            stat: { kind: 'q', item: room.currentQuestionData.questionId }
        });
    }
    broadcastToRoom(roomCode, {
        type: 'REVEAL_CORRECT_ANSWER',
        correctLetter,
        fact: (room.currentQuestionData && room.currentQuestionData.fact) || null,
        // Lets the TV mark each player's per-round status indicator green
        // (correct) or back to invisible (wrong/no answer) after the reveal.
        answers: room.answers
    });
    broadcastToRoom(roomCode, {
        type: 'LEADERBOARD_UPDATE',
        players: Object.values(room.players).filter(p => !p.left)
    });

    console.log(`[Game Round Clock] Round countdown finished for Room ${roomCode}. Broadcasted answer reveal.`);

    if (room.revealTimeout) clearTimeout(room.revealTimeout);
    room.revealTimeout = setTimeout(() => {
        room.revealTimeout = null;
        startNextQuestion(roomCode);
    }, REVEAL_DURATION_MS + (room.currentQuestionData && room.currentQuestionData.fact ? FACT_EXTRA_MS : 0));
}

// ==========================================
// MASTER PACKET DATA INTAKE GATEWAY
// ==========================================
// Runs each phone message inside its room's context (see roomContext at
// the top), so a timer it starts that later breaks is pinned to the right
// room. The room is the one named, or the 4-digit code a join starts with,
// or the room this player is in.
export function handleIncomingMessage(fromPhone, bodyText, explicitRoomCode, presentedToken) {
    const firstWord = String(bodyText || '').trim().split(' ')[0];
    let contextRoom = (explicitRoomCode && activeRooms[explicitRoomCode]) ? explicitRoomCode
        : (/^\d{4}$/.test(firstWord) && activeRooms[firstWord]) ? firstWord : null;
    if (!contextRoom) {
        contextRoom = Object.keys(activeRooms).find(code =>
            Object.values(activeRooms[code].players || {}).some(p => p.phoneHandle === fromPhone || p.name === fromPhone)) || null;
    }
    return runInRoom(contextRoom, () => handleIncomingMessageInRoom(fromPhone, bodyText, explicitRoomCode, presentedToken));
}

function handleIncomingMessageInRoom(fromPhone, bodyText, explicitRoomCode, presentedToken) {
    const cleanText = bodyText.trim();
    const parts = cleanText.split(' ');
    
    if (parts.length === 0 || !parts) return "⚠️ Error: Empty input payload.";
    const firstWord = parts[0].toUpperCase();

    // 1. Handle Room Onboarding / Entry Checkout Transactions
    if (!isNaN(firstWord) && firstWord.length === 4) {
        const roomCode = firstWord;

        if (parts.length >= 4) {
            // A room only ever comes into existence through the gated /host
            // flow now -- this used to auto-create one right here for any
            // unrecognized code, which was a live bypass of the entire
            // access-code gate (and hardcoded a 30-question bank on top of
            // it, independent of whatever the real default was).
            if (!activeRooms[roomCode]) {
                return `⚠️ Room ${roomCode} not found. Ask your host for the current lobby code.`;
            }

            const currentRoom = activeRooms[roomCode];
            currentRoom.lastActivity = Date.now();
            // A room sitting in its post-empty grace period is still fully
            // alive -- anyone walking back in (new face or a returning
            // player) cancels the countdown to closing it.
            if (currentRoom.emptyRoomTimeout) {
                clearTimeout(currentRoom.emptyRoomTimeout);
                currentRoom.emptyRoomTimeout = null;
            }

            parts.shift(); // Evacuate code segment
            let votedModule = parts.pop();
            // Joining no longer carries a vote (Randy, Nov 2026): the phone
            // sends NONE and the player picks a game in the lobby, where a tap
            // is the vote. One game on offer is still picked for you. A phone
            // still showing an old page sends a real key; a key this venue
            // doesn't offer lands on the first one that is offered, as before.
            const allowedModes = allowedModesFor(currentRoom);
            if (allowedModes.length === 1) votedModule = allowedModes[0];
            else if (votedModule === 'NONE') votedModule = null;
            else if (!allowedModes.includes(votedModule)) votedModule = allowedModes[0];
            const playerEmoji = parts.pop() || '👤';
            const playerNickname = parts.join(' ').trim();

            if (!playerNickname) return "⚠️ Setup Error: Blank nickname field.";
            // Matches the phone's input maxlength -- rejected rather than truncated so the
            // stored name (used as the player's key everywhere) is never silently altered.
            // Display-side truncation (ellipsis) handles anything still too long to fit visually.
            if (playerNickname.length > MAX_NAME_LENGTH) return `⚠️ Nickname too long (max ${MAX_NAME_LENGTH} characters).`;

            // A name already claimed by someone else is a genuine collision --
            // whether that identity is currently active or was left behind by
            // whoever holds it. Matching the stored session token is what lets
            // the SAME device silently reclaim its own name later (this is the
            // whole point of the token -- a stranger retyping a taken name,
            // active or not, can't just inherit it). A brand-new name has no
            // existingPlayer at all, so this never blocks a genuine first join.
            const existingPlayer = currentRoom.players[playerNickname];
            // ...unless that name is effectively abandoned: its player left,
            // or their phone has stopped checking in (a closed tab, a dead
            // battery, a different browser). Real play hit this -- someone
            // left by accident, lost their saved session, and couldn't get
            // back in under their own name, which stalled the whole night.
            // A name that's actively in use stays protected.
            const nameIsAbandoned = existingPlayer && (existingPlayer.left
                || Date.now() - (existingPlayer.lastSeen || 0) > PLAYER_QUIET_RECLAIM_MS);
            if (existingPlayer && existingPlayer.sessionToken !== presentedToken && !nameIsAbandoned) {
                return `⚠️ Name taken inside Room ${roomCode}.`;
            }

            // Late joins are welcome any time before the match wraps up -- their
            // phone's status poller will catch them up to whatever phase is live.
            // A finished match still lets its OWN players reconnect (e.g. an
            // auto-resume after the game already ended) -- it just won't let a
            // brand-new stranger join one that's already over.
            if (currentRoom.gameState === 'GAME_OVER' && !existingPlayer) {
                return "⚠️ This match has already ended.";
            }

            let sessionToken;
            if (existingPlayer) {
                // A player who left mid-game and comes back after the room's
                // already moved on to a fresh game (a plain lobby return, or
                // either "Play X Again" shortcut) missed that reset entirely
                // -- resetRoomToLobby's reset loop only ever touches players
                // who were still active at the time, so a left player's old
                // score/badges from the PREVIOUS game would otherwise still
                // be sitting on their record, ready to carry straight into
                // whatever mode gets played next. room.gameEpoch bumps on
                // every such reset; a mismatch here means this player missed
                // the most recent one and needs it applied now, on rejoin.
                if (existingPlayer.statsEpoch !== currentRoom.gameEpoch) {
                    resetPlayerStatsForFreshGame(existingPlayer);
                    existingPlayer.statsEpoch = currentRoom.gameEpoch;
                }
                existingPlayer.left = false;
                existingPlayer.lastSeen = Date.now();
                existingPlayer.phoneHandle = fromPhone;
                existingPlayer.emoji = playerEmoji;
                if (votedModule) existingPlayer.vote = votedModule; // a rejoin keeps the vote it had
                sessionToken = existingPlayer.sessionToken;
            } else {
                sessionToken = randomUUID();
                currentRoom.players[playerNickname] = {
                    phoneHandle: fromPhone,
                    name: playerNickname,
                    emoji: playerEmoji,
                    vote: votedModule,
                    categoryVote: null,
                    requestedStart: false,
                    score: 0,
                    correctAnswers: 0,
                    questionsFaced: 0, // questions you had a chance to answer -- the Info page's "right x/y"
                    currentStreak: 0,
                    timesFastest: 0, // lifetime count, purely for tie-breaking -- independent of the bolt badge's live per-round status
                    bullseyeCount: 0, // On the Spectrum exact matches -- also a tiebreak field
                    impostorCatchStreak: 0, // EmpossDurr: consecutive correct accuse-vote calls, see updateImpostorCatchStreaks
                    awards: {},
                    statsEpoch: currentRoom.gameEpoch || 0, // matches the room's current game -- see the rejoin branch above
                    sessionToken, // proves later requests claiming this name are from the same device -- see play.html's auto-resume flow
                    left: false,
                    lastSeen: Date.now(), // refreshed by every status poll -- see PLAYER_QUIET_RECLAIM_MS
                    joinedAt: new Date()
                };
            }

            const playersArray = Object.values(currentRoom.players).filter(p => !p.left);
            if (currentRoom.gameState !== 'LOBBY') placeTeamlessPlayers(currentRoom);
            broadcastToRoom(roomCode, { type: 'LEADERBOARD_UPDATE', players: playersArray });
            broadcastTeams(roomCode);

            // Module voting and the lobby clock are only meaningful pre-game --
            // restarting them for a late joiner would silently reset a match
            // already in progress (executeLobbyPhaseExpiration would fire again
            // in 60s and stomp on whatever real phase is live by then).
            if (currentRoom.gameState === 'LOBBY') {
                currentRoom.votes = emptyModeVotes(currentRoom);
                playersArray.forEach(p => {
                    if (currentRoom.votes[p.vote] !== undefined) currentRoom.votes[p.vote]++;
                });
                broadcastToRoom(roomCode, { type: 'VOTE_UPDATE', votes: currentRoom.votes, totalVotes: playersArray.length, voters: lobbyVoters(currentRoom) });

                if (currentRoom.lobbyWaitingForVote) lobbyVoteCast(roomCode);
                else if (lobbySecondsFor(currentRoom) === LOBBY_SECONDS) {
                    startLobbyCountdown(roomCode);
                    broadcastToRoom(roomCode, { type: 'LOBBY_TIMER_TICK', secondsLeft: `${LOBBY_SECONDS} s` });
                }

                return { reply: `Welcome to RandoMania, ${playerNickname}! Entry logged live.`, sessionToken };
            }

            return {
                reply: existingPlayer
                    ? `Welcome back, ${playerNickname}! Rejoining Room ${roomCode} with your score intact.`
                    : `Welcome to RandoMania, ${playerNickname}! Jumping into the action already in progress.`,
                sessionToken
            };
        }
    }

    // 2. Room resolution. Prefer the room code the phone told us it's in --
    // every real client sends this now (set in localStorage at join time).
    // The old behavior searched every room in memory for a name/phoneHandle
    // match with `for...in`, which iterates numeric-string keys (room codes)
    // in ascending numeric order, NOT creation order -- so once the server had
    // accumulated multiple rooms across a long testing session, a player could
    // get silently matched into an old, numerically-lower-coded stale room
    // that happened to share their name, rather than the room they were
    // actually looking at. That fallback search still exists below for any
    // caller that doesn't supply a roomCode, but now prefers the
    // most-recently-active room on a name collision instead of the smallest
    // room code.
    let associatedRoomCode = null;
    let actingPlayerName = null;

    if (explicitRoomCode && activeRooms[explicitRoomCode]) {
        const directMatch = Object.values(activeRooms[explicitRoomCode].players)
            .find(p => p.phoneHandle === fromPhone || p.name === fromPhone);
        if (directMatch) {
            associatedRoomCode = explicitRoomCode;
            actingPlayerName = directMatch.name;
        }
    }

    if (!associatedRoomCode) {
        const roomCodesByRecency = Object.keys(activeRooms)
            .sort((a, b) => (activeRooms[b].lastActivity || 0) - (activeRooms[a].lastActivity || 0));

        for (const code of roomCodesByRecency) {
            const match = Object.values(activeRooms[code].players).find(p => p.phoneHandle === fromPhone || p.name === fromPhone);
            if (match) {
                associatedRoomCode = code;
                actingPlayerName = match.name;
                break;
            }
        }

        // SOLO TESTING AUTOCORRECT SHIELD: Fallback safely if a browser string header matches an unallocated key
        if (!associatedRoomCode) {
            for (const code of roomCodesByRecency) {
                const currentRoomPlayers = Object.values(activeRooms[code].players);
                if (currentRoomPlayers.length > 0) {
                    associatedRoomCode = code;
                    actingPlayerName = currentRoomPlayers[0].name; // Auto-bind onto the first registered profile row
                    break;
                }
            }
        }
    }

    if (!associatedRoomCode) return "⚠️ Setup Warning: Join a live room first.";
    const currentRoom = activeRooms[associatedRoomCode];
    const player = currentRoom.players[actingPlayerName];

    // A player who left is out of the active roster until they rejoin through
    // the login screen (same room code + name) -- block any further game
    // actions from their stale phone session in the meantime.
    if (player.left) return `⚠️ You left Room ${associatedRoomCode}. Rejoin from the lobby screen to keep playing.`;

    // 2.5 Handle "Leave Room" -- lets a player step away without leaving the
    // rest of the room stuck waiting on their START vote or their answer.
    if (cleanText.toUpperCase() === 'LEAVE') {
        player.left = true;
        player.requestedStart = false;
        delete currentRoom.answers[actingPlayerName];

        const remainingActivePlayers = Object.values(currentRoom.players).filter(p => !p.left);
        broadcastToRoom(associatedRoomCode, { type: 'LEADERBOARD_UPDATE', players: remainingActivePlayers });
        broadcastTeams(associatedRoomCode);

        // The leaver's end-the-game vote goes with them, and the bar drops
        // with the room's size -- the votes already in may now be enough.
        if (currentRoom.endVotes && currentRoom.endVotes.size && remainingActivePlayers.length > 0) {
            currentRoom.endVotes.delete(actingPlayerName);
            const tally = endGameVoteFor(currentRoom, null);
            if (tally && tally.votes > 0 && tally.votes >= tally.needed) resetRoomToLobby(associatedRoomCode);
            else if (tally) broadcastToRoom(associatedRoomCode, { type: 'END_VOTE_UPDATE', votes: tally.votes, total: tally.total, needed: tally.needed });
        }

        // Re-check whichever gate the current phase is waiting on -- leaving
        // shouldn't leave everyone else stuck if they'd already cleared it.
        if (remainingActivePlayers.length > 0) {
            if (currentRoom.gameState === 'LOBBY' && remainingActivePlayers.every(p => p.requestedStart)) {
                remainingActivePlayers.forEach(p => p.requestedStart = false);
                executeLobbyPhaseExpiration(associatedRoomCode);
            } else if (currentRoom.gameState === 'CATEGORY_VOTE' && remainingActivePlayers.every(p => p.requestedStart)) {
                remainingActivePlayers.forEach(p => p.requestedStart = false);
                executeCategoryPhaseExpiration(associatedRoomCode);
            } else if (currentRoom.gameState === 'CATEGORY_VOTE') {
                checkTriviaAllPicked(associatedRoomCode);
            } else if (currentRoom.gameState === 'GAME_ROUND') {
                const totalAnswersLogged = remainingActivePlayers.filter(p => currentRoom.answers[p.name] !== undefined).length;
                if (totalAnswersLogged === remainingActivePlayers.length) {
                    fastForwardToReveal(associatedRoomCode);
                }
            } else if (currentRoom.gameState === 'EMPOSSDURR_ROUND' && currentRoom.empossdurr) {
                const ed = currentRoom.empossdurr;
                // The impostor leaving mid-round breaks the round's whole
                // premise (nobody left to catch) -- just move on rather than
                // leave everyone stuck talking about someone who's gone.
                if (actingPlayerName === ed.impostorName) {
                    startEmpossDurrRound(associatedRoomCode);
                } else if (ed.phase === 'DISCUSSION') {
                    ed.readyToAccuse.delete(actingPlayerName);
                    broadcastEmpossDurrReadyUpdate(associatedRoomCode);
                    const neededForMajority = Math.floor(remainingActivePlayers.length / 2) + 1;
                    if (ed.readyToAccuse.size >= neededForMajority) {
                        startEmpossDurrAccuseVote(associatedRoomCode);
                    } else {
                        ed.skipVotes.delete(actingPlayerName);
                        broadcastEmpossDurrSkipUpdate(associatedRoomCode);
                        if (ed.skipVotes.size >= neededForMajority) {
                            skipEmpossDurrRound(associatedRoomCode);
                        }
                    }
                } else if (ed.phase === 'ACCUSE_VOTE') {
                    delete ed.accuseVotes[actingPlayerName];
                    // Same non-juror treatment as DECLARE_VERDICT just below --
                    // this branch only ever runs for a real accuser leaving
                    // (the impostor leaving is caught by the branch above), but
                    // the impostor is still active and still excluded from the
                    // count being compared against.
                    const accusers = remainingActivePlayers.filter(p => p.name !== ed.impostorName);
                    const accuserVotesCast = Object.keys(ed.accuseVotes).filter(n => n !== ed.impostorName).length;
                    if (accuserVotesCast === accusers.length) {
                        tallyEmpossDurrAccuseVotes(associatedRoomCode);
                    }
                } else if (ed.phase === 'DECLARE_VERDICT') {
                    delete ed.declareVotes[actingPlayerName];
                    const jurors = remainingActivePlayers.filter(p => p.name !== ed.impostorName);
                    if (Object.keys(ed.declareVotes).length === jurors.length) {
                        tallyEmpossDurrDeclareVerdict(associatedRoomCode);
                    }
                }
            } else if (currentRoom.gameState === 'GAME_OVER' && currentRoom.returnVotes) {
                currentRoom.returnVotes.delete(actingPlayerName);
                // Whoever's left may now all have voted -- don't make them
                // wait out the backstop for someone who's gone.
                if (currentRoom.returnVotes.size > 0 && remainingActivePlayers.every(p => currentRoom.returnVotes.has(p.name))) {
                    if (currentRoom.lineupPlaying) finishLineupGame(associatedRoomCode);
                    else resolveReturnToLobbyVote(associatedRoomCode);
                } else {
                    broadcastToRoom(associatedRoomCode, {
                        type: 'RETURN_VOTE_UPDATE',
                        votedCount: currentRoom.returnVotes.size,
                        totalNeeded: remainingActivePlayers.length
                    });
                }
            } else if (currentRoom.gameState === 'PROFILER_ROUND' && currentRoom.profiler) {
                handleProfilerLeave(associatedRoomCode);
            } else if (currentRoom.gameState === 'FLAG_ME_DOWN_ROUND' && currentRoom.flagMeDown) {
                checkFlagMeDownAllLocked(associatedRoomCode);
            } else if (currentRoom.gameState === 'PIN_DROP_ROUND' && currentRoom.pinDrop) {
                checkPinDropAllLocked(associatedRoomCode);
            } else if (currentRoom.gameState === 'MEDIUM_RARE_ROUND' && currentRoom.mediumRare) {
                checkMediumRareAllPicked(associatedRoomCode);
            } else if (currentRoom.gameState === 'LETTER_RIP_ROUND' && currentRoom.letterRip) {
                checkLetterRipAllPicked(associatedRoomCode);
                checkSpotlightAfterLeave(associatedRoomCode);
            } else if (currentRoom.gameState === 'TRIVI_YEAH_II_ROUND' && currentRoom.triviYeahII) {
                handleTriviYeahIILeave(associatedRoomCode, actingPlayerName);
            } else if (currentRoom.gameState === 'ON_THE_SPECTRUM_ROUND' && currentRoom.onTheSpectrum) {
                const ots = currentRoom.onTheSpectrum;
                if (actingPlayerName === ots.namedPlayerName && ots.phase === 'SET_TARGET') {
                    // Nothing to guess without a locked target -- scrap this
                    // slot and move straight to the next scheduled round.
                    startOnTheSpectrumRound(associatedRoomCode);
                } else if (ots.phase === 'GUESSING') {
                    delete ots.guesses[actingPlayerName];
                    const guessersNeeded = remainingActivePlayers.filter(p => p.name !== ots.namedPlayerName).length;
                    if (Object.keys(ots.guesses).length >= guessersNeeded) {
                        revealOnTheSpectrumRound(associatedRoomCode);
                    } else {
                        broadcastOnTheSpectrumLockInUpdate(associatedRoomCode);
                    }
                } else if (ots.phase === 'REVEAL') {
                    ots.continueVotes.delete(actingPlayerName);
                    const neededForMajority = Math.floor(remainingActivePlayers.length / 2) + 1;
                    if (ots.continueVotes.size >= neededForMajority) {
                        // startOnTheSpectrumRound clears both the vote's
                        // backstop timeout and the countdown-tick interval
                        // itself, right at its top.
                        startOnTheSpectrumRound(associatedRoomCode);
                    } else {
                        broadcastToRoom(associatedRoomCode, {
                            type: 'ON_THE_SPECTRUM_CONTINUE_UPDATE',
                            votedCount: ots.continueVotes.size,
                            totalNeeded: remainingActivePlayers.length
                        });
                    }
                }
            }
        } else {
            // The last active player just left -- rather than releasing the
            // room immediately, give it ROOM_EMPTY_GRACE_MS before actually
            // closing it. The room (and its room code) stays reserved and
            // exactly as it was the whole time, so a group that's just
            // stepping away briefly can walk right back into the same code
            // instead of recreating everything. Cancelled on the way back in
            // -- see the join handler.
            if (currentRoom.emptyRoomTimeout) clearTimeout(currentRoom.emptyRoomTimeout);
            currentRoom.emptyRoomTimeout = setTimeout(() => {
                currentRoom.emptyRoomTimeout = null;
                closeRoom(associatedRoomCode);
            }, ROOM_EMPTY_GRACE_MS);
        }

        return `You've left Room ${associatedRoomCode}. Come back any time using the same name to pick up where you left off.`;
    }

    // The venue's announcement is on: game input waits until it's over
    // (the phones show the announcement, with nothing to tap).
    if (currentRoom.announcement) return "⚠️ One moment. The game picks up right after the announcement.";

    // Teams (Nov 2026): the lobby switch, starting and joining a team.
    const teamReply = handleTeamCommand(associatedRoomCode, player, cleanText);
    if (teamReply !== null) return teamReply;
    markTeamAction(currentRoom, player, cleanText);

    // 2.6 Handle re-voting for a different game mode while sitting in the
    // lobby -- e.g. after "Main Menu" bounces everyone back from a finished
    // game. player.vote is otherwise cast once at join time and never
    // touched again, which meant a room was stuck replaying whatever mode
    // it first picked forever, with no way to ever pick a different one.
    // Reuses the exact same mode keys the join form already sends.
    if (currentRoom.gameState === 'LOBBY' && currentRoom.votes) {
        const modeChoice = cleanText.toUpperCase();
        if (Object.prototype.hasOwnProperty.call(currentRoom.votes, modeChoice)) {
            player.vote = modeChoice;

            const activePlayers = Object.values(currentRoom.players).filter(p => !p.left);
            currentRoom.votes = emptyModeVotes(currentRoom);
            activePlayers.forEach(p => { if (currentRoom.votes[p.vote] !== undefined) currentRoom.votes[p.vote]++; });

            broadcastToRoom(associatedRoomCode, { type: 'VOTE_UPDATE', votes: currentRoom.votes, totalVotes: activePlayers.length, voters: lobbyVoters(currentRoom) });
            lobbyVoteCast(associatedRoomCode);

            return 'Vote counted.';
        }
    }

    // 3. DEMOCRACY WITH OOMPH: Clock skipping override calculation loops
    if (cleanText.toUpperCase() === 'START') {
        // Main Menu from Game Over -- everyone-votes-or-backstop-timer, see
        // castReturnToLobbyVote for how that rule got here.
        if (currentRoom.gameState === 'GAME_OVER') {
            return castReturnToLobbyVote(associatedRoomCode, actingPlayerName, 'START');
        }

        player.requestedStart = true;
        // No game picked yet: the press is remembered, but nothing starts
        // until someone votes (Randy, Nov 2026 -- the room decides).
        if (currentRoom.gameState === 'LOBBY' && !lobbyHasAVote(currentRoom) && !lineupActive(currentRoom)) return "⚠️ Pick a game first.";

        const playersList = Object.values(currentRoom.players).filter(p => !p.left);
        const startRequestsCount = playersList.filter(p => p.requestedStart === true).length;

        console.log(`[Democracy Check] Room ${associatedRoomCode}: ${startRequestsCount}/${playersList.length} players voted START.`);

        if (startRequestsCount === playersList.length) {
            playersList.forEach(p => p.requestedStart = false); // Wipe trigger parameters clean for safety

            if (currentRoom.gameState === 'LOBBY') {
                executeLobbyPhaseExpiration(associatedRoomCode);
                // Most modes skip the category-vote screen entirely now (On the
                // Spectrum, EmpossDurr, and Trivi-Yeah's auto-picked deck) -- this
                // reply has to stay true whether the room lands on a category
                // vote or straight on the first question/round.
                return "Consensus secured! Game's starting!";
            } else if (currentRoom.gameState === 'CATEGORY_VOTE') {
                executeCategoryPhaseExpiration(associatedRoomCode);
                return "Consensus secured! Shifting to active trivia round.";
            }
        }
        return `Start intent recorded (${startRequestsCount}/${playersList.length} votes secured). Waiting for consensus.`;
    }

    // 3.5. "Play Again" -- same mode, same roster, fresh stats. Shares the
    // Game Over vote with Main Menu (START above); resolveReturnToLobbyVote
    // decides between them once everyone's voted or the backstop runs out.
    // Vote to end the game (see castEndGameVote).
    if (/^ENDVOTE( CANCEL)?$/i.test(cleanText)) {
        return castEndGameVote(associatedRoomCode, actingPlayerName, !/CANCEL/i.test(cleanText));
    }

    // The night's finale: "Keep playing" (see startLineupFinale).
    if (cleanText.toUpperCase() === 'KEEP' && currentRoom.gameState === 'LINEUP_FINALE') {
        return keepPlaying(associatedRoomCode, actingPlayerName);
    }

    // Venue break: "I'm back" (see runVenueBreak).
    if (cleanText.toUpperCase() === 'BACK' && currentRoom.gameState === 'VENUE_BREAK') {
        return markBackFromBreak(associatedRoomCode, actingPlayerName);
    }

    if (cleanText.toUpperCase() === 'PLAY_AGAIN' && currentRoom.gameState === 'GAME_OVER') {
        return castReturnToLobbyVote(associatedRoomCode, actingPlayerName, 'PLAY_AGAIN');
    }

    // 4. Handle Sub-Category Voting Selection Track Overrides (Phase 2)
    if (currentRoom.gameState === 'CATEGORY_VOTE') {
        const choice = cleanText.toUpperCase();
        const validCategoryKeys = Object.keys(currentRoom.categoryVotes);
        if (validCategoryKeys.includes(choice)) {
            player.categoryVote = choice;

            currentRoom.categoryVotes = {};
            validCategoryKeys.forEach(key => { currentRoom.categoryVotes[key] = 0; });
            const activePlayers = Object.values(currentRoom.players).filter(p => !p.left);
            let totalSubVotes = 0;

            activePlayers.forEach(p => {
                if (p.categoryVote) {
                    currentRoom.categoryVotes[p.categoryVote]++;
                    totalSubVotes++;
                }
            });

            broadcastToRoom(associatedRoomCode, {
                type: 'CATEGORY_VOTE_UPDATE',
                votes: currentRoom.categoryVotes,
                totalVotes: totalSubVotes
            });
            checkTriviaAllPicked(associatedRoomCode);

            return `Got it, ${player.name}! Sub-vote recorded.`;
        }
    }

    // 5. Handle Live Active Choice Submissions (Phase 3)
    if (currentRoom.gameState === 'GAME_ROUND') {
        const answerChoice = cleanText.toUpperCase();
        if (currentRoom.answerSpread) return `⚠️ Time's up. Answers are locked.`;
        if (['A', 'B', 'C', 'D'].includes(answerChoice)) {
            if (!(actingPlayerName in currentRoom.answers)) {
                currentRoom.answerOrder = currentRoom.answerOrder || [];
                currentRoom.answerOrder.push(actingPlayerName);
            }
            currentRoom.answers[actingPlayerName] = answerChoice;
            // Lets the TV light up this player's per-round status indicator
            // immediately, without waiting for the reveal broadcast.
            broadcastToRoom(associatedRoomCode, { type: 'ANSWER_SUBMITTED', playerName: actingPlayerName });

            const totalPlayersCount = Object.values(currentRoom.players).filter(p => !p.left).length;
            const totalAnswersLogged = Object.keys(currentRoom.answers).length;

            console.log(`[Match Engine] Submission received from ${player.name}: "${answerChoice}". Total logged: ${totalAnswersLogged}/${totalPlayersCount}`);

            if (totalAnswersLogged === totalPlayersCount) {
                console.log(`🚀 [Match Engine] Final submission secured! Fast-forwarding clock to ${FAST_FORWARD_SECONDS}s.`);
                fastForwardToReveal(associatedRoomCode);
            }
            return `Got it, ${player.name}! Option ${answerChoice} logged.`;
        }
    }

    // 5.1 Trivi-Yeah II: tile pick -- current picker only, PICK_TILE phase only
    if (currentRoom.gameState === 'TRIVI_YEAH_II_ROUND' && currentRoom.triviYeahII.phase === 'PICK_TILE') {
        const pickMatch = /^PICK (\d+)$/.exec(cleanText.toUpperCase());
        if (pickMatch) {
            const ty2 = currentRoom.triviYeahII;
            if (actingPlayerName !== ty2.currentPicker) {
                return `⚠️ Not your pick. Waiting on ${ty2.currentPicker}.`;
            }
            const cellIndex = parseInt(pickMatch[1], 10);
            const cell = ty2.grid[cellIndex];
            if (!cell || cell.cleared) {
                return `⚠️ That tile isn't available.`;
            }
            startTriviYeahIITileReveal(associatedRoomCode, cellIndex);
            return `Nice pick, ${player.name}!`;
        }
    }

    // 5.15 Trivi-Yeah II: trap setting -- the sweeper only, TRAP_SET phase.
    // "TRAP <tile> <TYPE>" or "TRAP_SKIP". Same reply either way, and
    // whether it actually stuck (vs. fizzling on a Doubler) is never said.
    if (currentRoom.gameState === 'TRIVI_YEAH_II_ROUND' && currentRoom.triviYeahII.phase === 'TRAP_SET') {
        const ty2 = currentRoom.triviYeahII;
        const upper = cleanText.toUpperCase();
        if (upper === 'TRAP_SKIP' || upper.startsWith('TRAP ')) {
            if (actingPlayerName !== ty2.trapSetter) return `⚠️ ${ty2.trapSetter} is busy with something. Hang tight!`;
            if (upper === 'TRAP_SKIP') {
                placeTriviYeahIITrap(associatedRoomCode, null, null);
                return `No trap this time. Back to the board!`;
            }
            const match = /^TRAP (\d+) (PANTS_ON_FIRE|HOT_SEAT|WEDGIE)$/.exec(upper);
            const cell = match ? ty2.grid[parseInt(match[1], 10)] : null;
            if (!cell || cell.cleared) return `⚠️ Pick an open tile and a trap.`;
            placeTriviYeahIITrap(associatedRoomCode, parseInt(match[1], 10), match[2]);
            return `Trap set. 🤫`;
        }
    }

    // 5.2 Trivi-Yeah II: live answer submissions -- ANSWERING phase only.
    // PASS is a genuine third option alongside A-D, not a fallback -- it's
    // the deliberate "sit this one out" opt-out from the wrong-answer
    // penalty (see evaluateTriviYeahIIAnswers), tracked and broadcast
    // exactly like a lettered answer so the room sees it as a real response.
    // A Doubler tile is different: only the picker answers (everyone else
    // already placed their side bet instead), and PASS doesn't make sense
    // on a question you already committed a wager to -- A-D only, from the
    // picker alone.
    if (currentRoom.gameState === 'TRIVI_YEAH_II_ROUND' && currentRoom.triviYeahII.phase === 'ANSWERING') {
        const ty2 = currentRoom.triviYeahII;
        const answerChoice = cleanText.toUpperCase();
        const trapType = ty2.trap ? ty2.trap.type : null;
        // Doubler and Hot Seat: the picker answers alone. Those two plus
        // Pants on Fire: no passing.
        const isDoublerQuestion = !!ty2.doubler || trapType === 'HOT_SEAT';
        const noPass = isDoublerQuestion || trapType === 'PANTS_ON_FIRE';
        const validChoices = noPass ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D', 'PASS'];
        if (noPass && answerChoice === 'PASS') return `⚠️ No passing on this one!`;

        if (validChoices.includes(answerChoice)) {
            if (currentRoom.answerSpread) return `⚠️ Time's up. Answers are locked.`;
            if (isDoublerQuestion && actingPlayerName !== ty2.currentPicker) {
                return trapType === 'HOT_SEAT'
                    ? `⚠️ Only ${ty2.currentPicker} answers this one. They're in the Hot Seat.`
                    : `⚠️ Only ${ty2.currentPicker} answers this one. It's their Doubler.`;
            }
            if (!(actingPlayerName in ty2.answers)) {
                ty2.answerOrder.push(actingPlayerName);
            }
            ty2.answers[actingPlayerName] = answerChoice;
            broadcastToRoom(associatedRoomCode, { type: 'ANSWER_SUBMITTED', playerName: actingPlayerName });

            // A Doubler only ever waits on one answer (the picker's); a
            // normal tile waits on everyone.
            const totalAnswersLogged = Object.keys(ty2.answers).length;
            if (isDoublerQuestion) {
                fastForwardTriviYeahIIReveal(associatedRoomCode);
            } else {
                const totalPlayersCount = Object.values(currentRoom.players).filter(p => !p.left).length;
                if (totalAnswersLogged === totalPlayersCount) {
                    fastForwardTriviYeahIIReveal(associatedRoomCode);
                }
            }
            return answerChoice === 'PASS' ? `Got it, ${player.name}. Passing this one.` : `Got it, ${player.name}! Option ${answerChoice} logged.`;
        }
    }

    // 5.3 Trivi-Yeah II: Doubler wager -- current picker only, DOUBLER_WAGER phase.
    if (currentRoom.gameState === 'TRIVI_YEAH_II_ROUND' && currentRoom.triviYeahII.phase === 'DOUBLER_WAGER') {
        const wagerMatch = /^WAGER (\d+)$/.exec(cleanText.toUpperCase());
        if (wagerMatch) {
            const ty2 = currentRoom.triviYeahII;
            if (actingPlayerName !== ty2.currentPicker) {
                return `⚠️ Only ${ty2.currentPicker} wagers on their own Doubler.`;
            }
            const cell = ty2.grid[ty2.activeCellIndex];
            const maxWager = Math.max(player.score, cell.points);
            const amount = Math.min(Math.max(0, parseInt(wagerMatch[1], 10)), maxWager);
            resolveTriviYeahIIWager(associatedRoomCode, amount);
            return `Wager locked in at ${amount} points, ${player.name}!`;
        }
    }

    // 5.4 Trivi-Yeah II: Doubler side bets -- everyone except the picker,
    // DOUBLER_SIDE_BET phase. Every side bet stakes the tile's own fixed
    // value, same for every bettor -- no amount to enter, just a direction
    // (or Pass to sit it out). (Briefly let each bettor pick their own
    // amount -- reverted after playtesting: not worth the typing-on-a-phone
    // friction for how rarely a Doubler comes up.)
    if (currentRoom.gameState === 'TRIVI_YEAH_II_ROUND' && currentRoom.triviYeahII.phase === 'DOUBLER_SIDE_BET') {
        const betChoice = cleanText.toUpperCase();
        if (['FOR', 'AGAINST', 'PASS'].includes(betChoice) || betChoice === 'BET_FOR' || betChoice === 'BET_AGAINST' || betChoice === 'BET_PASS') {
            const ty2 = currentRoom.triviYeahII;
            if (actingPlayerName === ty2.currentPicker) {
                return `⚠️ You're the one on the hook this time. No side bet for you.`;
            }
            const choice = betChoice.replace('BET_', '');
            // The last round's side bets stake 2x the tile (see revealTriviYeahIIDoubler).
            const amount = choice === 'PASS' ? 0 : ty2.grid[ty2.activeCellIndex].points * (ty2.doubler.multiplier || 1);
            ty2.doubler.sideBets[actingPlayerName] = { choice, amount };
            broadcastToRoom(associatedRoomCode, { type: 'ANSWER_SUBMITTED', playerName: actingPlayerName });

            const eligibleBettors = Object.values(currentRoom.players).filter(p => !p.left && p.name !== ty2.currentPicker);
            const betsLogged = eligibleBettors.filter(p => p.name in ty2.doubler.sideBets).length;
            if (betsLogged === eligibleBettors.length) {
                fastForwardTriviYeahIISideBets(associatedRoomCode);
            }
            return choice === 'PASS' ? `Got it, ${player.name}. Sitting this bet out.` : `Got it, ${player.name}! Betting ${amount} points ${choice}.`;
        }
    }

    // 5.4b Trivi-Yeah II: Final Wager -- private wager against your own
    // score, WAGER phase, any active player. One-shot (no resubmitting) --
    // the whole point is it stays secret from everyone else until reveal.
    if (currentRoom.gameState === 'TRIVI_YEAH_II_FINAL_WAGER' && currentRoom.finalWager.phase === 'WAGER') {
        const wagerMatch = /^FWAGER\s+(\d+)$/i.exec(cleanText);
        if (wagerMatch) {
            const fw = currentRoom.finalWager;
            if (actingPlayerName in fw.wagers) {
                return `⚠️ Wager already locked in. No changing it now.`;
            }
            const amount = Math.min(Math.max(0, parseInt(wagerMatch[1], 10)), Math.max(player.score, 0));
            fw.wagers[actingPlayerName] = amount;
            // Everything you had on the line -- the TV stamps it "ALL IN!" at
            // the reveal (the phone's Risk It All button; Randy's son's idea).
            if (amount > 0 && amount === player.score) {
                fw.allIn = fw.allIn || {};
                fw.allIn[actingPlayerName] = true;
            }
            broadcastToRoom(associatedRoomCode, { type: 'ANSWER_SUBMITTED', playerName: actingPlayerName });

            const activePlayers = Object.values(currentRoom.players).filter(p => !p.left);
            if (activePlayers.every(p => p.name in fw.wagers)) {
                openTriviYeahIIFinalAnswerPhase(associatedRoomCode);
            }
            return `Wager locked in, ${player.name}. Keep it secret!`;
        }
    }

    // 5.4c Trivi-Yeah II: Final Wager -- free-text answer, ANSWER phase, any
    // active player. Resubmittable right up until time's up, same as
    // changing your mind on a written answer before the buzzer -- only the
    // last value in before the 30s clock hits zero counts.
    if (currentRoom.gameState === 'TRIVI_YEAH_II_FINAL_WAGER' && currentRoom.finalWager.phase === 'ANSWER') {
        const answerMatch = /^FANSWER(?:\s+([\s\S]*))?$/i.exec(cleanText);
        if (answerMatch) {
            const fw = currentRoom.finalWager;
            fw.answers[actingPlayerName] = (answerMatch[1] || '').trim();
            broadcastToRoom(associatedRoomCode, { type: 'ANSWER_SUBMITTED', playerName: actingPlayerName });
            return `Final answer locked in, ${player.name}!`;
        }
        // Flag Me Down: open a clue on your own phone, for a share of your
        // winnings. Can't be closed again once opened.
        const hintMatch = /^FHINT\s+([A-Z]+)$/i.exec(cleanText);
        const fwHints = currentRoom.finalWager.hints;
        if (hintMatch && fwHints && fwHints.some(h => h.kind === hintMatch[1].toUpperCase())) {
            const fw = currentRoom.finalWager;
            const kind = hintMatch[1].toUpperCase();
            fw.hintsUsed[actingPlayerName] = fw.hintsUsed[actingPlayerName] || [];
            if (!fw.hintsUsed[actingPlayerName].includes(kind)) fw.hintsUsed[actingPlayerName].push(kind);
            return `Clue opened. Your winnings drop to ${Math.round(100 * finalWagerWinShare(fw, actingPlayerName))}%.`;
        }
    }

    // 5.5. EmpossDurr round messages
    if (currentRoom.gameState === 'EMPOSSDURR_ROUND') {
        const ed = currentRoom.empossdurr;
        const command = cleanText.toUpperCase();

        // The impostor's declare button preempts whatever's currently
        // happening (open talk or an in-flight accuse vote) -- see design
        // chat: this is deliberately the one action allowed to interrupt
        // another phase, since real-table it was the impostor physically
        // speaking up, which nothing could stop either.
        if (command === 'DECLARE') {
            if (actingPlayerName !== ed.impostorName) {
                return "⚠️ Only the impostor can declare.";
            }
            if (ed.phase === 'DECLARE_VERDICT') {
                return "The declaration is already in progress.";
            }
            startEmpossDurrDeclare(associatedRoomCode);
            return "You've declared! Say your guess out loud now.";
        }

        if (ed.phase === 'DISCUSSION' && (command === 'READY_TOGGLE')) {
            if (ed.readyToAccuse.has(actingPlayerName)) {
                ed.readyToAccuse.delete(actingPlayerName);
            } else {
                ed.readyToAccuse.add(actingPlayerName);
            }
            broadcastEmpossDurrReadyUpdate(associatedRoomCode);

            const activePlayers = Object.values(currentRoom.players).filter(p => !p.left);
            const neededForMajority = Math.floor(activePlayers.length / 2) + 1;
            if (ed.readyToAccuse.size >= neededForMajority) {
                startEmpossDurrAccuseVote(associatedRoomCode);
                return "Majority's ready. Vote is on!";
            }
            return ed.readyToAccuse.has(actingPlayerName)
                ? "You're marked ready to accuse."
                : "Ready status retracted.";
        }

        // A repeat word, or a clue nobody can work with -- any player can
        // flag it, and once a majority agree the round is scrapped for a
        // freshly-drawn one. No score/badge changes, impostor stays hidden,
        // same majority threshold as the ready-to-accuse toggle above.
        if (ed.phase === 'DISCUSSION' && (command === 'SKIP_TOGGLE')) {
            if (ed.skipVotes.has(actingPlayerName)) {
                ed.skipVotes.delete(actingPlayerName);
            } else {
                ed.skipVotes.add(actingPlayerName);
            }
            broadcastEmpossDurrSkipUpdate(associatedRoomCode);

            const activePlayers = Object.values(currentRoom.players).filter(p => !p.left);
            const neededForMajority = Math.floor(activePlayers.length / 2) + 1;
            if (ed.skipVotes.size >= neededForMajority) {
                skipEmpossDurrRound(associatedRoomCode);
                return "Majority wants to skip. New word coming up!";
            }
            return ed.skipVotes.has(actingPlayerName)
                ? "You've flagged this round to skip."
                : "Skip flag retracted.";
        }

        if (ed.phase === 'ACCUSE_VOTE' && (command === 'ACCUSE_ABSTAIN' || command.startsWith('ACCUSE_TARGET:'))) {
            if (actingPlayerName in ed.accuseVotes) {
                return "Vote already locked in for this round.";
            }
            if (command === 'ACCUSE_ABSTAIN') {
                ed.accuseVotes[actingPlayerName] = { mode: 'abstain' };
            } else {
                const targetName = cleanText.slice('ACCUSE_TARGET:'.length);
                if (!currentRoom.players[targetName] || currentRoom.players[targetName].left) {
                    return "⚠️ Unknown player.";
                }
                ed.accuseVotes[actingPlayerName] = { mode: 'accuse', target: targetName };
            }

            // Lets the TV light up this player's tile without revealing
            // what they chose -- same treatment as ANSWER_SUBMITTED, and
            // deliberately unconditional (impostor included): their tile
            // lighting up right along with everyone else's is exactly the
            // camouflage the Abstain option exists for.
            //
            // The displayed votedCount/totalNeeded used to only count real
            // accusers (the actual resolution threshold), which created a
            // real leak: the impostor's own tap always lit their tile
            // without ever moving the number, and that mismatch was visible
            // and consistent round after round -- watch the TV for one
            // round and you've identified the impostor with zero vote
            // content involved. Fixed by decoupling the two: what's shown
            // now is literal activity (every submission, impostor included,
            // against every active player), which always matches the lit
            // tiles 1:1 and leaks nothing. The actual resolution check right
            // below is untouched -- still gated on real accusers only.
            const activePlayers = Object.values(currentRoom.players).filter(p => !p.left);
            const accusers = activePlayers.filter(p => p.name !== ed.impostorName);
            const accuserVotesCast = Object.keys(ed.accuseVotes).filter(n => n !== ed.impostorName).length;
            broadcastToRoom(associatedRoomCode, {
                type: 'EMPOSSDURR_VOTE_SUBMITTED',
                playerName: actingPlayerName,
                votedCount: Object.keys(ed.accuseVotes).length,
                totalNeeded: activePlayers.length
            });

            if (accuserVotesCast === accusers.length) {
                tallyEmpossDurrAccuseVotes(associatedRoomCode);
            }
            return `Got it, ${player.name}! Vote logged.`;
        }

        if (ed.phase === 'DECLARE_VERDICT' && (command === 'DECLARE_YES' || command === 'DECLARE_NO')) {
            if (actingPlayerName === ed.impostorName) {
                return "⚠️ The impostor doesn't get a vote on their own declaration.";
            }
            if (actingPlayerName in ed.declareVotes) {
                return "Vote already locked in.";
            }
            ed.declareVotes[actingPlayerName] = command === 'DECLARE_YES' ? 'yes' : 'no';

            const jurors = Object.values(currentRoom.players).filter(p => !p.left && p.name !== ed.impostorName);
            broadcastToRoom(associatedRoomCode, {
                type: 'EMPOSSDURR_VOTE_SUBMITTED',
                playerName: actingPlayerName,
                votedCount: Object.keys(ed.declareVotes).length,
                totalNeeded: jurors.length
            });

            if (Object.keys(ed.declareVotes).length === jurors.length) {
                tallyEmpossDurrDeclareVerdict(associatedRoomCode);
            }
            return `Got it, ${player.name}! Verdict logged.`;
        }

        return `⚠️ That action isn't available right now.`;
    }

    // 5.55. Profiler round messages
    if (currentRoom.gameState === 'PROFILER_ROUND') {
        return handleProfilerAction(associatedRoomCode, currentRoom, actingPlayerName, cleanText);
    }

    // 5.554. Medium Rare picks
    if (currentRoom.gameState === 'MEDIUM_RARE_ROUND' && currentRoom.mediumRare) {
        const reply = handleMediumRareAction(associatedRoomCode, currentRoom, actingPlayerName, cleanText);
        if (reply) return reply;
    }

    // 5.555. Letter Rip round messages
    if (currentRoom.gameState === 'LETTER_RIP_ROUND' && currentRoom.letterRip) {
        return handleLetterRipAction(associatedRoomCode, currentRoom, actingPlayerName, cleanText);
    }

    // 5.5556. Pin Drop pins
    if (currentRoom.gameState === 'PIN_DROP_ROUND' && currentRoom.pinDrop) {
        return handlePinDropAction(associatedRoomCode, currentRoom, actingPlayerName, cleanText);
    }

    // 5.5555. Double Take taps
    if (currentRoom.gameState === 'DOUBLE_TAKE_ROUND' && currentRoom.doubleTake) {
        return handleDoubleTakeAction(associatedRoomCode, currentRoom, actingPlayerName, cleanText);
    }

    // 5.56. Flag Me Down round messages
    if (currentRoom.gameState === 'FLAG_ME_DOWN_ROUND' && currentRoom.flagMeDown) {
        return handleFlagMeDownAction(associatedRoomCode, currentRoom, actingPlayerName, cleanText);
    }

    // 5.6. On the Spectrum round messages
    if (currentRoom.gameState === 'ON_THE_SPECTRUM_ROUND') {
        const ots = currentRoom.onTheSpectrum;
        const command = cleanText.toUpperCase();

        if (command.startsWith('SET_TARGET:') && ots.phase === 'SET_TARGET') {
            if (actingPlayerName !== ots.namedPlayerName) {
                return "⚠️ Only the named player sets the target this round.";
            }
            const rawValue = parseInt(command.split(':')[1], 10);
            if (Number.isNaN(rawValue)) return "⚠️ Invalid slider value.";
            ots.targetValue = Math.max(0, Math.min(100, rawValue));
            ots.phase = 'GUESSING';

            broadcastToRoom(associatedRoomCode, {
                type: 'ON_THE_SPECTRUM_GUESSING_START',
                namedPlayerName: ots.namedPlayerName,
                statementText: ots.statementText
            });
            broadcastOnTheSpectrumLockInUpdate(associatedRoomCode);
            return "Target locked in. Let the guessing begin!";
        }

        if (command.startsWith('GUESS:') && ots.phase === 'GUESSING') {
            if (actingPlayerName === ots.namedPlayerName) {
                return "⚠️ You're the named player this round. Nothing to guess.";
            }
            if (actingPlayerName in ots.guesses) {
                return "Guess already locked in for this round.";
            }
            const rawValue = parseInt(command.split(':')[1], 10);
            if (Number.isNaN(rawValue)) return "⚠️ Invalid slider value.";
            ots.guesses[actingPlayerName] = Math.max(0, Math.min(100, rawValue));

            broadcastOnTheSpectrumLockInUpdate(associatedRoomCode);

            const activePlayers = Object.values(currentRoom.players).filter(p => !p.left);
            const guessersNeeded = activePlayers.filter(p => p.name !== ots.namedPlayerName).length;
            if (Object.keys(ots.guesses).length >= guessersNeeded) {
                revealOnTheSpectrumRound(associatedRoomCode);
            }
            return `Got it, ${player.name}! Guess locked in.`;
        }

        if (command === 'CONTINUE' && ots.phase === 'REVEAL') {
            return castOnTheSpectrumContinueVote(associatedRoomCode, actingPlayerName);
        }

        return `⚠️ That action isn't available right now.`;
    }

    return `Sorry, ${player.name}, response submission window closed.`;
}

