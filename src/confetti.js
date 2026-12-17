// Lightweight confetti burst on a full-screen canvas.
const COLORS = ['#ff5d5d', '#ff9f43', '#ffc93c', '#2ecc8f', '#22b8cf', '#5b7cff', '#a66cff'];

export function confetti(canvas, { count = 140, origin = { x: 0.5, y: 0.35 } } = {}) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = (canvas.width = window.innerWidth * dpr);
  const h = (canvas.height = window.innerHeight * dpr);
  const ctx = canvas.getContext('2d');
  const parts = Array.from({ length: count }, () => {
    const a = Math.random() * Math.PI * 2;
    const v = (4 + Math.random() * 9) * dpr;
    return {
      x: origin.x * w,
      y: origin.y * h,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 6 * dpr,
      s: (5 + Math.random() * 6) * dpr,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      c: COLORS[(Math.random() * COLORS.length) | 0],
      life: 0,
    };
  });
  let frame = 0;
  function tick() {
    ctx.clearRect(0, 0, w, h);
    let alive = 0;
    for (const p of parts) {
      p.vy += 0.28 * dpr;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      if (p.y < h + 20) alive++;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
    if (alive && frame++ < 400) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, w, h);
  }
  requestAnimationFrame(tick);
}
