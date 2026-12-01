// Bot smoke test: every mode played start to finish by bots, all at once.
//
// Why (Nov 2026): there's no test suite, and a change to one mode could
// quietly break another that nobody touched. This plays one room per mode
// at the same time, sped up, through the real server and engine, and fails
// if any room breaks, gets stuck, or never reaches Game Over. Run it before
// every merge that touches the engine.
//
// It also forces the screens real games rarely reach: the Thinking Pants
// traps (one bot answers everything right, so it sweeps columns alone and
// hides Pants on Fire, Hot Seat and Wedgie in turn), Doublers, both Final
// Wagers with clues bought, the Letter Rip Spotlight, a pub room with a
// venue break and the night's tally, and a vote to end a game early. Every
// room also gets the venue's announcement partway in: the room has to
// freeze while it's on (nothing moves) and finish the game after.
//
// LOCAL TEST DATABASE ONLY. It refuses any DATABASE_URL that isn't on
// localhost: it adds two test access codes (SMOKE-HOME, SMOKE-PUB) and only
// reads content otherwise, but the live database is Randy's alone.
// The test database needs the content loaded (content/sql/*.sql and the
// root .sql files).
//
//   DATABASE_URL=postgres://postgres@localhost:54329/postgres node scripts/smoke-test.mjs
//
// Options (environment):
//   MODES=LETTER_RIP,PROFILER   only these rooms (default: all)
//   SPEED=8                     how much faster than real time timers run
//   OLD_TV=1                    with SHOTS: the TV acts like an older TV browser
//   SHOTS=some/folder           a TV screenshot of every room at each new
//                               screen, via Playwright (if installed)
//   PORT=3990
import pg from 'pg';

const DB = process.env.DATABASE_URL || '';
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(DB)) {
    console.error('Refusing to run: DATABASE_URL must point at a local test database (localhost). Never the live one.');
    process.exit(2);
}
const SPEED = Number(process.env.SPEED || 8);
const PORT = Number(process.env.PORT || 3990);
process.env.PORT = String(PORT);
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'smoke-test';
const SHOTS = process.env.SHOTS || '';

// Speed up every timer before the engine loads (it captures them at import).
const realSetTimeout = globalThis.setTimeout;
const realSetInterval = globalThis.setInterval;
globalThis.setTimeout = (fn, ms, ...a) => realSetTimeout(fn, Math.max(1, (ms || 0) / SPEED), ...a);
globalThis.setInterval = (fn, ms, ...a) => realSetInterval(fn, Math.max(1, (ms || 0) / SPEED), ...a);
const sleep = ms => new Promise(r => realSetTimeout(r, ms));

// Count every contained crash and stray error the server logs.
const problems = [];
const realError = console.error;
console.error = (...args) => {
    const text = args.map(a => (a && a.stack) || String(a)).join(' ');
    if (/Error contained|\[Uncaught\]|\[Unhandled promise\]|Couldn't recover/.test(text)) problems.push(text.split('\n').slice(0, 6).join('\n'));
    realError(...args);
};
// The engine is chatty; keep the output to this script's own lines.
const realLog = console.log;
console.log = () => {};
const say = (...a) => realLog(...a);

// Test access codes (local database only, checked above).
const db = new pg.Pool({ connectionString: DB });
await db.query(`INSERT INTO access_codes (code, label, active) VALUES ('SMOKE-HOME', 'smoke test', true) ON CONFLICT (code) DO UPDATE SET active = true`);
await db.query(`INSERT INTO access_codes (code, label, active) VALUES ('SMOKE-PUB', 'smoke test', true) ON CONFLICT (code) DO UPDATE SET active = true`);
// Double Take only shows on a code that ticks it (Nov 24 2026), like Randy's test code.
await db.query(`INSERT INTO access_codes (code, label, active) VALUES ('SMOKE-DT', 'smoke test', true) ON CONFLICT (code) DO UPDATE SET active = true`);
await db.query(`UPDATE access_codes SET allowed_modes = ARRAY['DOUBLE_TAKE'] WHERE code = 'SMOKE-DT'`).catch(() => {});
// Teams (Nov 2026): a code whose rooms decide; needs access_codes_teams.sql.
await db.query(`INSERT INTO access_codes (code, label, active) VALUES ('SMOKE-TEAMS', 'smoke test', true) ON CONFLICT (code) DO UPDATE SET active = true`);
// Pin Drop's local map (Nov 27 2026): a code that plays Central PA; needs pin_drop_local.sql.
await db.query(`INSERT INTO access_codes (code, label, active) VALUES ('SMOKE-MAPS', 'smoke test', true) ON CONFLICT (code) DO UPDATE SET active = true`);
const mapsReady = await db.query(`UPDATE access_codes SET pin_drop_maps = ARRAY['CENTRAL_PA'] WHERE code = 'SMOKE-MAPS'`).then(() => true, () => false);
// Hanover (Nov 28 2026): a town map, with its own room once its places are in.
await db.query(`INSERT INTO access_codes (code, label, active) VALUES ('SMOKE-HANOVER', 'smoke test', true) ON CONFLICT (code) DO UPDATE SET active = true`);
const hanoverReady = mapsReady && await db.query(`UPDATE access_codes SET pin_drop_maps = ARRAY['HANOVER'] WHERE code = 'SMOKE-HANOVER'`)
    .then(() => db.query(`SELECT COUNT(*)::int AS n FROM pin_drop_places WHERE map_key = 'HANOVER' AND active`)).then(r => r.rows[0].n >= 8, () => false);
// A night's lineup (Nov 29 2026): two games in order, a break after the
// first (breaks Off on the code, so the 10-minute default), then voting.
await db.query(`INSERT INTO access_codes (code, label, active) VALUES ('SMOKE-LINEUP', 'smoke test', true) ON CONFLICT (code) DO UPDATE SET active = true`);
const lineupReady = await db.query(`UPDATE access_codes SET itinerary = '[{"mode":"COUNTRY_MONKEY","breakAfter":true},{"mode":"TRIVI_YEAH","breakAfter":false}]'::jsonb WHERE code = 'SMOKE-LINEUP'`).then(() => true, () => false);
const teamsReady = await db.query(`UPDATE access_codes SET teams_mode = 'ROOM', team_size_max = 7 WHERE code = 'SMOKE-TEAMS'`).then(() => true, () => false);
// Board rules, profiles and breaks exist only once their SQL has run.
await db.query(`UPDATE access_codes SET board_rules = 'CLASSIC', profile = 'HOME' WHERE code = 'SMOKE-HOME'`).catch(() => {});
await db.query(`UPDATE access_codes SET profile = 'PUB', venue_name = 'Smoke Test Pub', allowed_modes = NULL, break_minutes = 2, break_notes = ARRAY['Test note one', 'Test note two'] WHERE code = 'SMOKE-PUB'`).catch(() => {});
// Double Take plays only Ready pairs: if none is Ready here, mark the first
// pair on disk Ready with test boxes (local database only).
await db.query(`CREATE TABLE IF NOT EXISTS double_take_photos (name TEXT PRIMARY KEY, spots JSONB NOT NULL DEFAULT '[]'::jsonb, ready BOOLEAN NOT NULL DEFAULT false, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
if (!(await db.query('SELECT 1 FROM double_take_photos WHERE ready')).rows.length) {
    const { readdirSync } = await import('node:fs');
    const pair = readdirSync('public/double-take').find(f => f.endsWith('-original.webp'));
    if (pair) await db.query(`INSERT INTO double_take_photos (name, spots, ready) VALUES ($1, $2::jsonb, true) ON CONFLICT (name) DO UPDATE SET ready = true`,
        [pair.replace('-original.webp', ''), JSON.stringify([[200, 200], [600, 300], [1000, 500], [1300, 800], [400, 900]].map(([x, y]) => ({ x, y, w: 80, h: 60 })))]);
}
await db.end();

await import('../src/server.js');
const { handleIncomingMessage, activeRooms, queueAnnouncement } = await import('../src/services/gameEngine.js');
await sleep(2500);
const BASE = `http://localhost:${PORT}`;
const api = async (path, body) => (await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();

const BOTS = ['Ace', 'Bea', 'Cy', 'Di']; // 4: Profiler needs 4+
const ROOMS = [
    { mode: 'TRIVI_YEAH_II', code: 'SMOKE-HOME', traps: true },
    { mode: 'TRIVI_YEAH_II', code: 'SMOKE-PUB', label: 'TRIVI_YEAH_II (pub, break)' },
    { mode: 'TRIVI_YEAH', code: 'SMOKE-HOME' },
    { mode: 'COUNTRY_MONKEY', code: 'SMOKE-HOME' },
    { mode: 'COUNTRY_MONKEY', code: 'SMOKE-PUB', label: 'COUNTRY_MONKEY (pub, tally)' },
    { mode: 'FLAG_ME_DOWN', code: 'SMOKE-HOME' },
    { mode: 'LETTER_RIP', code: 'SMOKE-HOME' },
    { mode: 'MEDIUM_RARE', code: 'SMOKE-HOME' },
    { mode: 'DOUBLE_TAKE', code: 'SMOKE-DT' },
    { mode: 'PIN_DROP', code: 'SMOKE-HOME' },
    { mode: 'EMPOSSDURR', code: 'SMOKE-HOME' },
    { mode: 'ON_THE_SPECTRUM', code: 'SMOKE-HOME' },
    { mode: 'PROFILER', code: 'SMOKE-HOME' },
    { mode: 'COUNTRY_MONKEY', code: 'SMOKE-HOME', endVote: true, label: 'vote to end early' },
    // Teams: three bots vote teams on; Ace starts a team and Bea joins it,
    // Cy starts another, Di never picks (the game should place Di).
    ...(mapsReady ? [{ mode: 'PIN_DROP', code: 'SMOKE-MAPS', localMap: 'CENTRAL_PA', label: 'PIN_DROP (Central PA)' }] : []),
    ...(hanoverReady ? [{ mode: 'PIN_DROP', code: 'SMOKE-HANOVER', localMap: 'HANOVER', label: 'PIN_DROP (Hanover)' }] : []),
    ...(lineupReady ? [{ mode: 'COUNTRY_MONKEY', code: 'SMOKE-LINEUP', lineup: ['COUNTRY_MONKEY', 'TRIVI_YEAH'], label: 'lineup (Country Monkey, break, Trivi-yeah!)' }] : []),
    ...(teamsReady ? [
        { mode: 'PIN_DROP', code: 'SMOKE-TEAMS', teams: true, label: 'PIN_DROP (teams)' },
        { mode: 'TRIVI_YEAH', code: 'SMOKE-TEAMS', teams: true, label: 'TRIVI_YEAH (teams)' },
    ] : []),
].filter(r => !process.env.MODES || process.env.MODES.split(',').includes(r.mode));

// The announcement each room gets, short (3s + 8s words + 4s silence, at SPEED).
const ANNOUNCEMENT = { title: 'Smoke Test Charter', text: 'Words the room reads together.', backgroundUrl: '/announcement/us-flag.svg', narrationUrl: null, narrationSeconds: 0, showSeconds: 8, silenceSeconds: 4 };
const ANNOUNCEMENT_WAIT_MS = 30 * 1000; // wall clock: it should find a moment between questions well before this

const TIMEOUT_MS = 8 * 60 * 1000; // wall clock, per room
const STUCK_MS = 60 * 1000;       // no change of screen for this long = stuck

for (const r of ROOMS) {
    r.label = r.label || r.mode;
    const res = await api('/api/create-room', { code: r.code });
    if (!res.roomCode) { say(`✗ ${r.label}: couldn't open a room (${res.error})`); r.failed = 'no room'; continue; }
    r.roomCode = res.roomCode;
    for (const [k, n] of BOTS.entries()) await api('/api/message', { From: n, Body: `${r.roomCode} ${n} av:${['bicycle', 'book', 'boot', 'boy'][k]} ${r.mode}`, roomCode: r.roomCode });
    if (r.teams) {
        const send = (n, Body) => api('/api/message', { From: n, Body, roomCode: r.roomCode });
        for (const n of ['Ace', 'Bea', 'Cy']) await send(n, 'TEAMS YES');
        await send('Ace', 'TEAM NEW');
        const aceTeam = activeRooms[r.roomCode].players.Ace.teamId;
        await send('Bea', `TEAM JOIN ${aceTeam}`);
        await send('Cy', 'TEAM NEW');
        r.teamsBefore = { on: !!activeRooms[r.roomCode].teamsOn, di: activeRooms[r.roomCode].players.Di.teamId || null };
    }
    for (const n of BOTS) await api('/api/message', { From: n, Body: 'START', roomCode: r.roomCode });
    r.started = Date.now(); r.lastSig = ''; r.lastChange = Date.now(); r.seen = new Set(); r.traps = r.traps ? [] : null;
    // Each room at a different point in its game (the short games early;
    // Double Take is short while only a photo or two are Ready).
    r.annAfter = ({ ON_THE_SPECTRUM: 0, EMPOSSDURR: 2500, DOUBLE_TAKE: 2000, PIN_DROP: 3000, TRIVI_YEAH: 3500 })[r.mode] ?? 4000 + ROOMS.indexOf(r) * 1500;
}

// ---------- optional screenshots ----------
let browser = null;
if (SHOTS) {
    const { mkdirSync } = await import('node:fs');
    mkdirSync(SHOTS, { recursive: true });
    // Playwright isn't a dependency of the game; use the machine's copy.
    const { createRequire } = await import('node:module');
    const { chromium } = createRequire(import.meta.url)('playwright');
    browser = await chromium.launch();
    for (const r of ROOMS.filter(x => x.roomCode)) {
        const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
        // The TV asks for wss:// when served over https; plain ws:// here.
        await page.addInitScript(() => { const W = window.WebSocket; window.WebSocket = function (u, p) { return new W(u.replace('wss://', 'ws://'), p); }; window.WebSocket.prototype = W.prototype; Object.assign(window.WebSocket, { OPEN: 1, CLOSED: 3 }); });
        // OLD_TV=1: the TV acts like an older TV browser (Randy, Nov 28 2026: a
        // smart TV's own browser), with no container units, aspect-ratio or :has().
        if (process.env.OLD_TV) await page.addInitScript(() => {
            const real = CSS.supports.bind(CSS);
            CSS.supports = (...a) => /cq|aspect-ratio|:has/.test(a.join(' ')) ? false : real(...a);
            document.addEventListener('DOMContentLoaded', () => {
                for (const sheet of document.styleSheets) {
                    try { for (let i = sheet.cssRules.length - 1; i >= 0; i--) if ((sheet.cssRules[i].selectorText || '').includes(':has(')) sheet.deleteRule(i); } catch (e) {}
                }
                const st = document.createElement('style');
                st.textContent = '.pd-map-wrap { container-type: normal !important; }';
                document.head.appendChild(st);
            });
        });
        await page.goto(BASE + '/tv'); await page.fill('#input-room-code', r.roomCode); await page.click('#btn-submit-spectate');
        r.tv = page; r.shot = 0;
    }
}
const shoot = async (r, why) => {
    if (!r.tv) return;
    const name = `${SHOTS}/${r.label.replace(/[^A-Za-z0-9]+/g, '_')}-${String(r.shot++).padStart(3, '0')}-${why}.png`;
    await r.tv.screenshot({ path: name }).catch(() => {});
};

// ---------- the bots ----------
const TRAP_TYPES = ['PANTS_ON_FIRE', 'HOT_SEAT', 'WEDGIE'];
const wrongLetter = right => (right === 'A' ? 'B' : 'A');
const act = (room, code, name, text) => { try { return handleIncomingMessage(name, text, code); } catch (e) { problems.push(`bot ${name} "${text}": ${e.stack}`); } };

function sigOf(room) {
    const mr = room.mediumRare;
    const ty2 = room.triviYeahII, lr = room.letterRip, pf = room.profiler, ed = room.empossdurr, ots = room.onTheSpectrum, fmd = room.flagMeDown, fw = room.finalWager, dt = room.doubleTake, pd = room.pinDrop;
    return [mr && mr.index, mr && mr.phase, pd && pd.index, pd && pd.phase, dt && dt.index, dt && dt.phase, dt && dt.spots && dt.spots.filter(s => s.by).length, room.gameState, room.currentQuestionIndex, ty2 && ty2.phase, ty2 && ty2.activeCellIndex, ty2 && ty2.round,
        lr && lr.index, lr && lr.round, lr && lr.phase, pf && pf.round, pf && pf.phase, ed && ed.currentRound, ed && ed.phase, ed && ed.secretWord,
        ots && ots.phase, ots && ots.namedPlayerName, fmd && fmd.phase, fmd && fmd.stage, fmd && fmd.index, fw && fw.phase].join('|');
}

function drive(r) {
    const code = r.roomCode, room = activeRooms[code];
    if (!room) return;
    const live = Object.keys(room.players).filter(n => !room.players[n].left);
    const now = Date.now();
    const sig = sigOf(room);
    const fresh = sig !== r.lastSig;
    if (fresh) { r.lastSig = sig; r.lastChange = now; r.phaseAt = now; r.acted = false; r.seen.add(room.gameState); }
    const waited = now - r.phaseAt > 400; // let each screen draw before acting

    if (r.endVote && room.gameState === 'GAME_ROUND' && room.currentQuestionIndex >= 2 && !r.voted) {
        r.voted = true; live.forEach(n => act(room, code, n, 'ENDVOTE'));
        r.endedByVote = room.gameState === 'LOBBY';
        return;
    }
    if (room.gameState === 'VENUE_BREAK' && waited && !r.acted) { r.acted = true; r.sawBreak = true; live.forEach(n => act(room, code, n, 'BACK')); }

    // Topic / region / deck pick
    if (room.gameState === 'CATEGORY_VOTE' && waited && !r.acted) {
        r.acted = true;
        if (room.winningGameMode === 'TRIVI_YEAH') live.forEach((n, i) => act(room, code, n, i % 2 ? 'SURPRISE' : 'SCIENCE_NATURE'));
        if (room.winningGameMode === 'PIN_DROP') { live.forEach(n => act(room, code, n, r.localMap || 'WORLD')); r.sawMapVote = true; }
    }

    // Question-bank modes: Trivi-yeah!, Country Monkey
    if (room.gameState === 'GAME_ROUND' && room.currentQuestionData && waited && !r.acted) {
        r.acted = true;
        const right = room.currentQuestionData.correctLetter;
        live.forEach((n, i) => act(room, code, n, i < 2 ? right : wrongLetter(right)));
    }

    // Thinking Pants
    const ty2 = room.triviYeahII;
    // A trap's reveal is brief at test speed: note it the moment it shows.
    if (fresh && ty2 && ty2.phase === 'TRAP_REVEAL' && r.traps) {
        if (ty2.activeCellIndex === r.selfPickIndex && ty2.round === r.selfPickRound) r.selfPickSprung = true;
        r.sprung = r.sprung || []; r.sprung.push(ty2.trap && ty2.trap.type);
    }
    if (room.gameState === 'TRIVI_YEAH_II_ROUND' && ty2 && waited && !r.acted) {
        r.acted = true;
        if (ty2.phase === 'PICK_TILE' && live.includes(ty2.currentPicker)) {
            // Trapped tiles first, so every trap that was set gets sprung.
            let i = ty2.grid.findIndex(c => !c.cleared && c.trap);
            const trap = i >= 0 && ty2.grid[i].trap;
            if (trap && trap.setter === ty2.currentPicker) {
                if (r.selfPickIndex === undefined) {
                    // The first trap: its own setter picks it, and it must
                    // fizzle (no trap screen for that tile).
                    r.selfPickIndex = i; r.selfPickRound = ty2.round; // a new round is a new board
                } else {
                    // The rest go to someone else, so they spring. (Test
                    // only: Ace is right so often the pick keeps coming back.)
                    ty2.currentPicker = live.find(n => n !== trap.setter);
                }
            }
            if (i < 0) i = ty2.grid.findIndex(c => !c.cleared);
            if (i >= 0) act(room, code, ty2.currentPicker, `PICK ${i}`);
        }
        if (ty2.phase === 'DOUBLER_WAGER') act(room, code, ty2.currentPicker, `WAGER ${Math.max(0, Math.floor((room.players[ty2.currentPicker].score || 0) / 2))}`);
        if (ty2.phase === 'DOUBLER_SIDE_BET') live.forEach((n, i) => n !== ty2.currentPicker && act(room, code, n, i % 2 ? 'PASS' : (i % 3 ? 'AGAINST' : 'FOR')));
        if (ty2.phase === 'TRAP_SET') {
            if (r.traps) {
                const type = TRAP_TYPES[r.traps.length % 3];
                const i = ty2.grid.findIndex(c => !c.cleared && !c.isDoubler && !c.trap);
                act(room, code, ty2.trapSetter, i >= 0 ? `TRAP ${i} ${type}` : 'TRAP_SKIP');
                if (i >= 0) r.traps.push(type);
            } else act(room, code, ty2.trapSetter, 'TRAP_SKIP');
        }
        if (ty2.phase === 'ANSWERING' && ty2.activeQuestionData) {
            const right = ty2.activeQuestionData.correctLetter;
            // Ace is always right: lone column sweeps, so traps get set.
            live.forEach(n => !(n in (ty2.answers || {})) && act(room, code, n, (n === 'Ace' || !r.traps) && n !== 'Di' ? right : wrongLetter(right)));
        }
    }

    // Final Wager (Thinking Pants, Country Monkey, Flag Me Down)
    const fw = room.finalWager;
    if (room.gameState === 'TRIVI_YEAH_II_FINAL_WAGER' && fw && waited && !r.acted) {
        r.acted = true;
        if (fw.phase === 'WAGER') live.forEach((n, i) => !(n in fw.wagers) && act(room, code, n, `FWAGER ${i === 0 ? room.players[n].score : Math.floor(room.players[n].score / 3)}`));
        if (fw.phase === 'ANSWER') {
            (fw.hints || []).forEach(h => act(room, code, 'Bea', `FHINT ${h.kind}`));
            live.forEach((n, i) => act(room, code, n, `FANSWER ${i < 2 ? fw.correctAnswer : 'not it'}`));
        }
    }

    // Flag Me Down
    const fmd = room.flagMeDown;
    if (room.gameState === 'FLAG_ME_DOWN_ROUND' && fmd && fmd.phase === 'CLUES' && fresh) {
        // One bot locks in at each clue stage, so every stage is scored.
        const n = live[fmd.stage % live.length];
        if (n && !(n in fmd.lockIns)) act(room, code, n, `FLAGLOCK ${'ABCD'[(fmd.stage + fmd.roundIndex) % 4]}`);
    }

    // Medium Rare: Ace finds a right answer alone, Bea and Cy share one
    // (or Cy falls for a trap on odd rounds), and Di picks only on even
    // rounds, so both endings run (everyone in, and the clock).
    const mrs = room.mediumRare;
    if (room.gameState === 'MEDIUM_RARE_ROUND' && mrs && mrs.phase === 'PICK' && waited && !r.acted) {
        r.acted = true;
        const rights = mrs.choices.map((c, i) => c.right ? i : -1).filter(i => i >= 0);
        const wrongs = mrs.choices.map((c, i) => c.right ? -1 : i).filter(i => i >= 0);
        if (live.includes('Ace')) act(room, code, 'Ace', `MRPICK ${rights[0]}`);
        if (live.includes('Bea')) act(room, code, 'Bea', `MRPICK ${rights[1]}`);
        if (live.includes('Cy')) act(room, code, 'Cy', `MRPICK ${mrs.index % 2 ? wrongs[0] : rights[1]}`);
        if (live.includes('Di') && mrs.index % 2 === 0) act(room, code, 'Di', `MRPICK ${wrongs[0]}`);
    }

    // Letter Rip and the Spotlight
    const lr = room.letterRip;
    if (room.gameState === 'LETTER_RIP_ROUND' && lr && waited && !r.acted) {
        r.acted = true;
        if (lr.phase === 'PICK') {
            const order = 'ETAOINSRHLDCUMFPGWYBVKXJQZ';
            live.forEach((n, i) => {
                const tried = lr.banks[n] || {};
                const options = [...order].filter(l => !lr.revealed.has(l) && !(l in tried));
                if (options.length) act(room, code, n, 'LRPICK ' + options[(i * 3) % Math.min(options.length, 8)]);
            });
            if (lr.round === 2) act(room, code, 'Di', 'LRSOLVE surely not this');
            if (lr.round === 3) act(room, code, 'Ace', 'LRSOLVE ' + lr.phrase.toLowerCase());
        }
        const sp = lr.spot;
        if (sp && lr.phase === 'SPOT_WAGER') live.forEach(n => { if (!(n in sp.wagers)) act(room, code, n, 'LRWAGER ' + Math.floor(Math.max(sp.startScores[n] || 0, sp.floor) / 2)); });
        if (sp && lr.phase === 'SPOT_TAP') {
            const hidden = [...lr.phrase].map((c, i) => i).filter(i => /[A-Z]/.test(lr.phrase[i]) && !sp.flipped.has(i));
            live.forEach((n, k) => { if (!(n in sp.answers) && hidden.length) act(room, code, n, 'LRSPOT ' + hidden[(k * 5) % hidden.length]); });
            if (lr.round === 1) act(room, code, 'Ace', 'LRSOLVE ' + lr.phrase.toLowerCase());
            if (lr.round === 2) act(room, code, 'Bea', 'LRDRAFT ' + lr.phrase.toLowerCase().slice(0, 6));
        }
        if (sp && lr.phase === 'SPOT_LAST') act(room, code, 'Cy', 'LRSOLVE wrong answer here');
    }

    // Double Take: each step, one bot misses, one taps a spot that's already
    // found (late, not wrong), and one finds the next spot. Ace finds the
    // first three (the muscle badge); the last photo's last spot is left for
    // the clock, so both endings run.
    const dt = room.doubleTake;
    if (room.gameState === 'DOUBLE_TAKE_ROUND' && dt && dt.phase === 'HUNT' && waited && !r.acted) {
        r.acted = true;
        const tapAt = (n, s) => act(room, code, n, `DTTAP ${s.x + Math.floor(s.w / 2)} ${s.y + Math.floor(s.h / 2)}`);
        const found = dt.spots.filter(s => s.by), left = dt.spots.filter(s => !s.by);
        const lastPhoto = dt.index === dt.total - 1;
        if (live[3]) act(room, code, live[3], 'DTTAP 3 3');
        if (found.length && live[2]) tapAt(live[2], found[0]);
        if (left.length > (lastPhoto ? 1 : 0)) tapAt(found.length < 3 ? live[0] : live[1 + (found.length % 2)], left[0]);
    }

    // Pin Drop: Ace pins near the real spot, the others somewhere; in the
    // second stage Bea moves next to Ace's (following the crowd, no bonus)
    // and everyone else stays. Di skips the first stage of round 1, so the
    // "sit this one out" path runs too.
    const pd = room.pinDrop;
    if (room.gameState === 'PIN_DROP_ROUND' && pd && pd.truth && waited && !r.acted) {
        r.acted = true;
        if (pd.phase === 'PLACE') live.forEach((n, i) => {
            if (n === 'Di' && pd.index === 0) return;
            const W = pd.map ? pd.map.w : 2400, H = pd.map ? pd.map.h : 1253;
            const x = i === 0 ? pd.truth.x + 15 : (pd.truth.x + 300 * i) % W, y = i === 0 ? pd.truth.y : (pd.truth.y + 120 * i) % H;
            act(room, code, n, `PDPIN ${x} ${y}`);
        });
        if (pd.phase === 'MOVE' && live.includes('Bea')) act(room, code, 'Bea', `PDPIN ${pd.truth.x + 25} ${pd.truth.y + 10}`);
        if (pd.phase === 'MOVE' && pd.index === 0 && live.includes('Di')) act(room, code, 'Di', `PDPIN ${pd.truth.x} ${pd.truth.y}`); // refused: no first pin
        // Round 1: Cy buys the line clue.
        if (pd.phase === 'MOVE' && pd.index === 0 && live.includes('Cy')) act(room, code, 'Cy', 'PDLINE');
        // Round 2: everyone locks in (Bea after moving), so both stages end early.
        if (pd.index === 1 && (pd.phase === 'PLACE' || pd.phase === 'MOVE')) live.forEach(n => act(room, code, n, 'PDLOCK'));
        if (pd.index === 1 && pd.phase === 'PLACE') r.pdLockedAt = now;
        if (pd.index === 1 && pd.phase === 'MOVE' && r.pdLockedAt) r.pdEarly = true;
    }

    // Profiler
    const pf = room.profiler;
    if (room.gameState === 'PROFILER_ROUND' && pf && waited && !r.acted) {
        r.acted = true;
        if (pf.phase === 'ANSWER' && pf.question) live.forEach(n => { if (pf.roster.includes(n) && !(n in pf.answers)) { const o = pf.question.options; act(room, code, n, `PROFILER_ANSWER:${o[(n.charCodeAt(0) * 7 + pf.round) % o.length].key}`); } });
        if (pf.phase === 'GUESS' && pf.post) live.forEach(n => { if (!(n in pf.guesses) && !pf.post.choosers.includes(n)) act(room, code, n, `PROFILER_PICK:${JSON.stringify(pf.roster.filter(x => x !== n).slice(0, pf.post.choosers.length))}`); });
        if (pf.phase === 'REVEAL' || pf.phase === 'AWARDS') live.forEach(n => act(room, code, n, 'PROFILER_CONTINUE'));
    }

    // EmpossDurr: round 1 ready + accuse, round 2 the impostor declares, round 3 skip
    const ed = room.empossdurr;
    if (room.gameState === 'EMPOSSDURR_ROUND' && ed && now - r.phaseAt > 800 && !r.acted) {
        r.acted = true;
        const turn = ed.currentRound % 3;
        if (ed.phase === 'DISCUSSION') {
            if (turn === 1) live.forEach(n => act(room, code, n, 'READY_TOGGLE'));
            else if (turn === 2 && ed.impostorName) act(room, code, ed.impostorName, 'DECLARE');
            // Skip once only: a skipped round replays with a new word, and
            // skipping it every time would never end.
            else if (!r.skipped) { r.skipped = true; live.forEach(n => act(room, code, n, 'SKIP_TOGGLE')); }
            else live.forEach(n => act(room, code, n, 'READY_TOGGLE'));
        }
        if (ed.phase === 'ACCUSE_VOTE') live.forEach(n => { if (!ed.accuseVotes[n]) act(room, code, n, `ACCUSE_TARGET:${live.find(x => x !== n)}`); });
        if (ed.phase === 'DECLARE_VERDICT') live.forEach(n => { if (n !== ed.impostorName && !ed.declareVotes[n]) act(room, code, n, 'DECLARE_YES'); });
    }

    // On the Spectrum
    const ots = room.onTheSpectrum;
    if (room.gameState === 'ON_THE_SPECTRUM_ROUND' && ots && waited && !r.acted) {
        r.acted = true;
        if (ots.phase === 'SET_TARGET') act(room, code, ots.namedPlayerName, 'SET_TARGET:63');
        if (ots.phase === 'GUESSING') live.forEach((n, i) => n !== ots.namedPlayerName && act(room, code, n, `GUESS:${(i * 23 + 10) % 100}`));
        if (ots.phase === 'REVEAL') live.forEach(n => act(room, code, n, 'CONTINUE'));
    }
}

// ---------- run ----------
say(`Smoke test: ${ROOMS.length} rooms at ${SPEED}x, bots ${BOTS.join(', ')}`);
const t0 = Date.now();
for (;;) {
    let running = 0;
    for (const r of ROOMS) {
        if (!r.roomCode || r.done) continue;
        const room = activeRooms[r.roomCode];
        if (!room) { r.done = true; r.failed = 'room closed'; continue; }
        // The venue's announcement: queued partway in; while it's on the
        // bots sit still and nothing in the room may change.
        // Only once the game is under way: a game still loading its content
        // (a database read, not a timer) finishes under an announcement and
        // its first round appears behind it, which is fine for players
        // (the clock waits, taps are held) but isn't "nothing moved".
        if (!r.endVote && !r.annQueued && Date.now() - r.started > r.annAfter && !['LOBBY', 'GAME_OVER'].includes(room.gameState)) {
            r.annQueued = Date.now();
            if (!queueAnnouncement(r.roomCode, ANNOUNCEMENT)) r.annQueued = null;
        }
        if (room.announcement) {
            const step = room.announcement.step;
            if (!r.annSig) { r.annSig = sigOf(room); r.annSeen = Date.now(); r.annGameState = room.gameState; }
            else if (sigOf(room) !== r.annSig) r.annMoved = sigOf(room);
            if (r.annStep !== step) { r.annStep = step; if (SHOTS) await shoot(r, `announcement-${step.toLowerCase()}`); }
            r.lastChange = Date.now();
            running++;
            continue;
        }
        if (r.annSeen && !r.annDone) r.annDone = Math.round((Date.now() - r.annSeen) / 100) / 10;
        if (r.annQueued && !r.annSeen && Date.now() - r.annQueued > ANNOUNCEMENT_WAIT_MS && !r.annLate) r.annLate = room.gameState;
        // Waiting for a moment between questions: the bots hold off (they'd
        // otherwise rush past every reveal faster than people do), so the
        // question on screen runs out its clock first.
        if (room.announcementPending) { r.lastChange = Date.now(); running++; continue; }
        const before = r.lastSig;
        drive(r);
        if (r.lastSig !== before && SHOTS) await shoot(r, ((room.triviYeahII && room.gameState === 'TRIVI_YEAH_II_ROUND' && room.triviYeahII.phase) || room.gameState).toLowerCase());
        if (r.endVote && r.voted) { r.done = true; if (room.gameState !== 'LOBBY') r.failed = `vote to end left it in ${room.gameState}`; continue; }
        // A lineup room plays its list through: at the first Game Over every
        // bot taps Next game (moves on early), at the second nobody does (the
        // clock moves it on); it's done once it's back to voting.
        if (r.lineup) {
            r.played = r.played || [];
            if (room.gameState === 'GAME_OVER' && r.lastOver !== room.gameEpoch) {
                r.lastOver = room.gameEpoch;
                r.played.push(room.winningGameMode);
                if (SHOTS) { await sleep(2500); await shoot(r, 'lineup-game-over'); }
                if (r.played.length === 1) Object.keys(room.players).forEach(n => act(room, r.roomCode, n, 'START'));
            }
            // The finale: three bots keep playing, Di doesn't (and should be moved out).
            if (room.gameState === 'LINEUP_FINALE' && !r.sawFinale) {
                r.sawFinale = true;
                if (SHOTS) { await sleep(1500); await shoot(r, 'lineup-finale'); }
                ['Ace', 'Bea', 'Cy'].forEach(n => act(room, r.roomCode, n, 'KEEP'));
            }
            if (room.gameState === 'LOBBY' && r.played.length) {
                const info = room.itinerary && room.itineraryIndex >= room.itinerary.length;
                if (info) {
                    r.done = true; r.took = Math.round((Date.now() - r.started) / 1000);
                    if (r.played.join() !== r.lineup.join()) r.failed = `played ${r.played.join(', ')}, not ${r.lineup.join(', ')}`;
                    else if (!r.sawBreak) r.failed = 'no break after the first game';
                    else if (!r.sawUpNext) r.failed = 'the lobby never showed what was next';
                    else if (!r.sawFinale) r.failed = 'no finale after the lineup';
                    else if (!room.afterHours || room.nightGames) r.failed = 'after hours did not start with a fresh tally';
                    else if (!room.players.Di.left || room.players.Ace.left) r.failed = 'the roll call kept the wrong players';
                    else r.extra = 'finale, roll call (Di moved out), after hours';
                    if (SHOTS) { await sleep(1500); await shoot(r, 'after-hours-lobby'); }
                    continue;
                }
                if (!r.sawUpNext && room.itineraryIndex === 1) { r.sawUpNext = true; if (SHOTS) await shoot(r, 'lineup-up-next'); }
            }
            if (Date.now() - r.lastChange > STUCK_MS) { r.done = true; r.failed = `stuck on ${r.lastSig}`; continue; }
            if (Date.now() - r.started > TIMEOUT_MS) { r.done = true; r.failed = 'lineup never finished'; continue; }
            running++;
            continue;
        }
        if (room.gameState === 'GAME_OVER') {
            if (SHOTS) { await sleep(2500); await shoot(r, 'podium'); } // the podium draws a beat after Game Over
            r.done = true; r.took = Math.round((Date.now() - r.started) / 1000);
            if (r.code === 'SMOKE-PUB') r.tally = room.nightTally ? Object.keys(room.nightTally).length : 0;
            continue;
        }
        if (Date.now() - r.lastChange > STUCK_MS) { r.done = true; r.failed = `stuck on ${r.lastSig}`; continue; }
        if (Date.now() - r.started > TIMEOUT_MS) { r.done = true; r.failed = `no Game Over after ${TIMEOUT_MS / 60000} min (on ${r.lastSig})`; continue; }
        running++;
    }
    if (!running) break;
    await sleep(100);
}

if (browser) await browser.close();

say('');
let failed = 0;
for (const r of ROOMS) {
    const extras = [];
    if (r.traps) extras.push(`traps set ${r.traps.join(', ') || 'none'}; sprung ${(r.sprung || []).join(', ') || 'none'}`);
    if (r.sawBreak) extras.push('venue break');
    if (r.tally !== undefined) extras.push(`tally for ${r.tally} players`);
    if (r.annDone) extras.push(`announcement during ${r.annGameState}, ${r.annDone}s`);
    if (r.extra) extras.push(r.extra);
    if (r.localMap && !r.failed) {
        const pd = activeRooms[r.roomCode].pinDrop;
        if (!r.sawMapVote) r.failed = 'no map vote';
        else if (!pd || pd.map.key !== r.localMap) r.failed = `played ${pd ? pd.map.key : 'nothing'}, not ${r.localMap}`;
        else extras.push(`map ${pd.map.name}: ${pd.rounds.map(p => p.label).join(', ')}`);
    }
    if (r.teams && !r.failed) {
        const room = activeRooms[r.roomCode];
        const teamIds = BOTS.map(n => room.players[n].teamId);
        const scores = room.teamGame ? room.teamGame.scores : {};
        const tally = room.teamTally || {};
        if (!r.teamsBefore.on) r.failed = 'teams never turned on';
        else if (r.teamsBefore.di) r.failed = 'Di had a team before picking one';
        else if (teamIds.some(id => !id)) r.failed = 'someone had no team when the game started';
        else if (teamIds[0] !== teamIds[1] || teamIds[0] === teamIds[2]) r.failed = `teams not as picked (${teamIds.join(', ')})`;
        else if (Object.keys(tally).length < 2) r.failed = `team tally has ${Object.keys(tally).length} team(s)`;
        else extras.push(`teams: Di placed on ${room.teams[teamIds[3]].name}; scores ${Object.values(room.teams).map(t => `${t.name} ${scores[t.id] || 0}`).join(', ')}`);
    }
    if (!r.failed && r.annMoved) r.failed = `the game moved during the announcement (${r.annSig} -> ${r.annMoved})`;
    if (!r.failed && r.annLate) r.failed = `the announcement never found a moment (waited in ${r.annLate})`;
    if (!r.failed && r.annSeen && !r.annDone) r.failed = 'the announcement never ended';
    if (!r.failed && !r.endVote && !r.annSeen) r.failed = 'no announcement played (the game ended first: queue it earlier)';
    if (r.failed) { failed++; say(`✗ ${r.label}: ${r.failed}`); }
    else if (r.endVote) say(`✓ ${r.label}: back in the lobby`);
    else say(`✓ ${r.label}: Game Over in ${r.took}s${extras.length ? ' (' + extras.join('; ') + ')' : ''}`);
}
if (ROOMS.some(r => r.traps)) {
    const tr = ROOMS.find(r => r.traps);
    const missing = TRAP_TYPES.filter(t => !(tr.sprung || []).includes(t));
    if (missing.length) { failed++; say(`✗ traps never sprung: ${missing.join(', ')}`); }
    if (tr.selfPickIndex === undefined) { failed++; say('✗ no trap was picked by its own setter, so that rule went untested'); }
    else if (tr.selfPickSprung) { failed++; say('✗ a setter picked their own trap and it sprang (it should fizzle)'); }
    else say('✓ a setter who picked their own trap: it fizzled');
}
if (ROOMS.some(r => r.code === 'SMOKE-PUB' && r.mode === 'TRIVI_YEAH_II') && !ROOMS.find(r => r.code === 'SMOKE-PUB' && r.mode === 'TRIVI_YEAH_II').sawBreak) {
    say('  (no venue break seen: run access_codes_breaks.sql on the test database to cover it)');
}
if (problems.length) { failed++; say(`\n✗ ${problems.length} error(s) logged by the server:`); problems.slice(0, 10).forEach(p => say('  ' + p.replace(/\n/g, '\n    '))); }
say(failed ? `\nFAILED (${failed})` : `\nAll good in ${Math.round((Date.now() - t0) / 1000)}s.`);
process.exit(failed ? 1 : 0);
