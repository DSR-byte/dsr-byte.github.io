// Scroll-driven scenes: each .scene scrubs through its pre-rendered frames.
{
  const FRAMES = { tall: { 5: 48 }, wide: {} };
  const ARM_TOP = .23; // where the arm's highest point sits in the portrait renders
  const count = (kind, set) => FRAMES[kind][set] || 28;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const wide = matchMedia('(min-aspect-ratio: 9/10)');
  const clamp = v => Math.max(0, Math.min(1, v));

  const scenes = [...document.querySelectorAll('.scene')].map(el => {
    const canvas = el.querySelector('canvas');
    return { el, set: +el.dataset.set, canvas, ctx: canvas.getContext('2d'), caps: [...el.querySelectorAll('.cap')],
      frames: [], cur: 0, shown: -1, running: false, near: false, run: 0 };
  });

  // Load every 6th frame first so scrubbing works early, then fill the gaps.
  function load(s) {
    const kind = wide.matches ? 'wide' : 'tall', n = count(kind, s.set), run = ++s.run;
    s.n = n; s.frames = []; s.shown = -1; s.cur = progress(s) * (n - 1);
    const queue = [...Array(n).keys()].sort((a, b) => (a % 6 > 0) - (b % 6 > 0) || a - b);
    const next = () => {
      const i = queue.shift();
      if (i === undefined || run !== s.run) return;
      const img = new Image();
      img.onload = () => { if (run === s.run) { s.frames[i] = img; draw(s, true); } next(); };
      img.onerror = next;
      img.src = `assets/journey/${kind}/${s.set}/${String(i).padStart(2, '0')}.webp`;
    };
    for (let k = 0; k < 4; k++) next();
  }

  function progress(s) {
    const r = s.el.getBoundingClientRect(), h = s.canvas.clientHeight;
    return clamp(-r.top / (r.height - h));
  }

  function draw(s, force) {
    const want = Math.round(s.cur);
    let i = -1;
    for (let d = 0; d < s.n && i < 0; d++) i = s.frames[want - d] ? want - d : s.frames[want + d] ? want + d : -1;
    if (i < 0 || (i === s.shown && !force)) return;
    const img = s.frames[i], { width: w, height: h } = s.canvas;
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), iw = img.naturalWidth * k, ih = img.naturalHeight * k;
    const x = wide.matches ? w - iw : (w - iw) / 2;
    let y = h - ih;
    if (!wide.matches) {
      // On short or broad portrait screens, slide the scene down so the arm clears the caption.
      const text = Math.max(...s.caps.map(c => c.offsetTop + c.offsetHeight)) * h / s.canvas.clientHeight;
      y += Math.max(0, text + h * .015 - (y + ih * ARM_TOP));
      if (y > 0) s.ctx.drawImage(img, 0, 0, img.naturalWidth, 1, x, 0, iw, y + 1);
    }
    s.ctx.drawImage(img, x, y, iw, ih);
    s.shown = i;
  }

  function step(s) {
    const p = progress(s), caps = s.caps.length, on = Math.min(caps - 1, Math.floor(p * caps));
    s.caps.forEach((c, i) => c.classList.toggle('on', i === on));
    // Reduced motion: one still per caption instead of continuous movement.
    const goal = (still.matches ? (on + 1) / caps : p) * (s.n - 1);
    s.cur = still.matches ? goal : s.cur + (goal - s.cur) * .22;
    if (Math.abs(goal - s.cur) < .05) s.cur = goal;
    draw(s);
    s.running = s.cur !== goal;
    if (s.running) requestAnimationFrame(() => step(s));
  }
  const kick = s => { if (s.near && !s.running) { s.running = true; requestAnimationFrame(() => step(s)); } };

  function size(s) {
    const d = Math.min(devicePixelRatio || 1, 2);
    s.canvas.width = s.canvas.clientWidth * d; s.canvas.height = s.canvas.clientHeight * d;
    if (s.near) { draw(s, true); kick(s); }
  }

  const seen = new IntersectionObserver(entries => entries.forEach(e => {
    const s = scenes.find(x => x.el === e.target);
    s.near = e.isIntersecting;
    if (s.near) { if (!s.run) load(s); kick(s); }
  }), { rootMargin: '150% 0px' });
  const sizes = new ResizeObserver(entries => entries.forEach(e => size(scenes.find(s => s.canvas === e.target))));
  scenes.forEach(s => { s.caps[0].classList.add('on'); seen.observe(s.el); sizes.observe(s.canvas); });

  const links = [...document.querySelectorAll('.top nav a')];
  addEventListener('scroll', () => {
    scenes.forEach(kick);
    const here = scenes.filter(s => s.el.getBoundingClientRect().top < innerHeight / 2).pop();
    links.forEach(a => a.hash === '#' + here?.el.id ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  }, { passive: true });
  wide.addEventListener('change', () => scenes.forEach(s => s.run && load(s)));
}
