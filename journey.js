// One continuous, pre-rendered camera move, scrubbed by scroll. Shot time runs from 0 to 118.
{
  // Rendered stretches of the shot: [from, to, frames]. Must match the files in assets/shot.
  const PARTS = [[0, 9, 28], [9, 20, 20], [20, 45, 44], [45, 55, 28], [55, 64, 24], [64, 84, 68], [84, 88, 14], [88, 94.5, 18], [94.5, 105, 26], [105, 118, 44]];
  // Scroll plan: [screens of scrolling, shot time reached]. A repeated time is a pause.
  const PLAN = [[.15, 0], [2, 20], [1.7, 45], [1, 55], [.8, 55], [1, 64], [4.6, 84], [.5, 88], [.8, 88], [.9, 94.5], [1.3, 105], [1.2, 105], [2.4, 118], [.35, 118]];
  // When each hallway memory is the one in view.
  const MEMORIES = [[65.6, 68.2], [68.2, 71], [71, 73.9], [73.9, 76.9], [76.9, 79.8], [79.8, 82.6]];
  // Where the shelf items sit in the frame at the shelf stop: [x, top, bottom], as fractions.
  const SHELF = {
    tall: [[.209, .465, .529], [.402, .465, .529], [.598, .465, .529], [.791, .465, .529]],
    wide: [[.327, .422, .563], [.442, .422, .563], [.558, .422, .563], [.673, .422, .563]],
  };
  const SHELF_TIME = 105, CLIP = 24, END = 118;

  const $ = s => document.querySelector(s);
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const pad = (n, w) => String(n).padStart(w, '0');
  const wide = matchMedia('(min-aspect-ratio: 9/10)'), still = matchMedia('(prefers-reduced-motion: reduce)');
  const shot = $('#shot'), stage = $('.stage'), canvas = $('.stage canvas'), ctx = canvas.getContext('2d');
  const picks = $('.picks'), panel = $('#panel'), hint = $('.hint');

  const times = [0];
  for (const [a, b, n] of PARTS) for (let k = 1; k <= n; k++) times.push(a + (b - a) * k / n);
  const LAST = times.length - 1;
  const frameAt = t => {
    let i = times.findIndex(x => x >= t);
    if (i < 0) return LAST;
    return i && times[i] > t ? i - 1 + (t - times[i - 1]) / (times[i] - times[i - 1]) : i;
  };

  const caps = [...document.querySelectorAll('.cap')].map(el => {
    const v = el.dataset.t, [a, b] = v.startsWith('mem') ? MEMORIES[+v.slice(3)] : v.split(' ').map(Number);
    return { el, a, b };
  });

  /* ---- scroll position to shot time ---- */
  const total = PLAN.reduce((s, p) => s + p[0], 0);
  shot.style.height = (total + 1) * 100 + 'vh';
  function timeAt(p) {
    let s = p * total, from = 0;
    for (const [len, to] of PLAN) {
      if (s <= len) return from + (to - from) * s / len;
      s -= len; from = to;
    }
    return END;
  }
  let shelfStart = 0;
  for (const [len, to] of PLAN) { shelfStart += len; if (to === SHELF_TIME) break; }
  $('#shelf').style.top = (shelfStart + .4) * 100 + 'vh';
  $('#shelf').style.scrollMarginTop = 0;

  /* ---- frames ---- */
  let kind, frames, clips, run = 0;
  // One dropped connection must not leave a hole, so failed files are asked for again.
  const get = (src, list, i, job, tries = 0) => new Promise(done => {
    const img = new Image();
    img.onload = () => { if (job === run) { list[i] = img; redraw(); } done(); };
    img.onerror = () => tries < 4 && job === run
      ? setTimeout(() => get(src, list, i, job, tries + 1).then(done), [500, 2000, 5000, 10000][tries])
      : done();
    img.src = src;
  });

  /* ---- loading ----
     Scrolling is held until every frame of the tour has arrived. On a very slow or broken connection it opens
     after 45 seconds, as soon as a quarter of the frames are in, so nobody gets stuck. */
  const root = document.documentElement, bar = $('.loading-bar');
  let ready = false;
  const open = () => {
    if (ready) return;
    ready = true; root.classList.remove('loading'); kick();
    for (let k = 0; k < 4; k++) loadClip(k);
  };
  const hold = () => {
    // Someone who reloads at the end card has nothing to wait for.
    if (scrollY > shot.offsetHeight - innerHeight / 2) { ready = true; root.classList.remove('loading'); }
  };
  const progress = (done, all) => {
    const pct = Math.floor(done / all * 100);
    bar.style.setProperty('--p', done / all); bar.setAttribute('aria-valuenow', pct);
    bar.querySelector('b').textContent = pct + '%';
  };

  // Coarse frames load first so any scroll speed shows something, then the gaps fill in, nearest first.
  function load() {
    kind = wide.matches ? 'wide' : 'tall'; frames = []; clips = [[], [], [], []];
    const job = ++run, rank = i => i % 16 ? i % 4 ? i % 2 ? 3 : 2 : 1 : 0;
    // On a data saver connection, skip the in-between frames.
    const left = times.map((_, i) => i).filter(i => !navigator.connection?.saveData || i % 2 === 0);
    const all = left.length, began = performance.now();
    let done = 0;
    const next = async () => {
      while (left.length && job === run) {
        let best = 0, score = Infinity;
        left.forEach((i, k) => { const s = rank(i) * 60 + Math.abs(i - cur); if (s < score) { score = s; best = k; } });
        const i = left.splice(best, 1)[0];
        await get(`assets/shot/${kind}/${pad(i, 3)}.webp`, frames, i, job);
        if (job !== run) return;
        progress(++done, all);
        if (performance.now() - began > 45000 && done >= all / 4) open();
      }
    };
    Promise.all(Array.from({ length: 8 }, next)).then(() => { if (job === run) open(); });
  }
  const loadClip = i => {
    if (clips[i].asked) return clips[i].asked;
    const list = clips[i], job = run;
    return list.asked = Promise.all([...Array(CLIP).keys()].map(k => get(`assets/shot/${kind}/item${i}/${pad(k + 1, 2)}.webp`, list, k + 1, job)));
  };
  const nearest = (list, want, n) => {
    for (let d = 0; d <= n; d++) { if (list[want - d]) return list[want - d]; if (list[want + d]) return list[want + d]; }
  };

  let cur = 0, now = 0, heading = 1, resting = true, held = null, shown, box = { x: 0, y: 0, w: 0, h: 0 };
  function redraw() {
    let img;
    if (held && held.at > .01) img = nearest(clips[held.item], Math.max(1, Math.round(held.at * CLIP)), CLIP);
    // Odd frames are interpolated in-betweens, so a still view always rests on a fully rendered (even) one.
    img ||= nearest(frames, resting ? Math.round(cur / 2) * 2 : Math.round(cur), LAST);
    if (!img || img === shown) return;
    const { width: w, height: h } = canvas, k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const iw = img.naturalWidth * k, ih = img.naturalHeight * k;
    const x = (w - iw) / 2, y = (h - ih) / 2, d = w / (canvas.clientWidth || 1);
    ctx.drawImage(img, x, y, iw, ih);
    shown = img;
    // Have the next few frames decoded before they are needed.
    if (img === frames[Math.round(cur)]) for (let d = 1; d <= 4; d++) frames[Math.round(cur) + d * heading]?.decode().catch(() => {});
    if (box.w !== iw / d || box.x !== x / d || box.y !== y / d) { box = { x: x / d, y: y / d, w: iw / d, h: ih / d }; placePicks(); }
  }

  /* ---- scrubbing ---- */
  let running = false;
  function step() {
    const r = shot.getBoundingClientRect(), t = timeAt(clamp(-r.top / (r.height - stage.clientHeight)));
    // Reduced motion: jump between stops instead of moving the camera.
    const stops = [0, 55, ...MEMORIES.map(m => (m[0] + m[1]) / 2), 88, SHELF_TIME, END];
    const goal = frameAt(still.matches ? stops.filter(s => s <= t + 3).pop() : t);
    if (goal !== cur) heading = goal > cur ? 1 : -1;
    cur = still.matches ? goal : cur + (goal - cur) * .16;
    if (Math.abs(goal - cur) < .05) cur = goal;
    resting = cur === goal;
    const i = Math.floor(cur); now = times[i] + (cur - i) * ((times[i + 1] ?? END) - times[i]);
    redraw();
    caps.forEach(c => c.el.classList.toggle('on', !held && now >= c.a && now < c.b));
    const atShelf = !held && Math.abs(now - SHELF_TIME) < .12;
    picks.classList.toggle('on', atShelf);
    hint.classList.toggle('off', now > .4);
    if (ready && now > 92 && now < 112) for (let k = 0; k < 4; k++) loadClip(k);
    running = cur !== goal;
    if (running) requestAnimationFrame(step);
  }
  const kick = () => { if (!running) { running = true; requestAnimationFrame(step); } };

  /* ---- shelf ---- */
  function placePicks() {
    const buttons = [...picks.children], w = stage.clientWidth;
    buttons.forEach((b, i) => {
      const [x, top, bottom] = SHELF[kind][i], tall = kind === 'tall';
      // Tap area covers the item; on phones the labels take turns above and below so they don't collide.
      const up = tall && i % 2 === 1, gap = tall ? 44 : 46;
      const y0 = box.y + top * box.h - (up ? gap : 0), y1 = box.y + bottom * box.h + (up ? 0 : gap);
      b.style.left = clamp(box.x + x * box.w, 58, w - 58) + 'px';
      b.style.top = y0 + 'px'; b.style.height = y1 - y0 + 'px'; b.style.minWidth = box.w * .15 + 'px';
      b.style.alignItems = up ? 'flex-start' : 'flex-end';
    });
  }
  [...picks.children].forEach(b => { b.innerHTML = `<span>${b.textContent}</span>`; b.addEventListener('click', () => take(b)); });

  // Play the grab clip toward `to` (1 = held up, 0 = back on the shelf).
  const play = to => new Promise(done => {
    if (still.matches) { held.at = to; redraw(); return done(); }
    const from = held.at, t0 = performance.now(), ms = 1700 * Math.abs(to - from);
    const tick = t => {
      const k = clamp((t - t0) / ms); held.at = from + (to - from) * k; redraw();
      k < 1 ? requestAnimationFrame(tick) : done();
    };
    requestAnimationFrame(tick);
  });

  async function take(button) {
    if (held) return;
    const story = document.getElementById(button.dataset.story);
    held = { item: +button.dataset.item, at: 0, button };
    document.documentElement.classList.add('held');
    kick();
    $('#panel-title').textContent = story.querySelector('h3').textContent;
    $('#panel .body').replaceChildren(story.querySelector('.meta').cloneNode(true), story.querySelector('.story').cloneNode(true));
    // Don't keep a slow connection waiting: the story opens even if the clip is still loading.
    await Promise.race([loadClip(held.item), new Promise(r => setTimeout(r, 2500))]);
    await play(1);
    document.documentElement.classList.add('reading');
    panel.showModal(); panel.scrollTop = 0;
  }
  panel.addEventListener('close', async () => {
    document.documentElement.classList.remove('reading');
    await play(0);
    const { button } = held; held = null;
    document.documentElement.classList.remove('held');
    shown = null; redraw(); step(); button.focus({ preventScroll: true });
  });
  $('#panel .close').addEventListener('click', () => panel.close());
  panel.addEventListener('click', e => { if (e.target === panel && !inside(e)) panel.close(); });
  const inside = e => { const r = panel.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };

  /* ---- start ---- */
  hold(); load();
  new ResizeObserver(() => {
    const d = Math.min(devicePixelRatio || 1, 2);
    canvas.width = canvas.clientWidth * d; canvas.height = canvas.clientHeight * d;
    shown = null; redraw(); kick();
  }).observe(canvas);
  wide.addEventListener('change', () => { shown = null; load(); kick(); });
  addEventListener('scroll', kick, { passive: true });
}
