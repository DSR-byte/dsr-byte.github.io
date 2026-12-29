// One continuous, pre-rendered camera move, scrubbed by scroll. Shot time runs from 0 to 118.
{
  // Rendered stretches of the shot: [from, to, frames]. Must match the files in assets/shot.
  const PARTS = [[0, 9, 28], [9, 20, 20], [20, 45, 44], [45, 55, 28], [55, 64, 24], [64, 84, 68], [84, 88, 14], [88, 94.5, 18], [94.5, 105, 26], [105, 118, 44]];
  // How long each stretch takes, in seconds of travel: [length, shot time reached].
  const PLAN = [[2, 20], [1.7, 45], [1, 55], [1, 64], [4.6, 84], [.5, 88], [.9, 94.5], [1.3, 105], [3.3, 118]];
  // When each hallway memory is the one in view.
  const MEMORIES = [[65.6, 68.2], [68.2, 71], [71, 73.9], [73.9, 76.9], [76.9, 79.8], [79.8, 82.6]];
  // Where the shelf items sit in the frame at the shelf stop: [x, top, bottom], as fractions.
  const SHELF = {
    tall: [[.209, .465, .529], [.402, .465, .529], [.598, .465, .529], [.791, .465, .529]],
    wide: [[.327, .422, .563], [.442, .422, .563], [.558, .422, .563], [.673, .422, .563]],
  };
  const SHELF_TIME = 105, CLIP = 24, END = 118;
  // One scroll goes from one stop to the next: title, entrance, each hallway memory, lab door, lab, shelf, arm. The end card follows.
  const STOPS = [0, 55, ...MEMORIES.map(m => (m[0] + m[1]) / 2), 88, 97, SHELF_TIME, END];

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

  /* ---- scroll position to shot time ----
     Every stop is one screen of scrolling after the last, so stop n sits at n screens. */
  shot.style.height = STOPS.length * 100 + 'vh';
  const convert = (v, from, to) => {
    let a = [0, 0], b = a;
    for (const [len, t] of PLAN) { a = b; b = [a[0] + len, t]; if (v <= b[from]) break; }
    return a[to] + (b[to] - a[to]) * clamp((v - a[from]) / (b[from] - a[from]));
  };
  const travel = STOPS.map(t => convert(t, 1, 0));
  const timeAt = n => {
    const i = clamp(Math.floor(n), 0, STOPS.length - 2);
    return convert(travel[i] + (travel[i + 1] - travel[i]) * clamp(n - i), 0, 1);
  };
  $('#shelf').style.top = STOPS.indexOf(SHELF_TIME) * 100 + 'vh';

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
    const r = shot.getBoundingClientRect(), t = timeAt(-r.top / stage.clientHeight);
    // Reduced motion: jump between stops instead of moving the camera.
    const goal = frameAt(still.matches ? STOPS.filter(s => s <= t + 3).pop() : t);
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

  /* ---- one scroll, one stop ---- */
  const CARD = STOPS.length; // the end card comes after the last stop
  const screen = () => stage.clientHeight || innerHeight;
  const here = () => scrollY / screen();
  const jump = y => scrollTo({ top: y, behavior: 'instant' });
  let flying = false, stop = 0;
  function go(n) {
    n = clamp(n, 0, CARD);
    if (flying) return;
    const from = scrollY, to = n * screen(), i = Math.min(stop, n), near = Math.abs(n - stop) === 1;
    stop = n;
    if (Math.abs(to - from) < 1) return;
    if (still.matches || !near) {
      // No flight to wait for, so pause briefly instead: one spin of the wheel is still one stop.
      flying = true; setTimeout(() => { flying = false; }, 600);
      return jump(to);
    }
    const ms = 1000 * (i + 1 < CARD ? Math.max(1.1, .95 * (travel[i + 1] - travel[i])) : .9), t0 = performance.now();
    flying = true;
    const tick = t => {
      const k = clamp((t - t0) / ms);
      jump(from + (stop * screen() - from) * (k < .5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2));
      if (k < 1) requestAnimationFrame(tick); else flying = false;
    };
    requestAnimationFrame(tick);
  }
  // On the end card the page scrolls normally if the card is taller than the screen.
  const free = down => stop === CARD && (down || here() > CARD + .01);
  const idle = () => ready && !held && !flying;

  // A trackpad keeps sending ever smaller events after the fingers lift. Those must not count as another scroll.
  let wheelAt = 0, wheelSize = 0, wheelSum = 0;
  addEventListener('wheel', e => {
    if (e.ctrlKey || held || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const down = e.deltaY > 0;
    if (ready && !flying && free(down)) return;
    e.preventDefault();
    const size = Math.abs(e.deltaY) * (e.deltaMode ? 30 : 1), gap = e.timeStamp - wheelAt;
    const fresh = gap > 180 || size > wheelSize * 1.4 + 4 || (size === wheelSize && size >= 50);
    if (gap > 180 || Math.sign(wheelSum) !== Math.sign(e.deltaY)) wheelSum = 0;
    wheelAt = e.timeStamp; wheelSize = size;
    if (!idle()) { wheelSum = 0; return; }
    if (!fresh && !wheelSum) return;
    wheelSum += e.deltaY < 0 ? -size : size;
    if (Math.abs(wheelSum) >= 12) { wheelSum = 0; go(stop + (down ? 1 : -1)); }
  }, { passive: false });

  let touch = null;
  addEventListener('touchstart', e => { touch = e.touches.length === 1 && !held ? { y: e.touches[0].clientY } : null; }, { passive: true });
  addEventListener('touchmove', e => {
    if (!touch || held || e.touches.length > 1 || !e.cancelable) return;
    const dy = touch.y - e.touches[0].clientY;
    if (touch.free ??= ready && !flying && free(dy > 0)) return;
    e.preventDefault();
    if (!touch.used && Math.abs(dy) > 24 && idle()) { touch.used = true; go(stop + (dy > 0 ? 1 : -1)); }
  }, { passive: false });

  addEventListener('keydown', e => {
    if (held || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === ' ' && e.target.closest?.('a, button')) return;
    const by = { ArrowDown: 1, PageDown: 1, ' ': e.shiftKey ? -1 : 1, ArrowUp: -1, PageUp: -1, Home: -CARD, End: CARD }[e.key];
    if (!by || (idle() && free(by > 0) && Math.abs(by) === 1)) return;
    e.preventDefault();
    if (idle() && !e.repeat) go(stop + by);
  });

  // The scrollbar, a skip link or a reload can land between stops: finish at the closest one.
  let landing;
  addEventListener('scroll', () => {
    clearTimeout(landing);
    if (!flying) landing = setTimeout(() => {
      if (flying || held) return;
      stop = clamp(Math.round(here()), 0, CARD);
      if (here() < CARD) { const to = stop * screen(); if (Math.abs(scrollY - to) > 1) scrollTo({ top: to, behavior: still.matches ? 'instant' : 'smooth' }); }
    }, 160);
  }, { passive: true });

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
  let sized = false;
  new ResizeObserver(() => {
    const d = Math.min(devicePixelRatio || 1, 2);
    canvas.width = canvas.clientWidth * d; canvas.height = canvas.clientHeight * d;
    shown = null; redraw(); kick();
    // Turning a phone or resizing a window changes the length of the page: stay at the same stop.
    if (sized && !flying && stop < CARD) jump(stop * screen());
    sized = true;
  }).observe(canvas);
  wide.addEventListener('change', () => { shown = null; load(); kick(); });
  addEventListener('scroll', kick, { passive: true });
}
