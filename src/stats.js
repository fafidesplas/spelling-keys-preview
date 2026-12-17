// Player stats from saved per-day progress (no extra storage needed).
import * as store from './storage.js';
import { puzzleForDay } from './game.js';

/** Saved progress for every day the player has touched: Map(day -> saved). */
function allDays() {
  const days = new Map();
  for (const key of store.keys()) {
    const m = /^day:(-?\d+)$/.exec(key);
    if (!m) continue;
    const saved = store.load(key, null);
    if (saved?.found?.length) days.set(Number(m[1]), saved);
  }
  return days;
}

/**
 * Streak = consecutive days with at least one word, ending today
 * (or yesterday, so a streak isn't "lost" before the player has played today).
 */
export function computeStats(today) {
  const days = allDays();
  const played = (d) => days.has(d);

  let streak = 0;
  let d = played(today) ? today : today - 1;
  while (played(d)) { streak++; d--; }

  let best = 0;
  let run = 0;
  let prev = null;
  for (const day of [...days.keys()].sort((a, b) => a - b)) {
    run = prev !== null && day === prev + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = day;
  }

  let completed = 0;
  let tasks = 0;
  let longest = '';
  for (const [day, saved] of days) {
    const core = puzzleForDay(day).words;
    if (saved.found.filter((w) => core.includes(w)).length >= core.length) completed++;
    if (saved.victoryShown) tasks++;
    for (const w of saved.found) if (w.length > longest.length) longest = w;
  }

  return { played: days.size, streak, best: Math.max(best, streak), completed, tasks, longest, playedToday: played(today) };
}
