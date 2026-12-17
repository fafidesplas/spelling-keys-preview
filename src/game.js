// Pure game logic: no DOM, no audio. Easy to test.
import { PUZZLES } from './puzzles.js';

// Day 0 of the puzzle calendar (local time). Puzzle #N is shown N days after this.
// The archive lets players go back to this date. Puzzles loop after PUZZLES.length days.
export const EPOCH = { year: 2026, month: 10, day: 1 }; // 1 Oct 2026

export const MIN_LENGTH = 4;
export const PANGRAM_BONUS = 7;

const MS_PER_DAY = 86400000;
const epochUTC = Date.UTC(EPOCH.year, EPOCH.month - 1, EPOCH.day);

/** Days since EPOCH for the player's *local* calendar date. */
export function dayNumber(date = new Date()) {
  const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((utc - epochUTC) / MS_PER_DAY);
}

/** Local Date (at noon, to dodge DST edges) for a day number. */
export function dateForDay(n) {
  const d = new Date(epochUTC + n * MS_PER_DAY);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12);
}

export function puzzleForDay(n) {
  const idx = ((n % PUZZLES.length) + PUZZLES.length) % PUZZLES.length;
  const [center, outer, list, bonusList = ''] = PUZZLES[idx].split('|');
  const letters = new Set([center, ...outer]);
  const words = list.split(' ').map((w) => w.toUpperCase());
  const pangrams = words.filter((w) => new Set(w.toLowerCase()).size === letters.size);
  const puzzle = {
    day: n,
    center: center.toUpperCase(),
    outer: outer.toUpperCase().split(''),
    words,
    // Bonus words: valid but uncommon. Accepted and scored, not part of the total.
    bonus: new Set(bonusList ? bonusList.split(' ').map((w) => w.toUpperCase()) : []),
    pangrams: new Set(pangrams),
  };
  puzzle.maxScore = words.reduce((sum, w) => sum + scoreWord(w, puzzle), 0);
  return puzzle;
}

export function isPangram(word, puzzle) {
  return puzzle.pangrams.has(word);
}

export function scoreWord(word, puzzle) {
  const base = word.length === MIN_LENGTH ? 1 : word.length;
  return base + (isPangram(word, puzzle) ? PANGRAM_BONUS : 0);
}

export function totalScore(found, puzzle) {
  let s = 0;
  for (const w of found) s += scoreWord(w, puzzle);
  return s;
}

/**
 * Checks a guess. Returns { ok: true, word, points, pangram } or { ok: false, reason }.
 */
export function checkGuess(raw, puzzle, found) {
  const word = raw.toUpperCase();
  if (word.length === 0) return { ok: false, reason: 'empty' };
  if (word.length < MIN_LENGTH) return { ok: false, reason: 'short' };
  if (!word.includes(puzzle.center)) return { ok: false, reason: 'center' };
  if (found.has(word)) return { ok: false, reason: 'found' };
  if (puzzle.bonus.has(word)) return { ok: true, word, points: scoreWord(word, puzzle), pangram: false, bonus: true };
  if (!puzzle.words.includes(word)) return { ok: false, reason: 'unknown' };
  return { ok: true, word, points: scoreWord(word, puzzle), pangram: isPangram(word, puzzle), bonus: false };
}

// ---------- progress (10 dots, like the original) ----------
// Early dots are easy, later ones harder (quadratic curve). The last dot = every word.
export const RANKS = ['Beginner', 'Good Start', 'Moving Up', 'Good', 'Solid', 'Nice', 'Great', 'Amazing', 'Genius', 'Maestro'];

export function progressFor(score, puzzle) {
  const n = RANKS.length;
  let active = 0;
  for (let i = 0; i < n; i++) {
    const th = i === 0 ? 0 : Math.max(1, Math.floor(Math.pow(i / (n - 1), 2) * puzzle.maxScore));
    if (score >= th) active = i + 1;
  }
  // Points still needed for the next dot (null at the top rank).
  const nextTh = active < n ? Math.max(1, Math.floor(Math.pow(active / (n - 1), 2) * puzzle.maxScore)) : null;
  return {
    active,
    name: RANKS[Math.max(0, active - 1)],
    count: n,
    toNext: nextTh === null ? null : Math.max(1, nextTh - score),
    nextName: active < n ? RANKS[active] : null,
  };
}

// ---------- quests ----------
// Same tasks as the original game: Pangram, single-vowel words, words starting
// with the center letter. Targets are small so kids can finish them.
const VOWELS = ['A', 'E', 'I', 'O', 'U'];

const singleVowel = (w, v) => [...w].every((c) => c === v || !VOWELS.includes(c)) && w.includes(v);

const FALLBACKS = [
  { id: 'long', label: () => 'Long words (7+ letters)', match: (w) => w.length >= 7, target: 3 },
  { id: 'four', label: () => 'Four-letter words', match: (w) => w.length === 4, target: 5 },
];

export function buildQuests(puzzle) {
  const quests = [{ id: 'pangram', label: 'Pangram', words: [...puzzle.pangrams], target: 1 }];

  // Vowel with the most single-vowel words.
  let best = null;
  for (const v of VOWELS) {
    const words = puzzle.words.filter((w) => singleVowel(w, v));
    if (words.length >= 3 && (!best || words.length > best.words.length)) best = { v, words };
  }
  if (best) {
    quests.push({ id: 'vowel', label: `Words that only use the vowel "${best.v}"`, words: best.words, target: Math.min(5, best.words.length) });
  }

  const starts = puzzle.words.filter((w) => w[0] === puzzle.center);
  if (starts.length >= 2) {
    quests.push({ id: 'start', label: 'Starts with the center letter', words: starts, target: Math.min(3, starts.length) });
  }

  for (const f of FALLBACKS) {
    if (quests.length >= 3) break;
    const words = puzzle.words.filter((w) => f.match(w));
    if (words.length >= f.target) quests.push({ id: f.id, label: f.label(), words, target: f.target });
  }
  return quests;
}

export function questProgress(quest, found) {
  let n = 0;
  for (const w of quest.words) if (found.has(w)) n++;
  return Math.min(n, quest.target);
}

// ---------- hints ----------
export function pickHintWord(puzzle, found, rand = Math.random) {
  const left = puzzle.words.filter((w) => !found.has(w));
  return left.length ? left[Math.floor(rand() * left.length)] : null;
}

export function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
