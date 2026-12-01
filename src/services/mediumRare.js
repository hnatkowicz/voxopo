// Medium Rare's questions (medium_rare_questions, from content/medium_rare.csv
// via content/build.mjs). The game itself lives in gameEngine.js; this only
// loads the questions and says whether there are enough to play.
import pool from '../config/database.js';

// A game is 4 easy, 4 medium, 4 hard (12 rounds, Randy, Dec 2026).
export const MEDIUM_RARE_TIERS = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3];

export async function loadMediumRareQuestions() {
    const { rows } = await pool.query('SELECT id, difficulty, topic, question, right_answers, wrong_answers FROM medium_rare_questions');
    return rows.map(r => ({
        id: r.id, difficulty: Number(r.difficulty), topic: r.topic, question: r.question,
        right: r.right_answers || [], wrong: r.wrong_answers || []
    }));
}

// The lobby offers Medium Rare only once there's a game's worth at every
// difficulty, so a room never picks a game it can't play. Checked every
// minute (the table appears when Randy runs content/sql/medium_rare.sql).
let ready = false;
export function mediumRareReady() {
    return ready;
}
export async function refreshMediumRareReady() {
    try {
        const { rows } = await pool.query('SELECT difficulty, COUNT(*)::int AS n FROM medium_rare_questions GROUP BY difficulty');
        const have = Object.fromEntries(rows.map(r => [Number(r.difficulty), r.n]));
        ready = [1, 2, 3].every(d => (have[d] || 0) >= MEDIUM_RARE_TIERS.filter(t => t === d).length);
    } catch {
        // Table not made yet, or the database is away: keep what we knew.
    }
    return ready;
}
setTimeout(() => { refreshMediumRareReady(); }, 2000).unref();
setInterval(() => { refreshMediumRareReady(); }, 60 * 1000).unref();
