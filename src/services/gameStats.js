// Game stats (Randy, Dec 1 2026: "Should we have any notes/data/stats from
// games?"). Counts about the CONTENT, never about players: how often each
// question was asked and answered right, which Medium Rare answers get
// picked, how close Pin Drop pins land, which modes get played to the end.
// No names, no room codes, no access codes -- the /info privacy paragraph
// says so. Read on /admin "Game stats".
//
// One table (game_stats.sql), one row per (kind, item), added to in place:
//   plays    times the item was played (a question asked, a game started)
//   answers  answers it got (pins, picks, players who locked in)
//   hits     right answers (or: solved, inside the circle, finished)
//   total    a running sum where an average means something (miles, pot)
// Kinds: q (a questions-table id: Thinking Pants, Trivi-yeah!, Country
// Monkey), fw (a Final Wager, by answer), mr (a Medium Rare question),
// mrpick (one of its 8 answers), lr (a Letter Rip phrase), pd (a Pin Drop
// place), fmd (a Flag Me Down flag), mode (MODE|YYYY-MM: started, ended
// early, finished, minutes).
// Writes are batched once a minute, like venue memory; until the table
// exists this quietly does nothing.
import pool, { isDatabaseDownError } from '../config/database.js';

const FLUSH_EVERY_MS = 60 * 1000;
const RETRY_TABLE_EVERY_MS = 60 * 60 * 1000;
const MAX_PENDING = 20000; // if the database is away a long time

const pending = new Map(); // "kind|item" -> { kind, item, label, plays, answers, hits, total }
let tableMissing = false;

export function recordStat(kind, item, { label = null, plays = 0, answers = 0, hits = 0, total = 0 } = {}) {
    if (tableMissing || item === undefined || item === null || item === '') return;
    const key = `${kind}|${item}`;
    let row = pending.get(key);
    if (!row) {
        if (pending.size >= MAX_PENDING) return;
        pending.set(key, (row = { kind, item: String(item), label: null, plays: 0, answers: 0, hits: 0, total: 0 }));
    }
    if (label) row.label = String(label).slice(0, 200);
    row.plays += plays;
    row.answers += answers;
    row.hits += hits;
    row.total += Number.isFinite(total) ? total : 0;
}

function monthKey() {
    return new Date().toISOString().slice(0, 7); // YYYY-MM
}

// A mode's row for this month: plays = started, answers = ended early by the
// room's vote, hits = played to the end, total = minutes of finished games.
export function recordModeStat(mode, fields) {
    if (!mode) return;
    recordStat('mode', `${mode}|${monthKey()}`, fields);
}

async function flush() {
    if (tableMissing) { pending.clear(); return; }
    if (!pending.size) return;
    const rows = [...pending.values()];
    pending.clear();
    try {
        await pool.query(
            `INSERT INTO game_stats (kind, item, label, plays, answers, hits, total)
             SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::int[], $5::int[], $6::int[], $7::float8[])
             ON CONFLICT (kind, item) DO UPDATE SET
                 label = COALESCE(EXCLUDED.label, game_stats.label),
                 plays = game_stats.plays + EXCLUDED.plays,
                 answers = game_stats.answers + EXCLUDED.answers,
                 hits = game_stats.hits + EXCLUDED.hits,
                 total = game_stats.total + EXCLUDED.total,
                 updated_at = now()`,
            [rows.map(r => r.kind), rows.map(r => r.item), rows.map(r => r.label),
                rows.map(r => r.plays), rows.map(r => r.answers), rows.map(r => r.hits), rows.map(r => r.total)]
        );
    } catch (error) {
        if (error.code === '42P01') { tableMissing = true; return; } // game_stats.sql not run yet
        // Put them back (merged with anything new) and try next minute.
        rows.forEach(r => recordStat(r.kind, r.item, r));
        if (!isDatabaseDownError(error)) console.warn('[Game stats] save failed:', error.message);
    }
}

setInterval(() => { tableMissing = false; }, RETRY_TABLE_EVERY_MS).unref();
setInterval(() => { flush().catch(() => {}); }, FLUSH_EVERY_MS).unref();

export function flushGameStatsNow() {
    return flush();
}

// For /admin "Game stats". Each section is already shaped for the page.
export async function gameStatsReport() {
    try {
        const [modes, questions, finalWagers, mr, mrPicks, lr, pd, fmd] = await Promise.all([
            pool.query(`SELECT item, plays, answers, hits, total FROM game_stats WHERE kind = 'mode' ORDER BY item DESC`),
            // Questions joined to their row, for category and tier.
            pool.query(`SELECT s.item, s.plays, s.answers, s.hits, q.game_mode, q.category, q.points, q.question_text, q.correct_answer
                        FROM game_stats s JOIN questions q ON q.id::text = s.item
                        WHERE s.kind = 'q' AND s.answers > 0`),
            pool.query(`SELECT item, plays, answers, hits FROM game_stats WHERE kind = 'fw' AND answers > 0 ORDER BY plays DESC LIMIT 200`),
            pool.query(`SELECT item, label, plays, answers, hits FROM game_stats WHERE kind = 'mr' ORDER BY plays DESC`),
            pool.query(`SELECT item, label, plays, answers, hits FROM game_stats WHERE kind = 'mrpick'`),
            pool.query(`SELECT item, label, plays, hits, total FROM game_stats WHERE kind = 'lr' ORDER BY plays DESC LIMIT 2000`),
            pool.query(`SELECT item, label, plays, answers, hits, total FROM game_stats WHERE kind = 'pd' AND answers > 0`),
            pool.query(`SELECT item, plays, answers, hits FROM game_stats WHERE kind = 'fmd' AND answers > 0`)
        ]);
        return {
            installed: true,
            modes: modes.rows,
            questions: questions.rows,
            finalWagers: finalWagers.rows,
            mediumRare: mr.rows,
            mediumRarePicks: mrPicks.rows,
            letterRip: lr.rows,
            pinDrop: pd.rows,
            flagMeDown: fmd.rows
        };
    } catch (error) {
        if (error.code === '42P01') return { installed: false };
        throw error;
    }
}

// Every row, for the Download button (open it in a spreadsheet).
export async function gameStatsCsv() {
    const { rows } = await pool.query(`SELECT kind, item, label, plays, answers, hits, total, updated_at FROM game_stats ORDER BY kind, item`);
    const cell = v => {
        const s = v === null || v === undefined ? '' : (v instanceof Date ? v.toISOString() : String(v));
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return ['kind,item,label,plays,answers,hits,total,updated_at']
        .concat(rows.map(r => [r.kind, r.item, r.label, r.plays, r.answers, r.hits, r.total, r.updated_at].map(cell).join(',')))
        .join('\n') + '\n';
}
