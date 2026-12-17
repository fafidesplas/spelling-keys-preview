// UI for the original Spelling Keys layout (game-web), running on bundled puzzles.
import {
  dayNumber, dateForDay, puzzleForDay, checkGuess, totalScore, progressFor,
  buildQuests, questProgress, pickHintWord, shuffle, scoreWord,
} from './game.js';
import * as audio from './audio.js';
import * as platform from './platform.js';
import * as store from './storage.js';
import { confetti } from './confetti.js';
import * as fx from './fx.js';
import { computeStats } from './stats.js';
import { encodeChallenge, parseChallenge, challengeWords, cleanName } from './challenge.js';

const HINTS_PER_REFILL = 4;
const NOTE_GAP = 85; // ms between notes of a word's melody

// One soft colour per key position (low → high note); the center key is gold.
const KEY_COLORS = [[120, 160, 255], [110, 200, 190], [150, 210, 140], [242, 200, 90], [255, 170, 120], [230, 140, 180], [170, 140, 240]];
const GREEN = [56, 142, 60];
const GOLD = [232, 180, 50];
const VIOLET = [126, 87, 194];
const FLAME = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2s5 4.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 1-3.5S9 11 11 11c0-4 1-9 1-9z"/></svg>';
const DEBUG = new URLSearchParams(location.search).has('debug');

const $ = (id) => document.getElementById(id);

const SOUND_ON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
  <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`;
const SOUND_OFF = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
  <line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>`;

const settings = { sound: true, seenHelp: false, ...store.load('settings', {}) };
audio.setEnabled(settings.sound);

const state = {
  today: dayNumber(),
  day: 0,
  puzzle: null,
  letters: [],
  found: new Set(),
  bonusFound: new Set(),
  order: [],
  current: '',
  hintsRemaining: HINTS_PER_REFILL,
  hintsUsed: 0,
  hintTimeouts: [],
  victoryShown: false,
  totalVictoryShown: false,
  quests: [],
  inputBlocked: false,
  keyBuffer: '',
  rank: 0,
  rival: null, // { name, words: Set, beaten } from a friend's challenge link
};

// ---------- persistence ----------
// state.found = puzzle words only (totals, tasks, wins, challenges); state.bonusFound = bonus
// words; state.order = both, in the order found. The score counts both.
const scoreNow = () => totalScore(state.order, state.puzzle);
const puzzleKey = (p) => p.center + [...p.outer].sort().join('');
function persist() {
  store.save(store.progressKey(state.day), {
    key: puzzleKey(state.puzzle),
    found: state.order,
    hintsRemaining: state.hintsRemaining,
    hintsUsed: state.hintsUsed,
    victoryShown: state.victoryShown,
    totalVictoryShown: state.totalVictoryShown,
    rival: state.rival && { name: state.rival.name, hints: state.rival.hints, words: [...state.rival.words], beaten: state.rival.beaten },
  });
}

function loadPuzzle(day, { fresh = false } = {}) {
  const keepRival = fresh && state.day === day ? state.rival : null;
  state.day = day;
  state.puzzle = puzzleForDay(day);
  let saved = fresh ? null : store.load(store.progressKey(day), null);
  // If that day's puzzle was replaced in a later build, start it fresh.
  if (saved?.key && saved.key !== puzzleKey(state.puzzle)) saved = null;
  state.order = (saved?.found || []).filter((w) => state.puzzle.words.includes(w) || state.puzzle.bonus.has(w));
  state.found = new Set(state.order.filter((w) => !state.puzzle.bonus.has(w)));
  state.bonusFound = new Set(state.order.filter((w) => state.puzzle.bonus.has(w)));
  state.hintsRemaining = saved?.hintsRemaining ?? HINTS_PER_REFILL;
  state.hintsUsed = saved?.hintsUsed ?? 0;
  state.victoryShown = !!saved?.victoryShown;
  state.totalVictoryShown = !!saved?.totalVictoryShown;
  state.rival = keepRival ? { ...keepRival, beaten: false } : saved?.rival ? {
    name: saved.rival.name,
    hints: saved.rival.hints ?? null,
    words: new Set(saved.rival.words.filter((w) => state.puzzle.words.includes(w))),
    beaten: !!saved.rival.beaten,
  } : null;
  state.current = '';
  state.inputBlocked = false;
  state.quests = buildQuests(state.puzzle);
  const outer = shuffle(state.puzzle.outer);
  state.letters = [outer[0], outer[1], outer[2], state.puzzle.center, outer[3], outer[4], outer[5]];
  if (fresh) persist();
  state.rank = progressFor(scoreNow(), state.puzzle).active;

  renderKeyboard();
  flashCurrent();
  renderFound();
  renderQuests();
  setProgress();
  updateHintButton();
  updateStreak();
  renderRival();
  fx.markDirty();
}

// ---------- streak ----------
function updateStreak() {
  const st = computeStats(state.today);
  const badge = $('streakBadge');
  badge.hidden = st.streak < 1;
  badge.innerHTML = `${FLAME}${st.streak}`;
  $('calendarBtn').setAttribute('aria-label', st.streak ? `Puzzles and stats (${st.streak}-day streak)` : 'Puzzles and stats');
  return st;
}

// ---------- keyboard ----------
function clearHintTimeouts() {
  state.hintTimeouts.forEach((id) => clearTimeout(id));
  state.hintTimeouts = [];
}

function renderKeyboard() {
  clearHintTimeouts();
  const k = $('keyboard');
  k.innerHTML = '';
  state.letters.forEach((ch, i) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'key-wrapper';
    const key = document.createElement('button');
    key.className = 'key' + (ch === state.puzzle.center ? ' center' : '');
    key.setAttribute('data-key', ch);
    key.setAttribute('aria-label', ch);
    key.innerHTML = `<div class="cap"></div><div class="label">${ch}</div>`;
    key.addEventListener('pointerdown', (e) => { e.preventDefault(); addLetter(ch); });
    wrapper.appendChild(key);
    if (i < state.letters.length - 1) {
      const black = document.createElement('div');
      black.className = 'black-key';
      wrapper.appendChild(black);
    }
    k.appendChild(wrapper);
  });
}

function shuffleLetters() {
  const outer = shuffle(state.letters.filter((c) => c !== state.puzzle.center));
  state.letters = [outer[0], outer[1], outer[2], state.puzzle.center, outer[3], outer[4], outer[5]];
  renderKeyboard();
  flashCurrent();
  fx.rippleFrom($('shuffleBtn'), { color: [255, 255, 255], alpha: 0.5, amp: 1.5, speed: 600, life: 1.2 });
}

const keyEl = (ch) => document.querySelector(`.key[data-key="${ch}"]`);

/** Visual + ripple for a note on key `ch` (sound is played by the caller). */
function noteFx(ch, { amp = 2.2, alpha = 0.3 } = {}) {
  const idx = state.letters.indexOf(ch);
  const key = keyEl(ch);
  if (!key) return;
  key.classList.remove('ping');
  void key.offsetWidth;
  key.classList.add('ping');
  const r = key.getBoundingClientRect();
  fx.ripple(r.left + r.width / 2, r.top + r.height * 0.6, { color: KEY_COLORS[idx] || [255, 255, 255], alpha, amp, speed: 480, life: 1.5 });
}

// ---------- input ----------
function addLetter(ch) {
  if (state.inputBlocked) return;
  platform.gameStart(state.day);
  audio.unlock();
  if (state.current.length >= 19) return;
  state.current += ch;
  const index = state.letters.indexOf(ch);
  if (index !== -1) audio.playKey(index);
  pressKey(ch);
  const key = keyEl(ch);
  if (key) {
    const r = key.getBoundingClientRect();
    fx.ripple(r.left + r.width / 2, r.top + r.height * 0.6, { color: KEY_COLORS[index] || [255, 255, 255], alpha: 0.26, amp: 1.6, speed: 460, life: 1.3 });
  }
  flashCurrent();
}

function pressKey(ch) {
  const key = keyEl(ch);
  if (!key) return;
  key.classList.add('pressed');
  clearTimeout(key._t);
  key._t = setTimeout(() => key.classList.remove('pressed'), 110);
}

function backspace() {
  if (state.inputBlocked) return;
  state.current = state.current.slice(0, -1);
  flashCurrent();
}

function flashCurrent() {
  const el = $('currentWord');
  // Only append/remove the changed tail so existing letters don't re-animate.
  const spans = el.querySelectorAll('.letter');
  const keep = [...state.current].findIndex((c, i) => spans[i]?.textContent !== c);
  const same = keep === -1 ? Math.min(spans.length, state.current.length) : keep;
  for (let i = spans.length - 1; i >= same; i--) spans[i].remove();
  for (const c of state.current.slice(same)) {
    const span = document.createElement('span');
    span.className = 'letter' + (c === state.puzzle.center ? ' c' : '');
    span.textContent = c;
    el.appendChild(span);
  }
  el.classList.toggle('long', state.current.length > 10);
  $('placeholder').classList.toggle('hidden', state.current.length > 0 || state.found.size > 0);
  // Fade the labels of letters already used in the current word.
  document.querySelectorAll('.key').forEach((key) => {
    key.classList.toggle('used', state.current.includes(key.dataset.key));
  });
}

function triggerButtonError(id) {
  const btn = $(id);
  btn.classList.remove('error');
  void btn.offsetWidth;
  btn.classList.add('error');
  setTimeout(() => btn.classList.remove('error'), 450);
}

function rejectCurrent(tip) {
  audio.playError();
  fx.rippleFrom($('wordArea'), { color: [200, 90, 90], alpha: 0.16, amp: 0.8, speed: 380, life: 0.9, width: 24 });
  showTip(tip);
  triggerButtonError('submitBtn');
  const el = $('currentWord');
  state.inputBlocked = true;
  el.classList.remove('error');
  void el.offsetWidth;
  el.classList.add('error');
  setTimeout(() => {
    el.classList.remove('error');
    el.classList.add('fadeout');
    setTimeout(() => {
      state.current = '';
      state.inputBlocked = false;
      flashCurrent();
      el.classList.remove('fadeout');
    }, 160);
  }, 450);
}

function submit() {
  if (state.inputBlocked || !state.current) return;
  audio.unlock();
  const res = checkGuess(state.current, state.puzzle, new Set(state.order));
  if (!res.ok) {
    if (res.reason === 'center') return rejectCurrent('must include the center letter');
    if (res.reason === 'short') return rejectCurrent('too short');
    if (res.reason === 'unknown') return rejectCurrent('word not found');
    if (res.reason === 'found') {
      audio.playError();
      showTip('Already found');
      triggerButtonError('submitBtn');
      pulseExisting(state.current);
      return;
    }
    return;
  }

  (res.bonus ? state.bonusFound : state.found).add(res.word);
  state.order.push(res.word);
  persist();
  const rankBefore = state.rank;
  celebrate(res.word);
  pointsPop(scoreWord(res.word, state.puzzle), res.pangram);
  setProgress(true);
  const rankedUp = state.rank > rankBefore;
  const taskDone = renderQuestsProgress(true);
  playWordSong(res.word, res.pangram, rankedUp);
  successWaveAndClear(res.word);
  if (state.order.length === 1) updateStreak();
  const rv = res.bonus ? null : state.rival; // challenges only track puzzle words
  const rivalHas = rv?.words.has(res.word);
  const beatNow = rv && !rv.beaten && rv.words.size > 0 && state.found.size > rv.words.size;
  if (rv) {
    if (beatNow) { rv.beaten = true; persist(); }
    renderRival(true);
    if (rivalHas) setTimeout(() => fx.rippleFrom($('rivalBar'), { color: VIOLET, alpha: 0.3, amp: 2.5, speed: 520, life: 1.6 }), 300);
  }
  const wordR = $('wordArea').getBoundingClientRect();
  const burst = (count) => confetti($('confettiCanvas'), { count, origin: { x: (wordR.left + wordR.width / 2) / innerWidth, y: (wordR.top + wordR.height / 2) / innerHeight } });
  if (res.bonus) {
    showTip('Bonus word!', 'bonus');
  } else if (beatNow) {
    showTip(`You beat ${rv.name}!`, 'rival');
    burst(90);
  } else if (res.pangram) {
    showTip(rivalHas ? `Pangram! ${rv.name} found it too` : rv ? `Pangram! ${rv.name} missed it!` : 'Pangram!', 'gold');
    burst(70);
  } else if (rv && rivalHas) {
    showTip(`${rv.name} found it too!`, 'rival');
  } else if (rv && rv.words.size) {
    showTip(`${rv.name} missed this one!`, 'rival');
  } else if (rankedUp) {
    showTip(`${progressFor(scoreNow(), state.puzzle).name}!`, 'gold');
  } else if (taskDone) {
    showTip('Task complete!', 'good');
  } else {
    const n = res.word.length;
    showTip(n <= 4 ? 'Good!' : n === 5 ? 'Nice!' : n === 6 ? 'Great!' : 'Awesome!', 'good');
  }
  checkWinConditions();
}

/**
 * The word plays itself: each letter's note in order, its key pings and sends a
 * ripple, then a soft chord resolves with a big green (or gold) wave.
 */
function playWordSong(word, pangram, rankedUp) {
  const letters = [...word];
  letters.forEach((ch, i) => {
    setTimeout(() => {
      const idx = state.letters.indexOf(ch);
      if (idx !== -1) audio.playKeySoft(idx, 0.38);
      noteFx(ch, { amp: 1.8, alpha: 0.24 });
    }, i * NOTE_GAP);
  });
  const end = letters.length * NOTE_GAP + 40;
  setTimeout(() => {
    audio.playResolve(pangram);
    fx.rippleFrom($('wordArea'), { color: pangram ? GOLD : GREEN, alpha: pangram ? 0.32 : 0.22, amp: pangram ? 6 : 4, speed: 640, life: 2.1, width: 46 });
    if (pangram) {
      setTimeout(() => fx.rippleFrom($('wordArea'), { color: GOLD, alpha: 0.24, amp: 4, speed: 640, life: 2, width: 40 }), 220);
    }
  }, end);
  if (rankedUp) {
    setTimeout(() => {
      audio.playRankUp();
      const badge = document.querySelector('.level-badge-floating');
      fx.rippleFrom(badge, { color: GOLD, alpha: 0.35, amp: 3, speed: 520, life: 1.8, width: 36 });
    }, end + 380);
  }
}

function pointsPop(points, pangram) {
  const pop = document.createElement('div');
  pop.className = 'points-pop' + (pangram ? ' pangram' : '');
  pop.textContent = `+${points}`;
  // Just to the right of the typed word, so it never covers the letters.
  const area = $('wordArea').getBoundingClientRect();
  const word = $('currentWord').getBoundingClientRect();
  const left = Math.min(word.right - area.left + 10, area.width - 44);
  pop.style.left = `${Math.max(0, left)}px`;
  $('wordArea').appendChild(pop);
  setTimeout(() => pop.remove(), 950);
}

function celebrate(word) {
  const el = $('currentWord');
  el.classList.remove('success');
  void el.offsetWidth;
  el.classList.add('success');
  const btn = $('submitBtn');
  btn.classList.remove('success');
  void btn.offsetWidth;
  btn.classList.add('success');
  setTimeout(() => btn.classList.remove('success'), 450);
  renderFound();
  const chip = [...$('foundWordsList').children].find((n) => n.textContent === word);
  if (chip) chip.classList.add('new');
}

function bumpWordsBar() {
  const wb = $('wordsDropdown');
  wb.classList.remove('bump');
  void wb.offsetWidth;
  wb.classList.add('bump');
}

/** A copy of the word floats down into the words bar. */
function flyWord(word) {
  const from = $('currentWord').getBoundingClientRect();
  const bar = $('wordsDropdown');
  const to = (bar.querySelector('.recent:not(:empty)') || bar.querySelector('.btn-text')).getBoundingClientRect();
  if (!from.width || !to.width || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { bumpWordsBar(); return; }
  const el = document.createElement('div');
  el.className = 'fly-word';
  el.textContent = word;
  el.style.fontSize = getComputedStyle($('currentWord')).fontSize;
  document.body.appendChild(el);
  const w = el.getBoundingClientRect();
  const x0 = from.left + from.width / 2 - w.width / 2;
  const y0 = from.top + from.height / 2 - w.height / 2;
  el.style.left = `${x0}px`;
  el.style.top = `${y0}px`;
  const dx = to.left + Math.min(to.width, 80) / 2 - (x0 + w.width / 2);
  const dy = to.top + to.height / 2 - (y0 + w.height / 2);
  const anim = el.animate([
    { transform: 'translate(0,0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.35}px) scale(0.6)`, opacity: 0.9, offset: 0.45 },
    { transform: `translate(${dx}px, ${dy}px) scale(0.3)`, opacity: 0 },
  ], { duration: 520, easing: 'cubic-bezier(.5,0,.6,1)' });
  anim.onfinish = () => { el.remove(); bumpWordsBar(); };
}

function pulseExisting(word) {
  const chip = [...$('foundWordsList').children].find((n) => n.textContent === word);
  if (chip) {
    chip.classList.remove('dupe');
    void chip.offsetWidth;
    chip.classList.add('dupe');
  }
}

function successWaveAndClear(word) {
  state.inputBlocked = true;
  const el = $('currentWord');
  const letters = el.querySelectorAll('.letter');
  el.classList.add('wave');
  // Letters jump in time with the word's melody.
  letters.forEach((l, i) => { l.style.animationDelay = `${i * NOTE_GAP}ms`; });
  const total = (letters.length - 1) * NOTE_GAP + 300;
  setTimeout(() => {
    el.classList.remove('wave');
    flyWord(word);
    state.current = '';
    state.inputBlocked = false;
    flashCurrent();
  }, total);
}

// ---------- progress / words / tasks ----------
function setProgress(animate = false) {
  const score = scoreNow();
  const p = progressFor(score, state.puzzle);
  const label = document.querySelector('.level-label');
  label.textContent = p.name;
  if (animate && p.active > state.rank) {
    label.classList.remove('up');
    void label.offsetWidth;
    label.classList.add('up');
  }
  state.rank = p.active;
  fx.setTint((p.active - 1) / (p.count - 1), !animate);
  $('nextRank').innerHTML = p.toNext ? `<b>${p.toNext}</b> to ${p.nextName}` : '';
  const fillPct = p.count > 1 ? ((p.active - 1) / (p.count - 1)) * 100 : 0;
  $('progressFill').style.width = `${Math.max(0, Math.min(100, fillPct))}%`;

  const dots = $('progressDots');
  dots.innerHTML = '';
  for (let i = 0; i < p.count; i++) {
    const wrapper = document.createElement('div');
    wrapper.className = 'progress-dot-wrapper';
    const dot = document.createElement('div');
    dot.className = 'progress-dot' + (i < p.active ? ' active' : '');
    if (i === p.active - 1) {
      const badge = document.createElement('div');
      badge.className = 'level-badge-floating';
      badge.textContent = score;
      if (animate) badge.classList.add('bump');
      wrapper.appendChild(badge);
      dot.style.display = 'none';
    }
    wrapper.appendChild(dot);
    dots.appendChild(wrapper);
  }
}

function renderFound() {
  const out = $('foundWordsList');
  out.innerHTML = '';
  [...state.found].sort().forEach((w) => {
    const div = document.createElement('div');
    div.className = 'word' + (state.puzzle.pangrams.has(w) ? ' pangram' : '');
    div.textContent = w;
    out.appendChild(div);
  });
  if (!state.found.size) out.innerHTML = '<div class="empty">No words yet. You can do it!</div>';
  if (state.bonusFound.size) {
    const h = document.createElement('div');
    h.className = 'bonus-head';
    h.textContent = 'Bonus words (extra points, not part of the total)';
    out.appendChild(h);
    [...state.bonusFound].sort().forEach((w) => {
      const div = document.createElement('div');
      div.className = 'word bonus';
      div.textContent = w;
      out.appendChild(div);
    });
  }
  const n = state.found.size;
  const nb = state.bonusFound.size;
  document.querySelector('#wordsDropdown .btn-text').textContent = (n === 1 ? '1 Word' : `${n} Words`) + (nb ? ` +${nb}` : '');
  $('wordsCount').textContent = `${n} / ${state.puzzle.words.length}${nb ? ` · ${nb} bonus` : ''}`;
  // Latest words, newest first, pangrams in gold.
  const recent = $('recentWords');
  recent.innerHTML = '';
  state.order.slice(-6).reverse().forEach((w, i) => {
    const el = document.createElement(state.puzzle.pangrams.has(w) ? 'b' : state.bonusFound.has(w) ? 'i' : 'span');
    el.textContent = (i ? ' · ' : '') + w.charAt(0) + w.slice(1).toLowerCase();
    recent.appendChild(el);
  });
}

function renderQuests() {
  const container = $('quests');
  container.innerHTML = '';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = 'Tasks';
  container.appendChild(title);
  for (const q of state.quests) {
    const row = document.createElement('div');
    row.className = 'quest';
    row.dataset.questId = q.id;
    row.innerHTML = `
      <div class="quest-checkmark incomplete"></div>
      <div class="quest-content">
        <div class="quest-top-row"><div class="name"></div><div class="progress-text"></div></div>
        <div class="meter"><div class="meter-fill"></div></div>
      </div>`;
    row.querySelector('.name').textContent = q.label;
    container.appendChild(row);
  }
  renderQuestsProgress();
}

/** Updates task rows. Returns true if a task was just completed. */
function renderQuestsProgress(animate = false) {
  let justDone = false;
  for (const q of state.quests) {
    const row = $('quests').querySelector(`[data-quest-id="${q.id}"]`);
    if (!row) continue;
    const done = Math.min(questProgress(q, state.found), q.target);
    const complete = done >= q.target;
    const was = row.classList.contains('completed');
    const check = row.querySelector('.quest-checkmark');
    check.className = 'quest-checkmark' + (complete ? ' completed' : ' incomplete');
    if (animate && complete && !was) { check.classList.add('just'); justDone = true; }
    row.querySelector('.progress-text').textContent = `${done}/${q.target}`;
    row.querySelector('.meter-fill').style.width = `${Math.round((done / q.target) * 100)}%`;
    row.classList.toggle('completed', complete);
  }
  return justDone;
}

// ---------- friend challenge ----------
const hintsLabel = (n) => (n == null ? '' : n === 0 ? 'no hints' : `${n} hint${n === 1 ? '' : 's'}`);

function renderRival(bump = false) {
  const rv = state.rival;
  const bar = $('rivalBar');
  bar.hidden = !rv;
  fx.markDirty();
  if (!rv) return;
  const you = state.found.size;
  const them = rv.words.size;
  $('rivalAvatar').textContent = (rv.name[0] || '?').toUpperCase();
  $('rivalName').textContent = `vs ${rv.name}`;
  $('rivalSub').textContent = rv.hints != null
    ? `${rv.name}: ${them} (${hintsLabel(rv.hints)}) · You: ${you} (${hintsLabel(state.hintsUsed)})`
    : `${rv.name}: ${them} · You: ${you}`;
  const scale = Math.max(you, them, 1) * 1.08;
  $('vsYou').style.width = `${(you / scale) * 100}%`;
  $('vsMark').style.left = `${(them / scale) * 100}%`;
  if (bump) {
    bar.classList.remove('bump');
    void bar.offsetWidth;
    bar.classList.add('bump');
  }
  if ($('rivalModal').style.display === 'flex') renderRivalModal();
}

/** Friend's words: hidden as empty tiles (only their length shows) until you find them too. */
function renderRivalModal(intro = false) {
  const rv = state.rival;
  if (!rv) return;
  const you = state.found.size;
  const them = rv.words.size;
  $('rivalTitle').textContent = `You vs ${rv.name}`;
  const date = state.day === state.today ? "today's puzzle"
    : `the puzzle from ${dateForDay(state.day).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`;
  $('rivalIntro').textContent = intro
    ? `${rv.name} challenges you! They found ${them} word${them === 1 ? '' : 's'}${rv.hints == null ? '' : rv.hints === 0 ? ' without any hints' : ` using ${hintsLabel(rv.hints)}`} in ${date}. Can you find more?`
    : '';
  $('rivalScore').innerHTML = `<div><span class="v">${you}</span><span class="l">You</span><span class="h">${hintsLabel(state.hintsUsed)}</span></div>
    <div class="them"><span class="v">${them}</span><span class="l"></span><span class="h">${hintsLabel(rv.hints)}</span></div>`;
  $('rivalScore').querySelector('.them .l').textContent = rv.name;

  const groups = new Map();
  [...rv.words].sort((a, b) => a.length - b.length || a.localeCompare(b)).forEach((w) => {
    if (!groups.has(w.length)) groups.set(w.length, []);
    groups.get(w.length).push(w);
  });
  const box = $('rivalWords');
  box.innerHTML = '';
  for (const [len, words] of groups) {
    const g = document.createElement('div');
    g.className = 'rival-group';
    g.innerHTML = `<div class="gl">${len} letters</div><div class="gw"></div>`;
    for (const w of words) {
      const el = document.createElement('div');
      const known = state.found.has(w);
      el.className = 'rw' + (known ? ' found' : '');
      el.innerHTML = [...w].map((c) => `<i>${known ? c : ''}</i>`).join('');
      if (known && w === [...state.found].pop()) el.classList.add('new');
      g.querySelector('.gw').appendChild(el);
    }
    box.appendChild(g);
  }
  if (!them) box.innerHTML = '<p class="rival-note">They haven\'t found any words yet.</p>';
  const shared = [...rv.words].filter((w) => state.found.has(w)).length;
  const onlyYou = you - shared;
  $('rivalNote').textContent = you
    ? `Found by both of you: ${shared} · Only by you: ${onlyYou}`
    : '';
  $('rivalGoBtn').textContent = intro ? "Let's Go!" : 'Keep Playing';
}

function showRival(intro = false) {
  renderRivalModal(intro);
  show('rivalModal');
}

function shareText() {
  const n = state.found.size;
  const rank = progressFor(scoreNow(), state.puzzle).name;
  const rv = state.rival;
  const when = state.day === state.today ? "today's" : `the ${dateForDay(state.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  const brag = rv && n > rv.words.size ? ` I beat ${rv.name}'s ${rv.words.size}!` : '';
  const h = state.hintsUsed ? ` with ${hintsLabel(state.hintsUsed)}` : ' with no hints';
  return `🎹 I found ${n} word${n === 1 ? '' : 's'} (${rank})${h} in ${when} Spelling Keys.${brag} Can you beat me?`;
}

function shareUrl() {
  const u = new URL(platform.shareBaseUrl());
  u.searchParams.set('c', encodeChallenge(state.puzzle, state.found, settings.name || '', state.hintsUsed));
  return u.toString();
}

function updateShare() {
  const n = state.found.size;
  const text = shareText();
  const url = shareUrl();
  $('shareLead').textContent = n
    ? 'Send this link. Your friend plays the same puzzle and sees how many words you found (and how long they are, but not which ones!) and how many hints you used.'
    : 'Find a few words first, then challenge a friend!';
  $('sharePreview').textContent = `${text}\n${url}`;
  $('shareLink').value = url;
  $('shareWhatsApp').href = `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
  for (const id of ['shareNativeBtn', 'shareCopyBtn']) $(id).disabled = !n;
  $('shareWhatsApp').style.pointerEvents = n ? '' : 'none';
  $('shareWhatsApp').style.opacity = n ? '' : '0.5';
  // The OS share sheet is great on phones; on desktops it is missing or flaky
  // (and blocked inside iframes without allow="web-share"), so there Copy comes first.
  const mobile = window.matchMedia('(pointer: coarse)').matches;
  $('shareNativeBtn').hidden = !(mobile && navigator.share);
  $('shareCopyBtn').className = 'control-btn ' + ($('shareNativeBtn').hidden ? 'primary-btn' : 'secondary-btn');
}

function openShare() {
  ['victoryModal', 'totalVictoryModal', 'rivalModal'].forEach(hide);
  $('shareName').value = settings.name || '';
  updateShare();
  show('shareModal');
}

async function copyLink() {
  const url = $('shareLink').value;
  const text = `${shareText()} ${url}`;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { /* iframe may block it */ }
  if (!ok) {
    const ta = $('shareLink');
    ta.value = text;
    ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.value = url;
  }
  const btn = $('shareCopyBtn');
  btn.textContent = ok ? 'Copied!' : 'Select the link below';
  setTimeout(() => { btn.textContent = 'Copy link'; }, 1600);
  if (!ok) $('shareLink').select();
}

/** Reads ?c= from the URL. Returns the day to open (or null) and remembers the challenge. */
let incoming = null;
function readIncomingChallenge() {
  const params = new URLSearchParams(location.search);
  const ch = parseChallenge(params.get('c'));
  if (!params.has('c')) return null;
  // Drop the code from the address bar so a reload doesn't re-import it.
  try {
    params.delete('c');
    const q = params.toString();
    history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + location.hash);
  } catch { /* ignore */ }
  if (!ch || ch.day < 0 || ch.day > state.today + 1) { incoming = { bad: true }; return null; }
  incoming = ch;
  return ch.day;
}

function applyIncomingChallenge() {
  if (!incoming || incoming.bad) return;
  const words = challengeWords(incoming, state.puzzle);
  if (!words) { incoming = { bad: true }; return; }
  state.rival = { name: incoming.name || 'Your friend', hints: incoming.hints, words: new Set(words), beaten: state.found.size > words.length };
  persist();
  renderRival();
}

// ---------- calendar ----------
function renderStats() {
  const st = computeStats(state.today);
  const cell = (v, l, cls = '') => `<div class="stat ${cls}"><span class="v">${v}</span><span class="l">${l}</span></div>`;
  $('statsGrid').innerHTML =
    cell(st.played, 'Played') +
    cell(st.streak, 'Streak', st.streak ? 'hot' : '') +
    cell(st.best, 'Best streak') +
    cell(st.completed, 'Completed') +
    (st.longest ? `<div class="longest">Longest word: <b>${st.longest}</b></div>` : '');
}

function renderCalendarList() {
  renderStats();
  const list = $('calendarList');
  list.innerHTML = '';
  for (let i = 0; i < 7; i++) {
    const day = state.today - i;
    if (day < 0) break;
    const date = dateForDay(day);
    const saved = day === state.day ? { found: state.order } : store.load(store.progressKey(day), null);
    const total = puzzleForDay(day).words.length;
    const coreWords = puzzleForDay(day).words;
    const found = (saved?.found || []).filter((w) => coreWords.includes(w)).length;
    const pct = Math.round((found / total) * 100);
    const item = document.createElement('div');
    item.className = 'calendar-day' + (day === state.day ? ' active' : '');
    item.innerHTML = `
      <div class="ring" style="--p:${pct}" data-label="${found === total ? '✓' : found ? pct + '%' : ''}"></div>
      <div class="day-text">
        <span class="day-name">${i === 0 ? 'Today' : i === 1 ? 'Yesterday' : date.toLocaleDateString('en-US', { weekday: 'long' })}</span>
        <span class="calendar-day-date">${date.toLocaleDateString('en-US', { day: 'numeric', month: 'long' })}</span>
      </div>
      <span class="status">${found ? `${found}/${total} words` : 'Not started'}</span>`;
    item.addEventListener('click', () => {
      hide('calendarModal');
      if (day !== state.day) {
        platform.replay(day);
        loadPuzzle(day);
        showTip(day === state.today ? "Today's puzzle" : 'Puzzle loaded!');
      }
    });
    list.appendChild(item);
  }
}

// ---------- hints ----------
function updateHintButton() {
  const btn = $('hintBtn');
  btn.querySelector('.badge-count')?.remove();
  const badge = document.createElement('div');
  badge.className = 'badge-count';
  if (state.hintsRemaining > 0) {
    badge.textContent = state.hintsRemaining;
    btn.setAttribute('aria-label', `Hint (${state.hintsRemaining} left)`);
    btn.classList.remove('ad-mode');
  } else {
    badge.innerHTML = '<svg width="8" height="8" viewBox="0 0 24 24" fill="white"><path d="M8 5v14l11-7z"/></svg>';
    badge.style.backgroundColor = '#4CAF50';
    btn.setAttribute('aria-label', 'Watch Ad for Hints');
    btn.classList.add('ad-mode');
  }
  btn.appendChild(badge);
}

let adPending = false;
async function showHint() {
  audio.unlock();
  clearHintTimeouts();
  if (state.found.size === state.puzzle.words.length) {
    showTip('All words found!');
    return;
  }
  if (state.hintsRemaining <= 0) {
    if (adPending) return;
    adPending = true;
    const ok = await platform.rewardedAd();
    adPending = false;
    if (!ok) {
      showTip('Ads not available');
      return;
    }
    // Reward: refill hints and show one right away.
    state.hintsRemaining = HINTS_PER_REFILL;
  }

  state.hintsRemaining--;
  state.hintsUsed++;
  updateHintButton();
  persist();

  const word = pickHintWord(state.puzzle, state.found);
  const letters = new Set(word);
  document.querySelectorAll('.key').forEach((key) => {
    if (!letters.has(key.dataset.key)) return;
    key.classList.remove('hint-active');
    void key.offsetWidth;
    key.classList.add('hint-active');
    setTimeout(() => key.classList.remove('hint-active'), 4000);
  });
  [...word].forEach((ch, i) => {
    const idx = state.letters.indexOf(ch);
    if (idx === -1) return;
    state.hintTimeouts.push(setTimeout(() => {
      audio.playKey(idx);
      noteFx(ch, { amp: 1.6, alpha: 0.28 });
    }, i * 350));
  });
  showTip('Try these letters!');
}

// ---------- victory ----------
function checkWinConditions(forceWin = false, forceTotal = false) {
  const allFound = state.found.size === state.puzzle.words.length;
  if ((allFound || forceTotal) && !state.totalVictoryShown) {
    showTotalVictoryModal();
    return;
  }
  const allTasks = state.quests.every((q) => questProgress(q, state.found) >= q.target);
  if ((allTasks || forceWin) && !state.victoryShown) showVictoryModal();
}

function victoryWaves(color) {
  [0, 260, 520].forEach((d, i) => setTimeout(() =>
    fx.ripple(innerWidth / 2, innerHeight / 2, { color: i === 1 ? [255, 255, 255] : color, alpha: 0.3, amp: 0, speed: 700, life: 2.2, width: 60 }), d));
}

function showVictoryModal() {
  state.victoryShown = true;
  persist();
  const score = scoreNow();
  $('victoryStats').innerHTML = `
    <div><span class="label">Words</span><span class="value">${state.found.size}</span></div>
    <div><span class="label">Score</span><span class="value">${score}</span></div>
    <div class="wide"><span class="label">Rank</span><span class="value small">${progressFor(score, state.puzzle).name}</span></div>`;
  show('victoryModal');
  victoryWaves(GREEN);
  audio.playVictory();
  audio.playApplause();
  confetti($('confettiCanvas'), { origin: { x: 0.5, y: 0.5 } });
}

function showTotalVictoryModal() {
  state.totalVictoryShown = true;
  state.victoryShown = true;
  persist();
  hide('victoryModal');
  $('totalVictoryStats').innerHTML = `
    <div><span class="label">Words</span><span class="value">${state.puzzle.words.length}</span></div>
    <div><span class="label">Score</span><span class="value">${scoreNow()}</span></div>`;
  show('totalVictoryModal');
  victoryWaves(GOLD);
  audio.playVictory();
  audio.playApplause();
  confetti($('confettiCanvas'), { origin: { x: 0.5, y: 0.5 } });
}

// ---------- tips & modals ----------
let tipTimer = 0;
function showTip(text, kind = '') {
  const el = $('tip');
  el.querySelector('span').textContent = text.toUpperCase();
  el.className = 'tip' + (kind ? ` ${kind}` : '');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => el.classList.remove('show'), 1400);
}

// ---------- title screen ----------
const titleOpen = () => !$('titleScreen').classList.contains('gone');

function renderTitle() {
  const keys = $('titleKeys');
  keys.innerHTML = '';
  state.letters.forEach((c, i) => {
    const k = document.createElement('div');
    // A logo, not a playable keyboard: no letters, only the gold middle key.
    k.className = 'tk' + (i === 3 ? ' c' : '');
    k.style.animationDelay = `${i * 50}ms`;
    keys.appendChild(k);
    if (i < state.letters.length - 1) {
      const b = document.createElement('div');
      b.className = 'bk';
      keys.appendChild(b);
    }
  });
  const date = dateForDay(state.day);
  $('titleDate').textContent = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const st = computeStats(state.today);
  $('titleStreak').textContent = st.streak
    ? (st.playedToday ? `🔥 ${st.streak}-day streak!` : `🔥 Keep your ${st.streak}-day streak going!`)
    : '';
  $('playBtn').textContent = state.found.size ? 'Continue' : 'Play';
}

let starting = false;
async function startGame() {
  if (starting || !titleOpen()) return;
  starting = true;
  // Wait (briefly) for the piano samples so the intro run is heard.
  await Promise.race([audio.unlock(), new Promise((r) => setTimeout(r, 900))]);
  platform.gameStart(state.day);
  const tks = [...$('titleKeys').querySelectorAll('.tk')];
  tks.forEach((k, i) => setTimeout(() => {
    audio.playKeySoft(i, 0.32);
    k.classList.add('pressed');
    setTimeout(() => k.classList.remove('pressed'), 120);
    const r = k.getBoundingClientRect();
    fx.ripple(r.left + r.width / 2, r.top + r.height / 2, { color: KEY_COLORS[i], alpha: 0.22, amp: 0, speed: 520, life: 1.4 });
  }, i * 60));
  setTimeout(() => {
    $('titleScreen').classList.add('gone');
    document.body.classList.remove('title');
    fx.markDirty();
    afterTitle();
  }, tks.length * 60 + 120);
}

/** First thing after the title: rules for new players, then a friend's challenge. */
function afterTitle() {
  if (!settings.seenHelp) { showHelp(); return; }
  if (incoming?.bad) { showTip('That challenge link has expired', 'rival'); incoming = null; return; }
  if (incoming && state.rival) { showRival(true); incoming = null; }
}

function showHelp() {
  const keys = $('helpKeys');
  keys.innerHTML = '';
  state.letters.forEach((c) => {
    const k = document.createElement('span');
    k.textContent = c;
    if (c === state.puzzle.center) k.className = 'c';
    keys.appendChild(k);
  });
  show('helpModal');
}
function closeHelp() {
  hide('helpModal');
  if (!settings.seenHelp) { settings.seenHelp = true; store.save('settings', settings); afterTitle(); }
}

const show = (id) => { $(id).style.display = 'flex'; };
const hide = (id) => { $(id).style.display = 'none'; fx.markDirty(); };
const anyModalOpen = () => [...document.querySelectorAll('.modal')].some((m) => m.style.display === 'flex');

// ---------- wiring ----------
function wire() {
  // Keep focus off buttons so the physical Enter key always submits the word.
  document.querySelectorAll('.control-btn, .icon-btn, .found-words-btn, .challenge-btn, .rival-bar').forEach((b) =>
    b.addEventListener('mousedown', (e) => e.preventDefault()));

  $('shuffleBtn').addEventListener('click', () => {
    shuffleLetters();
    $('shuffleBtn').classList.toggle('spin');
  });
  $('helpBtn').addEventListener('click', showHelp);
  $('playBtn').addEventListener('click', startGame);
  // Tapping anywhere on the cover (e.g. the logo keys) starts the game too.
  $('titleScreen').addEventListener('click', startGame);
  $('challengeBtn').addEventListener('click', openShare);
  $('victoryChallengeBtn').addEventListener('click', openShare);
  $('totalVictoryChallengeBtn').addEventListener('click', openShare);
  $('closeShareModal').addEventListener('click', () => hide('shareModal'));
  $('shareName').addEventListener('input', () => {
    settings.name = cleanName($('shareName').value);
    store.save('settings', settings);
    updateShare();
  });
  $('shareCopyBtn').addEventListener('click', copyLink);
  $('shareNativeBtn').addEventListener('click', async () => {
    try {
      await navigator.share({ text: shareText(), url: shareUrl() });
    } catch (e) {
      if (e?.name !== 'AbortError') copyLink(); // not supported/blocked: copy instead
    }
  });
  $('rivalBar').addEventListener('click', () => showRival(false));
  $('closeRivalModal').addEventListener('click', () => hide('rivalModal'));
  $('rivalGoBtn').addEventListener('click', () => hide('rivalModal'));
  $('rivalBackBtn').addEventListener('click', openShare);
  $('closeHelpModal').addEventListener('click', closeHelp);
  $('helpPlayBtn').addEventListener('click', () => { audio.unlock(); closeHelp(); });
  $('submitBtn').addEventListener('click', submit);
  $('deleteBtn').addEventListener('click', backspace);
  $('hintBtn').addEventListener('click', showHint);

  const soundBtn = $('soundBtn');
  const renderSound = () => {
    soundBtn.innerHTML = settings.sound ? SOUND_ON : SOUND_OFF;
    soundBtn.setAttribute('aria-label', settings.sound ? 'Mute' : 'Unmute');
  };
  renderSound();
  soundBtn.addEventListener('click', () => {
    settings.sound = !settings.sound;
    store.save('settings', settings);
    audio.setEnabled(settings.sound);
    if (settings.sound) audio.unlock();
    renderSound();
  });

  $('wordsDropdown').addEventListener('click', () => show('wordsModal'));
  document.querySelector('#wordsModal .close-modal').addEventListener('click', () => hide('wordsModal'));
  $('calendarBtn').addEventListener('click', () => { renderCalendarList(); show('calendarModal'); });
  $('closeCalendarModal').addEventListener('click', () => hide('calendarModal'));
  window.addEventListener('click', (e) => {
    if (e.target.classList?.contains('modal') && e.target.id !== 'victoryModal' && e.target.id !== 'totalVictoryModal') {
      if (e.target.id === 'helpModal') closeHelp();
      else e.target.style.display = 'none';
    }
  });

  $('keepPlayingBtn').addEventListener('click', () => hide('victoryModal'));
  $('victoryOtherPuzzleBtn').addEventListener('click', () => { hide('victoryModal'); renderCalendarList(); show('calendarModal'); });
  $('restartBtn').addEventListener('click', () => {
    hide('totalVictoryModal');
    platform.replay(state.day);
    loadPuzzle(state.day, { fresh: true });
  });
  $('totalVictoryOtherPuzzleBtn').addEventListener('click', () => { hide('totalVictoryModal'); renderCalendarList(); show('calendarModal'); });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (titleOpen()) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startGame(); }
      return;
    }
    if (anyModalOpen()) {
      if (e.key === 'Escape') {
        if ($('helpModal').style.display === 'flex') closeHelp();
        document.querySelectorAll('.modal').forEach((m) => { m.style.display = 'none'; });
      }
      return;
    }
    const k = e.key.toUpperCase();
    if (DEBUG && /^[A-Z]$/.test(k)) {
      // Cheat codes, only with ?debug in the URL.
      state.keyBuffer = (state.keyBuffer + k).slice(-20);
      if (state.keyBuffer.endsWith('TOTALWIN')) { checkWinConditions(false, true); state.keyBuffer = ''; }
      else if (state.keyBuffer.endsWith('WIN')) { checkWinConditions(true, false); state.keyBuffer = ''; }
    }
    if (k === 'ENTER') { e.preventDefault(); submit(); return; }
    if (k === 'BACKSPACE' || k === 'DELETE') { e.preventDefault(); backspace(); return; }
    if (k === ' ') { e.preventDefault(); shuffleLetters(); return; }
    if (state.letters.includes(k)) addLetter(k);
  });

  // Silence while hidden; pick up a new day when the player comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { audio.suspend(); return; }
    audio.resume();
    const now = dayNumber();
    if (now !== state.today) {
      const wasToday = state.day === state.today;
      state.today = now;
      if (wasToday) loadPuzzle(now);
    }
  });
}

// ---------- debug (?debug) ----------
if (DEBUG) {
  const params = new URLSearchParams(location.search);
  if (params.has('day')) state.today = Number(params.get('day'));
  window.sk = {
    state,
    words: () => state.puzzle.words,
    solve(n = 5) {
      const left = state.puzzle.words.filter((w) => !state.found.has(w)).slice(0, n);
      for (const w of left) { state.inputBlocked = false; state.current = w; submit(); }
      state.inputBlocked = false;
    },
    solveAll() { this.solve(1000); },
    reset() { loadPuzzle(state.day, { fresh: true }); },
    day: (n) => loadPuzzle(n),
  };
}

fx.initFx($('bgCanvas'), $('keyboard'));
wire();
const challengeDay = readIncomingChallenge();
loadPuzzle(challengeDay ?? state.today);
applyIncomingChallenge();
renderTitle();
if (DEBUG && new URLSearchParams(location.search).has('play')) {
  $('titleScreen').classList.add('gone');
  document.body.classList.remove('title');
  afterTitle();
}
