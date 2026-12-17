// Living background + "sound waves".
// The original's concentric rings now radiate from the piano and drift outward slowly.
// Every note sends a soft ripple across the screen; UI elements bob gently as the
// wave front passes them. The background warms from cool gray to cream as the player ranks up.

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const COOL = { top: [224, 231, 234], bottom: [208, 218, 222] };
const WARM = { top: [244, 238, 224], bottom: [234, 222, 196] };

const SPACING = 100; // ring period (px), like the original CSS pattern
const BAND = 50;     // white band width
const DRIFT = 7;     // px per second the rings travel outward

// Elements that ride the waves (never the keys: they have their own press motion).
const WAVE_SELECTOR = [
  '.level-label', '.progress-dot-wrapper', '.icon-btn', '.current', '.tip span',
  '.control-btn', '.found-words-btn', '.quests .title', '.quest',
].join(',');

let canvas, ctx, dpr = 1, W = 0, H = 0;
let anchorEl = null;
let center = { x: 0, y: 0 };
let tint = 0, tintTarget = 0;
const ripples = [];
let targets = [];
let dirty = true;
let wasMoving = false;

export function initFx(canvasEl, anchor) {
  canvas = canvasEl;
  ctx = canvas.getContext('2d');
  anchorEl = anchor;
  resize();
  window.addEventListener('resize', () => { resize(); dirty = true; });
  requestAnimationFrame(frame);
}

/** Call after the DOM layout changes (re-render, modal closes...). */
export function markDirty() { dirty = true; }

/** 0 = cool gray (start) … 1 = warm cream (top rank). Eased over a couple of seconds. */
export function setTint(f, instant = false) {
  tintTarget = Math.max(0, Math.min(1, f));
  if (instant) tint = tintTarget;
}

/**
 * Sends a ripple. x/y in CSS px.
 * color: [r,g,b]; alpha: ring strength; amp: how far (px) UI elements bob;
 * speed: px/s; life: seconds.
 */
export function ripple(x, y, { color = [255, 255, 255], alpha = 0.35, amp = 2.5, speed = 520, life = 1.6, width = 34 } = {}) {
  if (reduced) return;
  ripples.push({ x, y, t0: performance.now() / 1000, color, alpha, amp, speed, life, width });
  if (ripples.length > 24) ripples.shift();
}

export function rippleFrom(el, opts) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  ripple(r.left + r.width / 2, r.top + r.height / 2, opts);
}

// ---------- internals ----------
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
}

function measure() {
  dirty = false;
  if (anchorEl) {
    const r = anchorEl.getBoundingClientRect();
    if (r.width) center = { x: r.left + r.width / 2, y: r.top + r.height * 0.35 };
  }
  targets = [...document.querySelectorAll(WAVE_SELECTOR)].map((el) => {
    const r = el.getBoundingClientRect();
    const dy = el._waveDy || 0; // undo our own offset
    return { el, x: r.left + r.width / 2, y: r.top + r.height / 2 + dy, visible: r.width > 0 };
  }).filter((t) => t.visible);
}

const mix = (a, b, f) => a.map((v, i) => Math.round(v + (b[i] - v) * f));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function frame() {
  requestAnimationFrame(frame); // schedule first: one bad frame must never stop the loop
  // performance.now(), not the rAF timestamp: ripples are stamped with it too.
  const t = performance.now() / 1000;
  if (dirty) measure();
  tint += (tintTarget - tint) * 0.03;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Background gradient (cool → warm with rank).
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, rgb(mix(COOL.top, WARM.top, tint)));
  g.addColorStop(1, rgb(mix(COOL.bottom, WARM.bottom, tint)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Concentric rings around the piano, drifting outward like sound.
  const { x: cx, y: cy } = center;
  const maxR = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) + SPACING;
  const drift = reduced ? 0 : (t * DRIFT) % SPACING;
  ctx.lineWidth = BAND;
  ctx.strokeStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath();
  for (let r = BAND * 1.5 + drift; r < maxR; r += SPACING) {
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  }
  ctx.stroke();

  // Ripples.
  for (let i = ripples.length - 1; i >= 0; i--) {
    const rp = ripples[i];
    const age = Math.max(0, t - rp.t0);
    if (age > rp.life) { ripples.splice(i, 1); continue; }
    const k = 1 - age / rp.life;
    const r = rp.speed * age;
    const a = rp.alpha * k * k;
    const inner = Math.max(0, r - rp.width);
    const grad = ctx.createRadialGradient(rp.x, rp.y, inner, rp.x, rp.y, r + rp.width);
    grad.addColorStop(0, rgb(rp.color, 0));
    grad.addColorStop(Math.min(1, Math.max(0, (r - inner) / (r + rp.width - inner || 1))), rgb(rp.color, a));
    grad.addColorStop(1, rgb(rp.color, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, r + rp.width, 0, Math.PI * 2);
    ctx.fill();
  }

  // UI elements bob as wave fronts pass under them.
  if (ripples.length) {
    for (const tg of targets) {
      let dy = 0;
      for (const rp of ripples) {
        const age = Math.max(0, t - rp.t0);
        const k = Math.max(0, 1 - age / rp.life);
        const front = rp.speed * age;
        const d = Math.hypot(tg.x - rp.x, tg.y - rp.y);
        const x = (d - front) / 55;
        dy += rp.amp * k * Math.exp(-x * x);
      }
      dy = Math.min(dy, 9);
      if (Math.abs(dy - (tg.el._waveDy || 0)) > 0.05) {
        tg.el._waveDy = dy;
        tg.el.style.translate = dy > 0.05 ? `0 ${(-dy).toFixed(2)}px` : '';
      }
    }
    wasMoving = true;
  } else if (wasMoving) {
    for (const tg of targets) { tg.el._waveDy = 0; tg.el.style.translate = ''; }
    wasMoving = false;
  }
}
