// One continuous, pre-rendered camera move that follows the scroll. Shot time runs from 0 to 118.
{
  // How long each stretch takes, in seconds of travel: [length, shot time reached].
  const PLAN = [[2, 20], [1.7, 45], [1, 55], [1, 64], [4.6, 84], [.5, 88], [.9, 94.5], [1.3, 105], [3.3, 118]];
  // When each hallway memory is the one in view.
  const MEMORIES = [[65.6, 68.2], [68.2, 71], [71, 73.9], [73.9, 76.9], [76.9, 79.8], [79.8, 82.6]];
  // Where the shelf items sit in the frame at the shelf stop: [x, top, bottom], as fractions.
  const SHELF = {
    tall: [[.209, .465, .529], [.402, .465, .529], [.598, .465, .529], [.791, .465, .529]],
    wide: [[.327, .422, .563], [.442, .422, .563], [.558, .422, .563], [.673, .422, .563]],
  };
  const SHELF_TIME = 105, END = 118;
  // The views the camera eases past: title, entrance, each hallway memory, lab door, lab, shelf, arm. The end card follows.
  const STOPS = [0, 55, ...MEMORIES.map(m => (m[0] + m[1]) / 2), 88, 97, SHELF_TIME, END];

  /* The film, as laid out in every file under assets/tour: STEPS[n] frames take the camera from stop n to the next one,
     then come GRAB frames for each shelf item. Going backward shows the same frames in reverse.
     Every GROUP frames start fresh, so any frame is at most a few quick decodes away. */
  const FPS = 30, STEPS = [107, 60, 54, 48, 48, 48, 48, 54, 54, 48, 102], GRAB = 42, GROUP = 8;
  const AT = [0]; STEPS.forEach((n, i) => AT.push(AT[i] + n));
  const FRAMES = AT.at(-1) + 1;
  // Scrolling, in screens: for each frame of the film, and extra room to look around at a stop.
  const PER_FRAME = STEPS.map((_, n) => n ? .015 : .022), REST = { 0: .04, 1: .25, 10: .8, 11: .35 };

  const $ = s => document.querySelector(s);
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const wide = matchMedia('(min-aspect-ratio: 9/10)'), still = matchMedia('(prefers-reduced-motion: reduce)');
  const shot = $('#shot'), stage = $('.stage'), canvas = $('.stage canvas'), film = $('.stage video'), poster = $('.poster');
  const picks = $('.picks'), panel = $('#panel'), hint = $('.hint');

  const caps = [...document.querySelectorAll('.cap')].map(el => {
    const v = el.dataset.t, [a, b] = v.startsWith('mem') ? MEMORIES[+v.slice(3)] : v.split(' ').map(Number);
    return { el, a, b };
  });

  /* ---- scroll position to film frame and shot time ---- */
  const convert = (v, from, to) => {
    let a = [0, 0], b = a;
    for (const [len, t] of PLAN) { a = b; b = [a[0] + len, t]; if (v <= b[from]) break; }
    return a[to] + (b[to] - a[to]) * clamp((v - a[from]) / (b[from] - a[from]));
  };
  const travel = STOPS.map(t => convert(t, 1, 0));
  // How the camera eased between two stops when it was filmed: share of the way covered after share p of the frames.
  const filmed = (p, i) => i ? .35 * p ** 3 * (p * (6 * p - 15) + 10) + .65 * p * p * (3 - 2 * p) : p < .5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2;
  const unfilmed = (k, i) => { let a = 0, b = 1; for (let n = 0; n < 18; n++) { const m = (a + b) / 2; filmed(m, i) < k ? a = m : b = m; } return (a + b) / 2; };
  // Where each stop begins and ends, in screens from the top.
  const spans = []; let length = 0;
  STOPS.forEach((_, n) => { spans.push([length, length += REST[n] || 0]); length += (STEPS[n] || 0) * (PER_FRAME[n] || 0); });
  function place(y) {
    let n = spans.findLastIndex(s => y >= s[0]); if (n < 0) n = 0;
    if (y <= spans[n][1] || n === STOPS.length - 1) return { frame: AT[n], time: STOPS[n] };
    const u = (y - spans[n][1]) / (spans[n + 1][0] - spans[n][1]);
    // The camera slows down at each stop but never halts on the way: half steady travel, half the filmed easing.
    const k = (u + filmed(u, n)) / 2;
    return { frame: AT[n] + STEPS[n] * unfilmed(k, n), time: convert(travel[n] + (travel[n + 1] - travel[n]) * k, 0, 1) };
  }
  shot.style.height = (length + 1) * 100 + 'vh';
  $('#shelf').style.top = spans[STOPS.indexOf(SHELF_TIME)].reduce((a, b) => a + b) * 50 + 'vh';

  /* ---- loading ----
     Scrolling is held until the whole film has arrived. Browsers get the smallest format they play well. If the
     connection would need more than 45 seconds, the light version is fetched instead. If no film can load or play,
     the tour still works as twelve still pictures. */
  const root = document.documentElement, bar = $('.loading-bar');
  let kind, player = null, ready = false, run = 0;
  const open = () => { ready = true; root.classList.remove('loading'); };
  const progress = part => {
    const pct = Math.floor(part * 100);
    bar.style.setProperty('--p', part); bar.setAttribute('aria-valuenow', pct);
    bar.querySelector('b').textContent = pct + '%';
  };
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const mime = info => `video/mp4; codecs="${info.codec}"`;
  const smooth = async info => {
    if (!film.canPlayType(mime(info))) return false;
    try {
      const able = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: { contentType: mime(info), width: info.width, height: info.height, bitrate: 6e6, framerate: FPS } });
      return able.supported && able.smooth;
    } catch { return true; }
  };
  async function fetchFilm(name, info, job, light) {
    const began = performance.now(), stop = new AbortController(), all = info.start + info.sizes.reduce((a, b) => a + b, 0);
    const answer = await fetch(`assets/tour/${kind}-scroll-${name}.mp4`, { signal: stop.signal });
    if (!answer.ok) throw Error(answer.status);
    const bytes = new Uint8Array(all), reader = answer.body.getReader();
    for (let got = 0; ;) {
      const { done, value } = await reader.read();
      if (job !== run) { stop.abort(); return; }
      if (done) { if (got < all) throw Error('cut short'); return bytes; }
      bytes.set(value.subarray(0, all - got), got); got += value.length; progress(Math.min(.99, got / all));
      const spent = performance.now() - began;
      if (light && spent > 4000 && spent / got * all > 45000) { stop.abort(); throw 'slow'; }
    }
  }
  async function load() {
    kind = wide.matches ? 'wide' : 'tall';
    const job = ++run; player?.stop(); player = null; stage.classList.remove('film', 'seek'); render();
    let films, names = [];
    for (let tries = 0; !films && tries < 3 && job === run; tries++) {
      if (tries) await wait(300 * 3 ** tries);
      try { const answer = await fetch('assets/tour/films.json'); if (answer.ok) films = await answer.json(); } catch {}
    }
    if (films) {
      if (!navigator.connection?.saveData) for (const name of ['av1', 'hevc', 'h264']) if (films[`${kind}-${name}`] && await smooth(films[`${kind}-${name}`])) names.push(name);
      names.push('light');
    }
    for (let n = 0, tries = 0; n < names.length && job === run;) {
      const info = films[`${kind}-${names[n]}`];
      try {
        const bytes = await fetchFilm(names[n], info, job, names[n] !== 'light');
        if (job !== run) return;
        // Drawing frames one by one is smoothest. Browsers that can't do that move a video to the right frame instead.
        const made = await decoding(info, bytes).catch(() => seeking(info, bytes));
        if (job !== run) return made.stop();
        player = made; progress(1); render(); return open();
      } catch (why) {
        if (job !== run) return;
        // One dropped connection must not end the tour, so ask again before giving up on a file.
        if (why === 'slow') n = names.length - 1;
        else if (why.message === 'cannot play' || ++tries > 3) { n++; tries = 0; }
        else await wait(500 * 3 ** tries);
      }
    }
    if (job === run) open();
  }

  /* ---- showing a frame ----
     A player has show(frame, direction, frames per millisecond), which draws it as soon as it can, and has(frame). */
  async function decoding(info, bytes) {
    if (!window.VideoDecoder) throw Error('no decoder');
    const setup = { codec: info.codec, codedWidth: info.width, codedHeight: info.height };
    if (info.desc) setup.description = Uint8Array.from(atob(info.desc), c => c.charCodeAt(0));
    if (!(await VideoDecoder.isConfigSupported(setup)).supported) throw Error('no decoder');
    const starts = [info.start]; info.sizes.forEach((size, i) => starts.push(starts[i] + size));
    const groups = new Map(), spare = [], ctx = canvas.getContext('2d', { alpha: false }), last = Math.ceil(info.sizes.length / GROUP) - 1;
    canvas.width = info.width; canvas.height = info.height;
    let decoder, busy = false, off = false, failed = 0, want = 0, way = 1, shown = -1, skim = false, cost = 30, backup = null;
    const sheet = () => { const c = spare.pop() || document.createElement('canvas'); if (c.width !== info.width) { c.width = info.width; c.height = info.height; } return c; };
    const begin = () => {
      decoder = new VideoDecoder({
        output: f => {
          const n = Math.round(f.timestamp * FPS / 1e6), group = groups.get(Math.floor(n / GROUP));
          if (group && !off) { const c = group[n % GROUP] || sheet(); c.getContext('2d', { alpha: false }).drawImage(f, 0, 0, info.width, info.height); group[n % GROUP] = c; }
          f.close(); paint();
        },
        error: () => {},
      });
      decoder.configure(setup);
    };
    const find = n => groups.get(Math.floor(n / GROUP))?.[n % GROUP];
    function paint() {
      if (off || shown === want) return;
      // While the right frame is on its way, show the closest one that is ready, never one past it.
      let best = shown;
      const closer = n => best < 0 || (n > best && n <= want) || (n < best && n >= want);
      for (const [g, list] of groups) list.forEach((c, i) => { if (c && closer(g * GROUP + i)) best = g * GROUP + i; });
      if (best === shown) return;
      ctx.drawImage(find(best), 0, 0); shown = best; stage.classList.add('film');
    }
    async function fill() {
      if (busy || off || backup) return;
      busy = true;
      for (;;) {
        const g = Math.floor(want / GROUP), near = [g, g + way, g - way].filter(x => x >= 0 && x <= last);
        for (const [k, list] of groups) if (!near.includes(k)) { groups.delete(k); list.forEach(c => c && spare.push(c)); }
        // Racing through the film, the first frame of each group is enough. The rest follows when it slows down.
        const quick = skim, next = (quick ? [g] : near).find(x => !groups.has(x) || (groups.get(x).part && !quick));
        if (next === undefined || off) break;
        const list = groups.get(next) || []; groups.set(next, list); list.part = quick;
        const began = performance.now();
        try {
          if (decoder?.state !== 'configured') begin();
          for (let n = next * GROUP; n < Math.min(info.sizes.length, next * GROUP + (quick ? 1 : GROUP)); n++)
            decoder.decode(new EncodedVideoChunk({ type: n % GROUP ? 'delta' : 'key', timestamp: Math.round(n * 1e6 / FPS), data: bytes.subarray(starts[n], starts[n + 1]) }));
          await decoder.flush(); failed = 0;
          if (!quick) cost += (performance.now() - began - cost) * .3;
        } catch {
          // Browsers may take the decoder away from a page in the background. Start a new one, but not forever.
          if (off) break;
          groups.delete(next); list.forEach(c => c && spare.push(c));
          if (decoder?.state !== 'closed') decoder?.close();
          if (++failed > 3) { busy = false; throw Error('cannot play'); }
          await wait(50 * failed);
        }
      }
      busy = false;
    }
    const fallBack = async () => { if (backup) return; try { backup = await seeking(info, bytes); backup.show(want); } catch { if (!off) { player = null; stage.classList.remove('film', 'seek'); render(); } } };
    const self = {
      show(n, d, speed = 0) {
        if (d) way = d;
        // Moving faster than whole groups can be decoded? Then go from first frame to first frame, never past n.
        skim = speed > .12 && speed * cost > GROUP * 1.2;
        const key = Math.min(last, Math[way > 0 ? 'floor' : 'ceil'](n / GROUP)) * GROUP;
        want = !skim ? n : shown >= 0 && (key - shown) * way < 0 && (n - shown) * way >= 0 ? shown : key;
        if (backup) return backup.show(want);
        paint(); fill().catch(fallBack);
      },
      has: n => backup ? true : !!find(n),
      stop() { off = true; backup?.stop(); if (decoder && decoder.state !== 'closed') decoder.close(); groups.clear(); spare.length = 0; },
    };
    want = frameNow();
    const tooLong = wait(8000).then(() => { throw Error('no decoder'); });
    try { await Promise.race([fill(), tooLong]); if (!find(want)) throw Error('no decoder'); } catch (why) { self.stop(); throw why; }
    tooLong.catch(() => {});
    return self;
  }
  function seeking(info, bytes) {
    return new Promise((yes, no) => {
      const src = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
      let want = frameNow(), sent = -1;
      const go = () => { if (film.seeking || sent === want) return; sent = want; film.currentTime = (want + .5) / FPS; };
      film.onseeked = () => { stage.classList.add('film', 'seek'); go(); };
      film.onerror = () => no(Error('cannot play'));
      film.onloadeddata = () => { go(); yes({ show(n) { want = n; go(); }, has: () => true, stop() { film.onseeked = film.onloadeddata = film.onerror = null; film.removeAttribute('src'); film.load(); URL.revokeObjectURL(src); } }); };
      film.src = src; film.load();
    });
  }

  /* ---- following the scroll ---- */
  const screen = () => stage.clientHeight || innerHeight;
  const here = () => clamp(scrollY / screen(), 0, length);
  let y = here(), now = 0, shownFrame = -1, held = null, moving = false, before = 0, way = 1;
  const frameNow = () => held ? held.frame : Math.round(place(y).frame);
  // Without a film, or for people who ask for less motion, show the picture of the nearest stop.
  const calm = () => !player || still.matches;
  function render(speed = 0) {
    const spot = place(y); now = spot.time;
    if (calm()) {
      const n = AT.reduce((best, f, i) => Math.abs(f - spot.frame) < Math.abs(AT[best] - spot.frame) ? i : best, 0), src = `assets/tour/${kind}-stop${n}.webp`;
      now = STOPS[n]; if (poster.getAttribute('src') !== src) poster.src = src;
      if (player) stage.classList.add('calm');
    } else {
      const frame = Math.round(spot.frame);
      if (frame !== shownFrame) way = frame > shownFrame ? 1 : -1;
      shownFrame = frame; stage.classList.remove('calm'); player.show(frame, way, speed);
    }
    caps.forEach(c => c.el.classList.toggle('on', !held && now >= c.a && now < c.b));
    picks.classList.toggle('on', !held && Math.abs(now - SHELF_TIME) < .12);
    hint.classList.toggle('off', y > .12);
  }
  // The camera glides after the scroll position, so the steps of a mouse wheel don't show.
  function step(t) {
    if (held) { moving = false; return; }
    const goal = here(), dt = Math.min(50, t - before); before = t;
    const was = place(y).frame;
    y = calm() || Math.abs(goal - y) > 3 ? goal : y + (goal - y) * (1 - Math.exp(-dt / 100));
    if (Math.abs(goal - y) < .002) y = goal;
    render(y === goal ? 0 : Math.abs(place(y).frame - was) / dt);
    if (y !== goal) requestAnimationFrame(step); else moving = false;
  }
  const kick = () => { if (!moving && !held) { moving = true; before = performance.now() - 16; requestAnimationFrame(step); } };
  addEventListener('scroll', kick, { passive: true });

  /* ---- shelf ---- */
  function placePicks() {
    const W = stage.clientWidth, H = stage.clientHeight, [fw, fh] = kind === 'tall' ? [624, 1304] : [16, 9], k = Math.max(W / fw, H / fh);
    const box = { w: fw * k, h: fh * k, x: (W - fw * k) / 2, y: (H - fh * k) / 2 };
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

  // The arm fetches item i, or puts it back.
  async function fetchItem(i, back) {
    if (calm()) return;
    const first = FRAMES + i * GRAB, frame = k => k ? first + k - 1 : AT[STOPS.indexOf(SHELF_TIME)], from = back ? GRAB : 0;
    const go = k => { held.frame = frame(k); player?.show(held.frame, back ? -1 : 1); };
    go(back ? GRAB : 1);
    for (let n = 0; n < 40 && player && !player.has(held.frame); n++) await wait(25);
    const began = performance.now();
    await new Promise(done => {
      const tick = t => { const k = Math.min(GRAB, Math.max(1, Math.round((t - began) * FPS / 1000))); go(Math.abs(from - k)); k < GRAB && player ? requestAnimationFrame(tick) : done(); };
      requestAnimationFrame(tick);
    });
  }

  async function take(button) {
    if (held) return;
    const story = document.getElementById(button.dataset.story);
    held = { item: +button.dataset.item, button, frame: AT[STOPS.indexOf(SHELF_TIME)] };
    document.documentElement.classList.add('held'); render();
    $('#panel-title').textContent = story.querySelector('h3').textContent;
    $('#panel .body').replaceChildren(story.querySelector('.meta').cloneNode(true), story.querySelector('.story').cloneNode(true));
    await fetchItem(held.item);
    document.documentElement.classList.add('reading');
    panel.showModal(); panel.scrollTop = 0;
  }
  panel.addEventListener('close', async () => {
    document.documentElement.classList.remove('reading');
    const { button, item } = held;
    await fetchItem(item, true); held = null;
    document.documentElement.classList.remove('held');
    render(); kick(); button.focus({ preventScroll: true });
  });
  $('#panel .close').addEventListener('click', () => panel.close());
  panel.addEventListener('click', e => { if (e.target === panel && !inside(e)) panel.close(); });
  const inside = e => { const r = panel.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };

  /* ---- the arm people can move ---- */
  const lab = $('#lab'), say = $('#lab output'); let arm;
  const readout = [...document.querySelectorAll('#lab dd')];
  $('.try').addEventListener('click', async () => {
    lab.showModal(); say.textContent = 'Loading the arm…';
    try {
      const { start } = await import('./assets/arm/arm3d.js');
      const made = await start($('#lab .view'), {
        calm: still.matches, onSay: text => { say.textContent = text; },
        onAngles: q => q.forEach((v, i) => { const text = Math.round(v * 180 / Math.PI) + '°'; if (readout[i].textContent !== text) readout[i].textContent = text; }),
      });
      if (!lab.open) return made.stop();
      arm = made; lab.classList.add('ready'); say.textContent = 'Drag the green ring to move the arm. Drag anywhere else to look around.';
    } catch { say.textContent = 'This browser can’t show the 3D arm. Try another browser.'; }
  });
  lab.addEventListener('close', () => {
    arm?.stop(); arm = null; lab.classList.remove('ready');
    // A stopped 3D view can't be started again on the same canvas.
    const old = $('#lab canvas'); old.replaceWith(old.cloneNode());
    $('.try').focus({ preventScroll: true });
  });
  const acts = { grip: () => arm.toggle(), sort: () => arm.sort(), reset: () => arm.reset(), shut: () => lab.close() };
  lab.addEventListener('click', e => { const act = e.target.closest('[data-act]')?.dataset.act; if (act && (arm || act === 'shut')) acts[act](); });
  lab.addEventListener('keydown', e => {
    const by = { ArrowUp: [.12, 0, 0], ArrowDown: [-.12, 0, 0], ArrowLeft: [0, .12, 0], ArrowRight: [0, -.12, 0], PageUp: [0, 0, .12], PageDown: [0, 0, -.12] }[e.key];
    if (by && arm) { e.preventDefault(); arm.nudge(...by); }
  });

  /* ---- start ---- */
  // Someone who reloads at the end card has nothing to wait for.
  if (scrollY > shot.offsetHeight - innerHeight / 2) open();
  load();
  let size = 0;
  new ResizeObserver(() => {
    placePicks();
    // Turning a phone or resizing a window changes the length of the page: stay at the same spot.
    const high = screen(), was = size; size = high;
    if (was && was !== high && y < length) scrollTo({ top: y * high, behavior: 'instant' });
  }).observe(stage);
  wide.addEventListener('change', () => { load(); placePicks(); });
  still.addEventListener('change', () => render());
}
