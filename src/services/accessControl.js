import crypto from 'crypto';

// Opaque, server-checked session tokens rather than JWTs -- this app already
// keeps all its live state (activeRooms) in plain memory with no persistence
// promise across restarts, so a Set of valid tokens fits the same pattern
// instead of pulling in a signing library for two small cookies.
// token -> the access code that opened it, so every room a host opens that
// night gets that code's venue profile (pub name, logo, allowed modes).
const hostSessions = new Map();
const adminSessions = new Set();

const HOST_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60; // covers "one night" without asking again
const ADMIN_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // trusted single operator, low friction

// Five failed guesses per IP within 15 minutes, then locked out. Shared by
// both the admin password (the one credential that can mint unlimited free
// access codes) and room-creation access codes (a short code like a bare
// 4-digit number is otherwise brute-forceable in a few thousand guesses with
// nothing standing in the way, once it isn't behind a login form).
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

function createRateLimiter() {
    const attempts = new Map(); // ip -> { count, windowStart }
    return {
        isLimited(ip) {
            const entry = attempts.get(ip);
            if (!entry) return false;
            if (Date.now() - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
                attempts.delete(ip);
                return false;
            }
            return entry.count >= RATE_LIMIT_MAX_ATTEMPTS;
        },
        recordFailure(ip) {
            const entry = attempts.get(ip);
            if (!entry || Date.now() - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
                attempts.set(ip, { count: 1, windowStart: Date.now() });
            } else {
                entry.count += 1;
            }
        },
        clear(ip) {
            attempts.delete(ip);
        }
    };
}

const adminLoginLimiter = createRateLimiter();
const roomCreateLimiter = createRateLimiter();

export function normalizeCode(raw) {
    return (raw || '').toString().trim().toUpperCase();
}

export function createSessionToken() {
    return crypto.randomBytes(24).toString('hex');
}

export function parseCookies(req) {
    const header = req.headers.cookie;
    const out = {};
    if (!header) return out;
    header.split(';').forEach(pair => {
        const idx = pair.indexOf('=');
        if (idx === -1) return;
        const key = pair.slice(0, idx).trim();
        const value = pair.slice(idx + 1).trim();
        if (key) out[key] = decodeURIComponent(value);
    });
    return out;
}

// Secure flag is conditional on the request actually being HTTPS -- with
// `app.set('trust proxy', 1)` in server.js, req.secure reflects the real
// client protocol behind Render's proxy. Omitting it in local/http dev is
// required, not optional: browsers silently drop Secure cookies over plain
// http://localhost, which would otherwise break every local Playwright test.
export function setCookie(res, req, name, value, maxAgeSeconds) {
    const parts = [
        `${name}=${encodeURIComponent(value)}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
        `Max-Age=${maxAgeSeconds}`
    ];
    if (req.secure) parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
}

export function isHostAuthorized(req) {
    const cookies = parseCookies(req);
    return !!(cookies.host_session && hostSessions.has(cookies.host_session));
}

// The access code behind this host's session (null if none).
export function hostSessionCode(req) {
    const cookies = parseCookies(req);
    return (cookies.host_session && hostSessions.get(cookies.host_session)) || null;
}

export function grantHostSession(res, req, code) {
    const token = createSessionToken();
    hostSessions.set(token, normalizeCode(code) || null);
    setCookie(res, req, 'host_session', token, HOST_SESSION_MAX_AGE_SECONDS);
}

export function isAdminAuthorized(req) {
    const cookies = parseCookies(req);
    return !!(cookies.admin_session && adminSessions.has(cookies.admin_session));
}

export function grantAdminSession(res, req) {
    const token = createSessionToken();
    adminSessions.add(token);
    setCookie(res, req, 'admin_session', token, ADMIN_SESSION_MAX_AGE_SECONDS);
}

export function isAdminLoginRateLimited(ip) {
    return adminLoginLimiter.isLimited(ip);
}

export function recordFailedAdminLogin(ip) {
    adminLoginLimiter.recordFailure(ip);
}

export function clearAdminLoginAttempts(ip) {
    adminLoginLimiter.clear(ip);
}

export function isRoomCreateRateLimited(ip) {
    return roomCreateLimiter.isLimited(ip);
}

export function recordFailedRoomCreateAttempt(ip) {
    roomCreateLimiter.recordFailure(ip);
}

export function clearRoomCreateAttempts(ip) {
    roomCreateLimiter.clear(ip);
}

export async function isAccessCodeActive(pool, rawCode) {
    const code = normalizeCode(rawCode);
    if (!code) return false;
    const result = await pool.query('SELECT active FROM access_codes WHERE code = $1', [code]);
    return result.rows.length > 0 && result.rows[0].active === true;
}

// ---------- Venue profiles (access_codes_venue_profiles.sql) ----------
// Everything here still works before that SQL has been run: a missing column
// (Postgres error 42703) just means "no venue profiles yet", so every code
// behaves as HOME with all modes, and /admin says the SQL is needed.
const UNDEFINED_COLUMN = '42703';
// House column (access_codes_house_column.sql): the code's own questions as
// the left column of the Thinking Pants board, in rounds 1 & 3 or all 3.
export const HOUSE_ROUNDS = ['OFF', 'ROUNDS_1_3', 'ALL'];
// Thinking Pants board rules (access_codes_board_rules.sql): PLAIN turns off
// column sweeps and the traps they earn.
export const BOARD_RULES = ['CLASSIC', 'PLAIN'];
// Teams (access_codes_teams.sql; Randy and his son, Nov 2026): ROOM puts a
// Teams yes/no switch in the lobby (majority wins, and it sticks), ALWAYS
// plays every game in teams, OFF never. Before the SQL is run: no teams.
export const TEAMS_MODES = ['ROOM', 'ALWAYS', 'OFF'];
// Pin Drop's local maps a code plays (pin_drop_local.sql; Nov 27 2026). Keys
// are checked against the known maps (src/services/localMaps.js) by the caller.
export const TEAM_SIZE_DEFAULT = 7; // Randy: "lucky"
const TEAM_SIZE_MIN = 2, TEAM_SIZE_LIMIT = 20;
// Venue breaks (access_codes_breaks.sql): minutes per break, 0 = Off.
export const BREAK_MINUTES = [0, 2, 5, 10]; // 10 for pubs, where people wander to the bar (Randy, Oct 2026)
const MAX_BREAK_NOTES = 10;
// TV themes were tried and dropped (Randy, Nov 2026: "They just don't do
// it for me. I tried. Not worth it."). Their columns (access_codes_theme.sql)
// stay in the database, unread.
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// The scheduled announcement (access_codes_announcement.sql; Randy, Nov
// 2026, after a trivia night where the host stopped at 8:00 for the post's
// charter and a moment of silence). One JSON column holds it all.
const ANNOUNCEMENT_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const ANNOUNCEMENT_AUDIO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(mp3|m4a|wav|ogg)$/;
const ANNOUNCEMENT_MAX_TEXT = 1500;
// The US flag is built in (a reading at a Legion post, a VFW, a ballpark);
// any other picture is the venue's, in public/venues/.
const ANNOUNCEMENT_US_FLAG = '/announcement/us-flag.svg';
function validTimeZone(zone) {
    if (!zone) return false;
    try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true; } catch (e) { return false; }
}
const wholeNumber = (value, min, max, fallback) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
// Cleans the announcement /admin sends (never trusted as-is).
export function sanitizeAnnouncement(input) {
    const a = input || {};
    const days = Array.isArray(a.days) ? a.days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    const background = a.background === 'US_FLAG' || a.background === 'NONE'
        ? a.background
        : (VENUE_LOGO_PATTERN.test(String(a.background || '')) ? String(a.background) : 'NONE');
    const narration = ANNOUNCEMENT_AUDIO_PATTERN.test(String(a.narration || '')) ? String(a.narration) : null;
    return {
        on: !!a.on,
        time: ANNOUNCEMENT_TIME_PATTERN.test(String(a.time || '')) ? String(a.time) : '20:00',
        days: [...new Set(days)].sort(),
        date: DATE_PATTERN.test(String(a.date || '')) ? String(a.date) : null,
        timeZone: validTimeZone(a.timeZone) ? String(a.timeZone) : 'America/New_York',
        title: String(a.title || '').trim().slice(0, 80),
        text: String(a.text || '').replace(/\r/g, '').trim().slice(0, ANNOUNCEMENT_MAX_TEXT),
        background,
        narration,
        // Measured by /admin from the file itself when it's saved.
        narrationSeconds: narration ? wholeNumber(a.narrationSeconds, 0, 900, 0) : 0,
        // How long the words stay up with no narration (someone reads aloud).
        showSeconds: wholeNumber(a.showSeconds, 5, 600, 60),
        silenceSeconds: wholeNumber(a.silenceSeconds, 0, 300, 0)
    };
}

// What a room carries: the settings plus the addresses the screens load.
// Null when it's off or has nothing to show.
export function announcementForRoom(raw) {
    const a = sanitizeAnnouncement(raw);
    if (!a.on || (!a.title && !a.text && !a.narration && !a.silenceSeconds)) return null;
    return {
        ...a,
        backgroundUrl: a.background === 'US_FLAG' ? ANNOUNCEMENT_US_FLAG : a.background === 'NONE' ? null : `/venues/${a.background}`,
        narrationUrl: a.narration ? `/venues/${a.narration}` : null
    };
}
// House sets are named HOUSE_<something> so a code can never point its
// house column at an ordinary category.
const HOUSE_CATEGORY_PATTERN = /^HOUSE_[A-Z0-9_]{1,40}$/;
const VENUE_LOGO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(svg|png|webp|jpg|jpeg)$/;

// Cleans what /admin sends (never trusted as-is): short
// text, a plain file name in public/venues/, and only real mode keys.
export function sanitizeVenue(input, knownModes) {
    const v = input || {};
    const text = (value, max) => ((value || '').toString().trim().slice(0, max)) || null;
    const logo = text(v.logo, 80);
    const modes = Array.isArray(v.allowedModes) ? v.allowedModes.filter(m => knownModes.includes(m)) : [];
    const houseCategory = (text(v.houseCategory, 46) || '').toUpperCase();
    const houseValid = HOUSE_CATEGORY_PATTERN.test(houseCategory);
    return {
        name: text(v.name, 40),
        tagline: text(v.tagline, 80),
        logo: logo && VENUE_LOGO_PATTERN.test(logo) ? logo : null,
        allowedModes: [...new Set(modes)],
        houseCategory: houseValid ? houseCategory : null,
        houseLabel: text(v.houseLabel, 40),
        // No (valid) house set means nothing to show, whatever was picked.
        houseRounds: houseValid && HOUSE_ROUNDS.includes(v.houseRounds) ? v.houseRounds : 'OFF',
        boardRules: BOARD_RULES.includes(v.boardRules) ? v.boardRules : 'CLASSIC',
        breakMinutes: BREAK_MINUTES.includes(Number(v.breakMinutes)) ? Number(v.breakMinutes) : 0,
        // One note per line in /admin; short, and only a handful.
        breakNotes: (Array.isArray(v.breakNotes) ? v.breakNotes : String(v.breakNotes || '').split('\n'))
            .map(line => String(line).trim().slice(0, 120)).filter(Boolean).slice(0, MAX_BREAK_NOTES),
        announcement: sanitizeAnnouncement(v.announcement),
        teamsMode: TEAMS_MODES.includes(v.teamsMode) ? v.teamsMode : 'ROOM',
        itinerary: sanitizeItinerary(v.itinerary, knownModes),
        pinDropMaps: Array.isArray(v.pinDropMaps) ? [...new Set(v.pinDropMaps.filter(k => (v.knownPinDropMaps || []).includes(k)))] : [],
        teamSizeMax: Math.min(TEAM_SIZE_LIMIT, Math.max(TEAM_SIZE_MIN, Math.round(Number(v.teamSizeMax)) || TEAM_SIZE_DEFAULT))
    };
}

// A night's lineup (Randy, Nov 29 2026: a crowd of newcomers stalls in
// front of a dozen tiles, so a venue can line up the first stretch of the
// night): games in order, each with an optional break after it. Once the
// list is played the room goes back to voting. Kept short; a game may come
// up twice.
const MAX_ITINERARY_ITEMS = 12;
export function sanitizeItinerary(input, knownModes) {
    if (!Array.isArray(input)) return [];
    return input
        .filter(item => item && knownModes.includes(item.mode))
        .slice(0, MAX_ITINERARY_ITEMS)
        .map(item => ({ mode: item.mode, breakAfter: !!item.breakAfter }));
}

export async function itineraryInstalled(pool) {
    try {
        await pool.query('SELECT itinerary FROM access_codes LIMIT 1');
        return true;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return false;
        throw e;
    }
}

// A code's lineup ([] with no code, or before access_codes_itinerary.sql).
export async function readItinerary(pool, rawCode, knownModes) {
    const code = normalizeCode(rawCode);
    if (!code) return [];
    try {
        const result = await pool.query('SELECT itinerary FROM access_codes WHERE code = $1 AND active = true', [code]);
        return sanitizeItinerary(result.rows[0] && result.rows[0].itinerary, knownModes);
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return [];
        throw e;
    }
}

export async function teamsInstalled(pool) {
    try {
        await pool.query('SELECT teams_mode FROM access_codes LIMIT 1');
        return true;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return false;
        throw e;
    }
}

export async function pinDropMapsInstalled(pool) {
    try {
        await pool.query('SELECT pin_drop_maps FROM access_codes LIMIT 1');
        return true;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return false;
        throw e;
    }
}

// The local Pin Drop maps a code plays ([] with no code, or before
// pin_drop_local.sql is run).
export async function readPinDropMaps(pool, rawCode) {
    const code = normalizeCode(rawCode);
    if (!code) return [];
    try {
        const result = await pool.query('SELECT pin_drop_maps FROM access_codes WHERE code = $1', [code]);
        return (result.rows[0] && result.rows[0].pin_drop_maps) || [];
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return [];
        throw e;
    }
}

// A room's team settings from the code that opened it: { mode, sizeMax }.
// No code, no such code, or before access_codes_teams.sql: teams Off.
export async function readTeamSettings(pool, rawCode) {
    const off = { mode: 'OFF', sizeMax: TEAM_SIZE_DEFAULT };
    const code = normalizeCode(rawCode);
    if (!code) return off;
    try {
        const result = await pool.query('SELECT teams_mode, team_size_max FROM access_codes WHERE code = $1', [code]);
        const row = result.rows[0];
        if (!row) return off;
        return {
            mode: TEAMS_MODES.includes(row.teams_mode) ? row.teams_mode : 'OFF',
            sizeMax: Number(row.team_size_max) >= TEAM_SIZE_MIN ? Number(row.team_size_max) : TEAM_SIZE_DEFAULT
        };
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return off;
        throw e;
    }
}

export async function breaksInstalled(pool) {
    try {
        await pool.query('SELECT break_minutes FROM access_codes LIMIT 1');
        return true;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return false;
        throw e;
    }
}

// A code's break settings, or none before access_codes_breaks.sql is run.
async function readBreakSettings(pool, code) {
    try {
        const result = await pool.query('SELECT break_minutes, break_notes FROM access_codes WHERE code = $1', [code]);
        const row = result.rows[0];
        return row ? { minutes: row.break_minutes || 0, notes: row.break_notes || [] } : null;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return null;
        throw e;
    }
}

export async function announcementInstalled(pool) {
    try {
        await pool.query('SELECT announcement FROM access_codes LIMIT 1');
        return true;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return false;
        throw e;
    }
}

// A code's announcement, ready for a room, or null when it's off or before
// access_codes_announcement.sql is run.
export async function readAnnouncementSettings(pool, rawCode) {
    try {
        const result = await pool.query('SELECT announcement FROM access_codes WHERE code = $1', [normalizeCode(rawCode)]);
        const row = result.rows[0];
        return row && row.announcement ? announcementForRoom(row.announcement) : null;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return null;
        throw e;
    }
}

export async function boardRulesInstalled(pool) {
    try {
        await pool.query('SELECT board_rules FROM access_codes LIMIT 1');
        return true;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return false;
        throw e;
    }
}

// Every house set in the database with its questions per tier, so /admin can
// suggest real names and flag a typo (a misspelled set silently means a
// normal board -- Randy hit exactly that with HOUSE_PICKELS_PINS).
export async function listHouseSets(pool) {
    const result = await pool.query(
        `SELECT category, points, COUNT(*)::int AS n FROM questions
         WHERE game_mode = 'TRIVI_YEAH_II' AND category LIKE 'HOUSE\\_%'
         GROUP BY category, points ORDER BY category, points`
    );
    const sets = {};
    result.rows.forEach(r => {
        sets[r.category] = sets[r.category] || { key: r.category, total: 0, tiers: {} };
        sets[r.category].tiers[r.points] = r.n;
        sets[r.category].total += r.n;
    });
    return Object.values(sets).map(set => ({ ...set, complete: [100, 200, 300, 400].every(t => set.tiers[t] > 0) }));
}

export async function houseColumnInstalled(pool) {
    try {
        await pool.query('SELECT house_rounds FROM access_codes LIMIT 1');
        return true;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return false;
        throw e;
    }
}

export async function venueProfilesInstalled(pool) {
    try {
        await pool.query('SELECT venue_name FROM access_codes LIMIT 1');
        return true;
    } catch (e) {
        if (e.code === UNDEFINED_COLUMN) return false;
        throw e;
    }
}

// The venue settings a room opened with this code should carry, or null for
// a plain home code (the living-room version, every mode).
export async function getAccessCodeVenue(pool, rawCode) {
    const code = normalizeCode(rawCode);
    if (!code) return null;
    const base = 'venue_name, venue_tagline, venue_logo, allowed_modes';
    // Newest columns first; fall back step by step for whichever SQL files
    // haven't been run yet.
    const houseCols = 'house_category, house_label, house_rounds';
    for (const columns of [`${base}, ${houseCols}, board_rules`, `${base}, ${houseCols}`, `${base}, board_rules`, base]) {
        try {
            const result = await pool.query(`SELECT ${columns} FROM access_codes WHERE code = $1 AND active = true`, [code]);
            const row = result.rows[0];
            if (!row) return null;
            const allowedModes = row.allowed_modes || [];
            const house = row.house_category && row.house_rounds && row.house_rounds !== 'OFF'
                ? { key: row.house_category, label: row.house_label || row.venue_name || 'House Special', rounds: row.house_rounds }
                : null;
            // The code's house questions, whether or not they're also a
            // Thinking Pants column: they ARE Trivi-yeah!, the venue's own
            // game (Randy, Oct 2026). No set, no Trivi-yeah!.
            const houseSet = row.house_category && HOUSE_CATEGORY_PATTERN.test(row.house_category)
                ? { key: row.house_category, label: row.house_label || row.venue_name || 'House Special' }
                : null;
            const boardRules = row.board_rules === 'PLAIN' ? 'PLAIN' : 'CLASSIC';
            const breaks = await readBreakSettings(pool, code);
            const breakMinutes = breaks ? breaks.minutes : 0;
            const announcement = await readAnnouncementSettings(pool, code);
            // No HOME/PUB any more (Nov 2026): a venue is a code with a name or a logo.
            if (!row.venue_name && !row.venue_logo && !allowedModes.length && !house && !houseSet && boardRules === 'CLASSIC' && !breakMinutes && !announcement) return null;
            return {
                name: row.venue_name || null,
                tagline: row.venue_tagline || null,
                logoUrl: row.venue_logo ? `/venues/${row.venue_logo}` : null,
                allowedModes,
                house,
                houseSet,
                boardRules,
                breakMinutes,
                breakNotes: breaks ? breaks.notes : [],
                announcement
            };
        } catch (e) {
            if (e.code !== UNDEFINED_COLUMN) throw e;
        }
    }
    return null;
}

export async function listAccessCodes(pool) {
    const base = 'code, label, active, created_at';
    const venue = 'venue_name, venue_tagline, venue_logo, allowed_modes';
    const houseCols = 'house_category, house_label, house_rounds';
    for (const columns of [`${base}, ${venue}, ${houseCols}, board_rules`, `${base}, ${venue}, ${houseCols}`, `${base}, ${venue}, board_rules`, `${base}, ${venue}`, base]) {
        try {
            const result = await pool.query(`SELECT ${columns} FROM access_codes ORDER BY created_at DESC`);
            // Break settings ride along once access_codes_breaks.sql is run.
            try {
                const breaks = await pool.query('SELECT code, break_minutes, break_notes FROM access_codes');
                const byCode = Object.fromEntries(breaks.rows.map(r => [r.code, r]));
                result.rows.forEach(r => { r.break_minutes = byCode[r.code] ? byCode[r.code].break_minutes : 0; r.break_notes = byCode[r.code] ? byCode[r.code].break_notes : null; });
            } catch (e) {
                if (e.code !== UNDEFINED_COLUMN) throw e;
            }
            // ...the local Pin Drop maps once pin_drop_local.sql is run...
            try {
                const maps = await pool.query('SELECT code, pin_drop_maps FROM access_codes');
                const byCode = Object.fromEntries(maps.rows.map(r => [r.code, r.pin_drop_maps]));
                result.rows.forEach(r => { r.pin_drop_maps = byCode[r.code] || []; });
            } catch (e) {
                if (e.code !== UNDEFINED_COLUMN) throw e;
            }
            // ...the team settings once access_codes_teams.sql is run...
            try {
                const teams = await pool.query('SELECT code, teams_mode, team_size_max FROM access_codes');
                const byCode = Object.fromEntries(teams.rows.map(r => [r.code, r]));
                result.rows.forEach(r => { if (byCode[r.code]) { r.teams_mode = byCode[r.code].teams_mode; r.team_size_max = byCode[r.code].team_size_max; } });
            } catch (e) {
                if (e.code !== UNDEFINED_COLUMN) throw e;
            }
            // ...the lineup once access_codes_itinerary.sql is run...
            try {
                const lineups = await pool.query('SELECT code, itinerary FROM access_codes');
                const byCode = Object.fromEntries(lineups.rows.map(r => [r.code, r.itinerary]));
                result.rows.forEach(r => { r.itinerary = Array.isArray(byCode[r.code]) ? byCode[r.code] : []; });
            } catch (e) {
                if (e.code !== UNDEFINED_COLUMN) throw e;
            }
            // ...and the announcement once access_codes_announcement.sql is run.
            try {
                const announcements = await pool.query('SELECT code, announcement FROM access_codes');
                const byCode = Object.fromEntries(announcements.rows.map(r => [r.code, r.announcement]));
                result.rows.forEach(r => { r.announcement = byCode[r.code] ? sanitizeAnnouncement(byCode[r.code]) : null; });
            } catch (e) {
                if (e.code !== UNDEFINED_COLUMN) throw e;
            }
            return result.rows;
        } catch (e) {
            if (e.code !== UNDEFINED_COLUMN) throw e;
        }
    }
    return [];
}

export async function addAccessCode(pool, rawCode, label) {
    const code = normalizeCode(rawCode);
    await pool.query('INSERT INTO access_codes (code, label) VALUES ($1, $2)', [code, label || null]);
}

// venue is already sanitized (sanitizeVenue). Returns false if no such code.
// The house settings are only written once their columns exist.
export async function updateAccessCodeVenue(pool, rawCode, venue, withHouse, withRules, withBreaks, withAnnouncement, withTeams = false, withPinDropMaps = false, withItinerary = false) {
    const code = normalizeCode(rawCode);
    // The old profile column (HOME/PUB) is no longer written: nothing read it
    // after the HOME/PUB split ended (Nov 2026); cleanup_dec_2026.sql drops it.
    const params = [code, venue.name, venue.tagline, venue.logo, venue.allowedModes.length ? venue.allowedModes : null];
    let sql = 'UPDATE access_codes SET venue_name = $2, venue_tagline = $3, venue_logo = $4, allowed_modes = $5';
    if (withHouse) {
        params.push(venue.houseCategory, venue.houseLabel, venue.houseRounds);
        const n = params.length;
        sql += `, house_category = $${n - 2}, house_label = $${n - 1}, house_rounds = $${n}`;
    }
    if (withRules) {
        params.push(venue.boardRules);
        sql += `, board_rules = $${params.length}`;
    }
    if (withBreaks) {
        params.push(venue.breakMinutes);
        sql += `, break_minutes = $${params.length}`;
        params.push(venue.breakNotes.length ? venue.breakNotes : null);
        sql += `, break_notes = $${params.length}`;
    }
    if (withAnnouncement) {
        params.push(JSON.stringify(venue.announcement));
        sql += `, announcement = $${params.length}::jsonb`;
    }
    if (withPinDropMaps) {
        params.push(venue.pinDropMaps.length ? venue.pinDropMaps : null);
        sql += `, pin_drop_maps = $${params.length}`;
    }
    if (withItinerary) {
        params.push(JSON.stringify(venue.itinerary));
        sql += `, itinerary = $${params.length}::jsonb`;
    }
    if (withTeams) {
        params.push(venue.teamsMode);
        sql += `, teams_mode = $${params.length}`;
        params.push(venue.teamSizeMax);
        sql += `, team_size_max = $${params.length}`;
    }
    const result = await pool.query(`${sql} WHERE code = $1`, params);
    return result.rowCount > 0;
}

export async function setAccessCodeActive(pool, rawCode, active) {
    const code = normalizeCode(rawCode);
    await pool.query('UPDATE access_codes SET active = $1 WHERE code = $2', [active, code]);
}
