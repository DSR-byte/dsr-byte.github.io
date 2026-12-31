// One continuous, pre-rendered camera move. Each scroll plays the stretch of film to the next stop. Shot time runs from 0 to 118.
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
  // One scroll goes from one stop to the next: title, entrance, each hallway memory, lab door, lab, shelf, arm. The end card follows.
  const STOPS = [0, 55, ...MEMORIES.map(m => (m[0] + m[1]) / 2), 88, 97, SHELF_TIME, END];

  /* The film, as laid out in every file under assets/tour. First each stretch between two stops forward, then each one
     in reverse, then the arm fetching each shelf item, then putting it back. A stretch of n steps is n + 1 frames,
     followed by HOLD copies of its last frame, so pausing a moment late shows nothing new. */
  const FPS = 30, HOLD = 6, STEPS = [107, 60, 54, 48, 48, 48, 48, 54, 54, 48, 102], GRAB = 42;
  // The opening flight was filmed at 24 frames a second, so it plays a little slower than the rest, both ways.
  const rate = s => s % STEPS.length || s > STEPS.length ? 1 : .8;

  const $ = s => document.querySelector(s);
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const pad = (n, w) => String(n).padStart(w, '0');
  const wide = matchMedia('(min-aspect-ratio: 9/10)'), still = matchMedia('(prefers-reduced-motion: reduce)');
  const shot = $('#shot'), stage = $('.stage'), poster = $('.poster'), veil = $('.veil');
  // Two copies of the film: one waits at the stretch ahead and the other at the stretch back, so either starts at once.
  const films = [...document.querySelectorAll('.stage video')];
  const picks = $('.picks'), panel = $('#panel'), hint = $('.hint');

  const parts = [...STEPS, ...STEPS, ...Array(8).fill(GRAB)];
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, n) => sum + n + 1 + HOLD, 0));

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

  /* ---- loading ----
     Scrolling is held until the whole film has arrived. Browsers get the smallest format they play well. If the
     connection would need more than 45 seconds, the light version is fetched instead. If no film can load or play,
     the tour still works as twelve still pictures, each fading into the next. */
  const root = document.documentElement, bar = $('.loading-bar');
  let kind, ready = false, stills = false, run = 0;
  const TYPES = [
    ['av1', 'video/mp4; codecs="av01.0.08M.08"'],
    ['hevc', 'video/mp4; codecs="hvc1.1.6.L120.90"'],
    ['h264', 'video/mp4; codecs="avc1.640028"'],
  ];
  const open = () => { ready = true; root.classList.remove('loading'); };
  const hold = () => {
    // Someone who reloads at the end card has nothing to wait for.
    if (scrollY > shot.offsetHeight - innerHeight / 2) open();
  };
  const progress = part => {
    const pct = Math.floor(part * 100);
    bar.style.setProperty('--p', part); bar.setAttribute('aria-valuenow', pct);
    bar.querySelector('b').textContent = pct + '%';
  };
  const smooth = async type => {
    if (!films[0].canPlayType(type)) return false;
    try {
      const info = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: { contentType: type, width: 1920, height: 1080, bitrate: 6e6, framerate: FPS } });
      return info.supported && info.smooth;
    } catch { return true; }
  };
  // Can this browser hand us the film's frames one by one?
  const drawable = async type => {
    try { return (await VideoDecoder.isConfigSupported({ codec: /"(.+)"/.exec(type)[1], codedWidth: 1920, codedHeight: 1080 })).supported; } catch { return false; }
  };
  const wait = ms => new Promise(done => setTimeout(done, ms));
  async function fetchFilm(name, job, light) {
    const began = performance.now(), stop = new AbortController();
    const answer = await fetch(`assets/tour/${kind}-${name}.mp4`, { signal: stop.signal });
    if (!answer.ok) throw Error(answer.status);
    const all = +answer.headers.get('content-length') || 25e6, chunks = [], reader = answer.body.getReader();
    for (let got = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (job !== run) { stop.abort(); return; }
      chunks.push(value); got += value.length; progress(Math.min(.99, got / all));
      const spent = performance.now() - began;
      if (light && spent > 4000 && spent / got * all > 45000) { stop.abort(); throw 'slow'; }
    }
    return new Blob(chunks, { type: 'video/mp4' });
  }
  const accept = (film, url) => new Promise((yes, no) => {
    film.parked = null;
    film.onloadeddata = () => yes(); film.onerror = () => no(Error('cannot play'));
    // A phone saving power may read only the start of a film until it plays. That is enough to go on with.
    film.onloadedmetadata = () => setTimeout(yes, 3000);
    film.src = url; film.load();
  });
  async function mount(blob) {
    reel?.close(); reel = null; loaded = blob;
    showing++; stage.classList.remove('film', 'drawn');
    try { reel = await (await import('./reel.js')).open(blob, $('.stage canvas'), FPS, resting(Math.min(stop, N))); }
    catch (e) { why = ' (' + (typeof VideoDecoder === 'undefined' ? 'no decoder' : e?.message || e?.name) + ')'; await mountVideo(); }
  }
  // Where the film can't be drawn, two video elements play it.
  async function mountVideo() {
    const old = films[0].src, url = URL.createObjectURL(loaded);
    const back = accept(films[1], url).catch(() => {});
    await accept(films[0], url); await back;
    if (old) URL.revokeObjectURL(old);
  }
  async function load() {
    kind = wide.matches ? 'wide' : 'tall'; stage.classList.remove('film', 'drawn');
    reel?.close(); reel = loaded = null;
    // The picture for the opening is chosen in the HTML. From here on it changes with the stops.
    poster.parentNode.querySelector('source')?.remove(); poster.src = picture(Math.min(stop, STOPS.length - 1));
    const job = ++run, names = [], rest = []; preload();
    if (!navigator.connection?.saveData) for (const [name, type] of TYPES) if (await smooth(type)) (await drawable(type) ? names : rest).push(name);
    names.push(...rest, 'light');
    for (let n = 0, tries = 0; n < names.length && job === run;) {
      try {
        const blob = await fetchFilm(names[n], job, names[n] !== 'light');
        if (job !== run) return;
        file = kind + ' ' + names[n]; await mount(blob);
        if (job !== run) return;
        progress(1); stills = false; show(stop); tell('ready, ' + (reel ? 'drawn' : 'video' + why) + ', ' + file); return open();
      } catch (why) {
        if (job !== run) return;
        // One dropped connection must not end the tour, so ask again before giving up on a file.
        if (why === 'slow') n = names.length - 1;
        else if (why.message === 'cannot play' || ++tries > 3) { n++; tries = 0; }
        else await wait(500 * 3 ** tries);
      }
    }
    if (job === run) { stills = true; preload(); show(stop); open(); }
  }

  /* ---- the film ---- */
  // Only in this preview: how the last scroll played.
  let pictures = 0, file = '', why = '';
  const tell = text => { document.querySelector('#readout').textContent = 'Test readout: ' + text; };
  let now = 0, loaded, reel = null, showing = 0;
  const N = STEPS.length, picture = n => `assets/tour/${kind}-stop${n}.webp`;
  // The pictures are needed only where the film isn't used.
  const preload = () => { if (still.matches || stills) STOPS.forEach((_, n) => { new Image().src = picture(n); }); };
  // The frame that shows stop n, at the end of the stretch that leads there.
  const resting = n => n ? starts[n - 1] + STEPS[n - 1] : 0;
  const lane = s => s >= N && s < N * 2 && films[1].readyState ? films[1] : films[0];
  // Leave a film paused on a frame, ready to start from it. Done once that frame has arrived.
  const park = (film, frame) => {
    if (film.parked !== frame) { film.parked = frame; film.currentTime = (frame + .5) / FPS; }
    return !film.seeking ? Promise.resolve() : Promise.race([wait(1500), new Promise(done => film.addEventListener('seeked', done, { once: true }))]);
  };
  // At stop n, the first frame ahead and the first frame back both show the stop itself. Get ready to go on the same way
  // first, then the other, so the two don't slow each other down. A scroll in the meantime cancels the rest.
  let cues = 0;
  async function cue(n, back) {
    if (reel) return reel.prepare([n < N && n, n > 0 && N + n - 1].filter(s => s !== false).map(s => [starts[s], starts[s] + parts[s]]));
    const turn = ++cues, ways = [n < N && [films[0], starts[n]], n > 0 && [lane(N + n - 1), starts[N + n - 1]]];
    for (const way of back ? ways.reverse() : ways) if (way && turn === cues) await park(...way);
  }
  const front = film => {
    films.forEach(f => f.classList.toggle('on', f === film));
    stage.classList.add('film'); stage.classList.remove('drawn');
  };
  // Rest on stop n, without a flight.
  async function show(n) {
    n = Math.min(n, STOPS.length - 1); now = STOPS[n];
    poster.src = picture(n); update();
    const turn = ++showing;
    if (reel) try {
      await reel.still(resting(n));
      if (turn === showing) { stage.classList.add('drawn'); cue(n); }
      return;
    } catch { if (turn === showing) stage.classList.remove('film', 'drawn'); return; }
    if (stills || !films[0].src) return stage.classList.remove('film', 'drawn');
    await cue(n, n === N);
    if (turn !== showing) return;
    const film = n < N ? films[0] : lane(N * 2 - 1);
    if (film.readyState > 1 && !film.seeking) front(film); else stage.classList.remove('film', 'drawn');
  }
  // Fade to stop n.
  async function fade(n) {
    now = STOPS[n]; update();
    veil.src = picture(n); await Promise.race([veil.decode().catch(() => {}), wait(1500)]);
    const cover = veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: 'ease-in-out', fill: 'forwards' });
    await cover.finished; await show(n); cover.cancel();
  }
  // Play stretch s from start to end. `at` hears how far along it is, from 0 to 1. Answers false if nothing moved.
  async function playPart(s, at) {
    const first = starts[s], last = first + parts[s], film = lane(s);
    if (!loaded) return false;
    showing++; cues++;
    if (reel) try {
      await reel.play(first, last, rate(s), k => { pictures++; stage.classList.add('drawn'); at(k); });
      return true;
    } catch (e) { why = ' (' + (e?.message || e?.name) + ')'; reel.close(); reel = null; mountVideo().catch(() => { stills = true; }); return false; }
    await park(film, first);
    return roll(film, s, first, last, at);
  }
  // Answers false if the browser won't play.
  const roll = (film, s, first, last, at) => new Promise(done => {
    let over = false, moved = false;
    const end = ok => { if (over) return; over = true; clearTimeout(late); clearTimeout(start); film.pause(); film.parked = null; if (ok) at(1); done(ok); };
    const late = setTimeout(() => {
      if (moved) film.currentTime = (last + .5) / FPS;
      end(moved);
    }, parts[s] / FPS / rate(s) * 1600 + 1500);
    const start = setTimeout(() => { if (!moved) end(false); }, 2500);
    const look = (_, data) => {
      if (over) return;
      const f = (data?.mediaTime ?? film.currentTime) * FPS;
      // Safari can first report the frame it showed before the last seek. Believe the end only once the clock agrees.
      // One frame into the held copies, so the picture on screen is surely the last one.
      if (f >= last + 1 && film.currentTime * FPS >= last) return end(true);
      if (f >= first - .5 && f <= last + 1) { if (!moved) { moved = true; front(film); } pictures++; at(clamp((f - first) / (last - first))); }
      next();
    };
    const next = () => film.requestVideoFrameCallback ? film.requestVideoFrameCallback(look) : requestAnimationFrame(look);
    film.playbackRate = rate(s); film.parked = null;
    next(); film.play().catch(() => end(moved));
  });
  function update() {
    caps.forEach(c => c.el.classList.toggle('on', !held && now >= c.a && now < c.b));
    picks.classList.toggle('on', !held && !flying && Math.abs(now - SHELF_TIME) < .12);
    hint.classList.toggle('off', now > .4);
  }

  /* ---- one scroll, one stop ---- */
  const CARD = STOPS.length; // the end card comes after the last stop
  const screen = () => stage.clientHeight || innerHeight;
  const here = () => scrollY / screen();
  const jump = y => scrollTo({ top: y, behavior: 'instant' });
  let flying = false, stop = 0, held = null;
  const ease = k => k < .5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2;
  async function go(n) {
    n = clamp(n, 0, CARD);
    if (flying) return;
    const from = scrollY, to = n * screen(), old = stop, near = Math.abs(n - old) === 1;
    stop = n;
    if (Math.abs(to - from) < 1 && n === old) return;
    pictures = 0; const began = performance.now();
    flying = true; picks.classList.remove('on');
    const card = n === CARD || old === CARD;
    if (still.matches || !near) {
      // No flight to wait for, so fade and pause briefly instead: one spin of the wheel is still one stop.
      jump(to);
      if (card) { show(n); (n === CARD ? $('#contact') : stage).animate([{ opacity: 0 }, { opacity: 1 }], 350); await wait(600); }
      else await Promise.all([fade(n), wait(600)]);
    } else if (card) {
      const t0 = performance.now();
      await new Promise(done => {
        const tick = t => { const k = clamp((t - t0) / 900); jump(from + (stop * screen() - from) * ease(k)); k < 1 ? requestAnimationFrame(tick) : done(); };
        requestAnimationFrame(tick);
      });
    } else {
      // The picture stays put while the page moves under it, so the page can go to the new stop right away.
      const i = Math.min(old, n), up = n > old;
      jump(to);
      const moved = !stills && await playPart(up ? i : N + i, k => {
        const e = ease(k); now = timeAt(up ? i + e : i + 1 - e); update();
      });
      if (moved) { now = STOPS[n]; poster.src = picture(n); cue(n, !up); } else await fade(n);
    }
    jump(stop * screen()); flying = false; update();
    tell(`${n > old ? 'forward' : 'back'} ${old} to ${n}, ${still.matches ? 'Reduce Motion fade' : card ? 'end card' : pictures ? pictures + ' pictures' : 'fade'}, ${((performance.now() - began) / 1000).toFixed(1)} s, ${stills ? 'stills' : reel ? 'drawn' : 'video' + why}, ${file}`);
  }
  // On the end card the page scrolls normally if the card is taller than the screen.
  const free = down => stop === CARD && (down || here() > CARD + .01);
  const idle = () => ready && !held && !flying && !lab.open;

  // A trackpad keeps sending ever smaller events after the fingers lift. Those must not count as another scroll.
  let wheelAt = 0, wheelSize = 0, wheelSum = 0;
  addEventListener('wheel', e => {
    if (e.ctrlKey || held || lab.open || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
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
  addEventListener('touchstart', e => { touch = e.touches.length === 1 && !held && !lab.open ? { y: e.touches[0].clientY } : null; }, { passive: true });
  addEventListener('touchmove', e => {
    if (!touch || held || lab.open || e.touches.length > 1 || !e.cancelable) return;
    const dy = touch.y - e.touches[0].clientY;
    if (touch.free ??= ready && !flying && free(dy > 0)) return;
    e.preventDefault();
    if (!touch.used && Math.abs(dy) > 24 && idle()) { touch.used = true; go(stop + (dy > 0 ? 1 : -1)); }
  }, { passive: false });

  addEventListener('keydown', e => {
    if (held || lab.open || e.altKey || e.ctrlKey || e.metaKey) return;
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
      const n = clamp(Math.round(here()), 0, CARD); if (n !== stop) { stop = n; show(n); }
      if (here() < CARD) { const to = stop * screen(); if (Math.abs(scrollY - to) > 1) scrollTo({ top: to, behavior: still.matches ? 'instant' : 'smooth' }); }
    }, 160);
  }, { passive: true });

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
  const fetchItem = (i, back) => stills || still.matches || !loaded ? Promise.resolve() : playPart(N * 2 + (back ? 4 : 0) + i, () => {});

  async function take(button) {
    if (held) return;
    const story = document.getElementById(button.dataset.story);
    held = { item: +button.dataset.item, button };
    document.documentElement.classList.add('held'); update();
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
    show(stop); button.focus({ preventScroll: true });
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
  stop = clamp(Math.round(here()), 0, CARD);
  hold(); load();
  let sized = false;
  new ResizeObserver(() => {
    placePicks();
    // Turning a phone or resizing a window changes the length of the page: stay at the same stop.
    if (sized && !flying && stop < CARD) jump(stop * screen());
    sized = true;
  }).observe(stage);
  wide.addEventListener('change', () => { load(); placePicks(); show(stop); });
}
