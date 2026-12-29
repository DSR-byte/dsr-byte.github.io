// One continuous, pre-rendered camera move, scrubbed by scroll. Shot time runs from 0 to 118.
{
  // Shot time of every rendered frame, and how many steps lead to the next one. The steps between are built from
  // the renders. All of them are numbered together: assets/shot/<kind>/n.webp, with the motion to the next in m<n>.webp.
  const RENDERED = [0, 0.3215, 0.643, 0.9645, 1.286, 1.6075, 1.929, 2.25, 2.571, 2.8925, 3.214, 3.5355, 3.857, 4.1785, 4.5, 4.8215, 5.143, 5.4645, 5.786, 6.1075, 6.429, 7.071, 7.714, 8.357, 9, 10.1, 11.2, 12.3, 13.4, 14.5, 15.6, 16.7, 17.8, 18.9, 20, 21.136, 22.273, 23.409, 24.545, 25.682, 26.818, 27.955, 29.091, 30.227, 31.364, 32.5, 33.636, 34.773, 35.909, 37.045, 38.182, 39.318, 40.455, 41.591, 42.727, 43.864, 45, 45.714, 46.429, 47.143, 47.857, 48.571, 49.286, 50, 50.714, 51.429, 52.143, 52.857, 53.571, 54.286, 55, 55.375, 55.75, 56.125, 56.5, 56.875, 57.25, 57.625, 58, 58.375, 58.75, 59.125, 59.5, 59.875, 60.25, 60.625, 61, 61.375, 61.75, 62.125, 62.5, 62.875, 63.25, 63.625, 64, 64.294, 64.588, 64.882, 65.176, 65.4705, 65.765, 66.059, 66.353, 66.647, 66.941, 67.235, 67.529, 67.8235, 68.118, 68.412, 68.706, 69, 69.294, 69.588, 69.882, 70.1765, 70.471, 70.765, 71.059, 71.353, 71.647, 71.941, 72.235, 72.5295, 72.824, 73.118, 73.412, 73.706, 74, 74.294, 74.588, 74.882, 75.176, 75.4705, 75.765, 76.059, 76.353, 76.647, 76.941, 77.235, 77.529, 77.8235, 78.118, 78.412, 78.706, 79, 79.294, 79.588, 79.882, 80.1765, 80.471, 80.765, 81.059, 81.353, 81.647, 81.941, 82.235, 82.5295, 82.824, 83.118, 83.412, 83.706, 84, 84.571, 85.143, 85.714, 86.286, 86.857, 87.429, 88, 88.722, 89.444, 90.167, 90.889, 91.611, 92.333, 93.056, 93.778, 94.5, 95.308, 96.115, 96.923, 97.731, 98.538, 99.346, 100.154, 100.962, 101.769, 102.577, 103.385, 104.192, 105, 105.2955, 105.591, 105.8865, 106.182, 106.4775, 106.773, 107.0685, 107.364, 107.6595, 107.955, 108.25, 108.545, 108.8405, 109.136, 109.4315, 109.727, 110.0225, 110.318, 110.6135, 110.909, 111.2045, 111.5, 111.7955, 112.091, 112.3865, 112.682, 112.9775, 113.273, 113.5685, 113.864, 114.1595, 114.455, 114.75, 115.045, 115.3405, 115.636, 115.9315, 116.227, 116.5225, 116.818, 117.1135, 117.409, 117.7045, 118];
  const STEPS = '1222244444444444444111111111111111111111111111122222222222224442224442111222222244444422224422242222222222444442222244444422224444442224444422222244444222244444224444221111244444422222224444444444444444444444444444444444444444444444444';
  const TIMES = [...STEPS].flatMap((n, i) => Array.from({ length: +n }, (_, k) => RENDERED[i] + (RENDERED[i + 1] - RENDERED[i]) * k / n)).concat(RENDERED.at(-1));
  // Scroll plan: [screens of scrolling, shot time reached]. A repeated time is a pause.
  const PLAN = [[.15, 0], [2, 20], [1.7, 45], [1, 55], [.8, 55], [1, 64], [4.6, 84], [.5, 88], [.8, 88], [.9, 94.5], [1.3, 105], [1.2, 105], [2.4, 118], [.35, 118]];
  // When each hallway memory is the one in view.
  const MEMORIES = [[65.6, 68.2], [68.2, 71], [71, 73.9], [73.9, 76.9], [76.9, 79.8], [79.8, 82.6]];
  // Where the shelf items sit in the frame at the shelf stop: [x, top, bottom], as fractions.
  const SHELF = {
    tall: [[.209, .465, .529], [.402, .465, .529], [.598, .465, .529], [.791, .465, .529]],
    wide: [[.327, .422, .563], [.442, .422, .563], [.558, .422, .563], [.673, .422, .563]],
  };
  const SHELF_TIME = 105, CLIP = 48, END = 118;

  const $ = s => document.querySelector(s);
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const pad = (n, w) => String(n).padStart(w, '0');
  const wide = matchMedia('(min-aspect-ratio: 9/10)'), still = matchMedia('(prefers-reduced-motion: reduce)');
  const shot = $('#shot'), stage = $('.stage'), canvas = $('.stage canvas');
  const picks = $('.picks'), panel = $('#panel'), hint = $('.hint');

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

  /* ---- frames ----
     Files are fetched as blobs, decoded off the main thread around the current spot, and drawn with WebGL.
     Between two rendered frames, the motion map says where each pixel came from and where it goes, so the
     camera moves smoothly at any scroll speed. Without WebGL the nearest frame is drawn instead. */
  const get = url => fetch(url, { signal: AbortSignal.timeout?.(60000) }).then(r => r.ok ? r : Promise.reject(r.status));
  const fetchOnce = url => get(url).then(r => r.blob());
  // One dropped connection must not leave a hole, so failed files are asked for again.
  const fetchBlob = async url => {
    for (const wait of [500, 2000, 5000, 15000]) {
      try { return await fetchOnce(url); } catch { await new Promise(done => setTimeout(done, wait)); }
    }
    return fetchOnce(url);
  };
  const LAST = TIMES.length - 1, SHELF_FRAME = TIMES.indexOf(SHELF_TIME);
  let kind, scales, files = new Map(), run = 0, saver = navigator.connection?.saveData;
  const dir = () => `assets/shot/${kind}/`;
  // A track is a strip of frames: the main shot, or one grab clip, which starts from the shelf frame.
  const shotTrack = { last: LAST, frame: i => `${dir()}${pad(i, 3)}.webp`, motion: i => `${dir()}m${pad(i, 3)}.webp`, scale: i => scales?.[i] };
  // A grab plays fast and has enough frames of its own, so it needs no motion maps.
  const clipTrack = n => ({ last: CLIP, frame: i => i ? `${dir()}item${n}/${pad(i, 2)}.webp` : shotTrack.frame(SHELF_FRAME), scale: () => null });
  const clipTracks = [0, 1, 2, 3].map(clipTrack);

  const file = url => { let f = files.get(url); if (!f) files.set(url, f = { url, used: 0 }); return f; };
  const fetchFile = url => {
    const f = file(url);
    return f.asked ||= fetchBlob(url).then(b => { f.blob = b; wake(); }, () => { f.asked = null; });
  };

  // Every 16th frame loads first, so jumping anywhere shows the right place. Then the gaps fill in, nearest first.
  let sparse = false;
  function load() {
    kind = wide.matches ? 'wide' : 'tall';
    files.forEach(f => f.tex && surface.free(f.tex)); files = new Map(); shown = null; scales = null;
    clipsAsked = []; sparse = false;
    const job = ++run;
    const pool = (left, workers) => {
      const next = async () => {
        while (left.length && job === run) {
          let best = 0, score = Infinity;
          const here = place(cur);
          left.forEach(([, i, rank], k) => { const s = rank * 60 + Math.abs(i - here); if (s < score) { score = s; best = k; } });
          await fetchFile(left.splice(best, 1)[0][0]);
        }
      };
      return Promise.all(Array.from({ length: workers }, next));
    };
    // On a data saver connection, load a quarter of the frames and no motion maps.
    const shots = TIMES.map((_, i) => [shotTrack.frame(i), i, i % 4 ? 1 : 0]).filter(([, i]) => !saver || i % 4 === 0 || i === LAST);
    const first = ([, i]) => i % 16 === 0 || i === LAST;
    pool(shots.filter(first), 8).then(() => {
      if (job !== run) return;
      sparse = true; wake();
      pool(shots.filter(s => !first(s)), 5);
      if (saver || !surface.warps) return;
      fetchBlob(`${dir()}motion.json`).then(b => b.text()).then(t => {
        if (job !== run) return;
        scales = JSON.parse(t); wake();
        pool(scales.map((_, i) => [shotTrack.motion(i), i + .5, 1]), 3);
      }, () => {});
    });
  }
  let clipsAsked = [];
  const loadClip = n => clipsAsked[n] ||= Promise.all([...Array(CLIP).keys()].map(k => fetchFile(clipTracks[n].frame(k + 1))));

  /* ---- drawing ---- */
  const VERT = 'attribute vec2 p;uniform vec4 box;varying vec2 v;void main(){v=p*box.xy+box.zw;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0,1);}';
  // t: how far between frames a and b. m: where each pixel moves from a to b, scaled by s.
  const FRAG = `precision highp float;varying vec2 v;uniform sampler2D a,b,m;uniform float t;uniform vec2 s;
    void main(){
      vec2 d=(texture2D(m,v).xy*255.-128.)/127.*s;
      gl_FragColor=t>0.?mix(texture2D(a,v-d*t),texture2D(b,v+d*(1.-t)),t):texture2D(a,v);
    }`;
  function webgl() {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    let at;
    const setup = () => {
      const prog = gl.createProgram();
      for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
        const sh = gl.createShader(type); gl.shaderSource(sh, code); gl.compileShader(sh); gl.attachShader(prog, sh);
      }
      gl.linkProgram(prog); gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'p');
      gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
      at = Object.fromEntries(['box', 'a', 'b', 'm', 't', 's'].map(n => [n, gl.getUniformLocation(prog, n)]));
      gl.uniform1i(at.a, 0); gl.uniform1i(at.b, 1); gl.uniform1i(at.m, 2);
    };
    setup();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); files.forEach(f => { f.tex = null; }); });
    canvas.addEventListener('webglcontextrestored', () => { setup(); shown = null; wake(); });
    return {
      warps: true,
      make(bmp) {
        const tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tex);
        for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bmp);
        bmp.close();
        return tex;
      },
      free: tex => gl.deleteTexture(tex),
      draw(a, b, m, t, scale, [x, y, w, h]) {
        const W = canvas.width, H = canvas.height;
        gl.viewport(0, 0, W, H);
        [a, b || a, m || a].forEach((tex, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); });
        gl.uniform4f(at.box, W / w, H / h, -x / w, -y / h);
        gl.uniform1f(at.t, m ? t : 0); gl.uniform2f(at.s, ...(scale || [0, 0]));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
    };
  }
  function flat() {
    const ctx = canvas.getContext('2d');
    return { warps: false, make: bmp => bmp, free: bmp => bmp.close(), draw: (a, b, m, t, scale, r) => ctx.drawImage(a, ...r) };
  }
  const surface = webgl() || flat();

  // Decode what this spot needs, then its neighbors in the direction of travel. Keep a small set in memory.
  let decoding = 0, clock = 0, heading = 1;
  function prepare(track, i) {
    const want = [], add = k => {
      if (k < 0 || k > track.last) return;
      want.push(track.frame(k));
      if (track.scale(k)) want.push(track.motion(k));
    };
    add(i); add(i + 1);
    for (let d = 1; d <= 5; d++) add(heading > 0 ? i + 1 + d : i - d);
    add(heading > 0 ? i - 1 : i + 2);
    // Still downloading here: get the closest frame that has arrived.
    if (!file(want[0]).blob) for (let d = 1; d <= track.last; d++) {
      const near = [i - d, i + d].find(k => k >= 0 && k <= track.last && file(track.frame(k)).blob);
      if (near !== undefined) { want.unshift(track.frame(near)); break; }
    }
    clock++;
    for (const url of want) {
      const f = file(url);
      f.used = clock;
      if (f.tex || f.busy || !f.blob || decoding >= 6) continue;
      f.busy = true; decoding++;
      const job = run;
      createImageBitmap(f.blob).then(bmp => {
        if (job !== run) return bmp.close();
        f.w = bmp.width; f.h = bmp.height; f.tex = surface.make(bmp);
      }, () => { f.blob = null; }).finally(() => { f.busy = false; decoding--; wake(); });
    }
    const ready = [...files.values()].filter(f => f.tex && f.used < clock).sort((a, b) => a.used - b.used);
    for (const f of ready.slice(0, Math.max(0, ready.length - 10))) { surface.free(f.tex); f.tex = null; }
  }

  // Position in the strip of rendered frames for a shot time, with the fraction between two of them.
  const place = t => {
    let lo = 0, hi = LAST;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (TIMES[m] <= t + 1e-6) lo = m; else hi = m - 1; }
    return lo === LAST ? LAST : lo + clamp((t - TIMES[lo]) / (TIMES[lo + 1] - TIMES[lo]));
  };

  let cur = 0, held = null, shown, box = { x: 0, y: 0, w: 0, h: 0 };
  function redraw() {
    const clip = held && held.at > 0, track = clip ? clipTracks[held.item] : shotTrack;
    const at = clip ? held.at * CLIP : place(cur), i = Math.min(Math.floor(at), track.last), t = at - i;
    prepare(track, i);
    const tex = k => k >= 0 && k <= track.last && file(track.frame(k)).tex;
    const m = t > .002 && track.scale(i) && tex(i) && tex(i + 1) && file(track.motion(i)).tex;
    let n = m ? i : Math.round(at);
    if (!tex(n)) for (let d = 1; d <= track.last; d++) { if (tex(n - d)) { n -= d; break; } if (tex(n + d)) { n += d; break; } }
    if (!tex(n)) return;
    const f = file(track.frame(n)), key = f.url + (m ? t : '') + canvas.width + 'x' + canvas.height;
    if (key === shown) return;
    const { width: w, height: h } = canvas, k = Math.max(w / f.w, h / f.h);
    const iw = f.w * k, ih = f.h * k, x = (w - iw) / 2, y = (h - ih) / 2, d = w / (canvas.clientWidth || 1);
    surface.draw(f.tex, m && tex(i + 1), m, t, track.scale(i), [x, y, iw, ih]);
    shown = key; canvas.classList.add('live');
    if (box.w !== iw / d || box.x !== x / d || box.y !== y / d) { box = { x: x / d, y: y / d, w: iw / d, h: ih / d }; placePicks(); }
  }

  /* ---- scrubbing ---- */
  let running = false, last = 0, moved = 0;
  function step(time) {
    const r = shot.getBoundingClientRect(), t = timeAt(clamp(-r.top / (r.height - stage.clientHeight)));
    // Reduced motion: jump between stops instead of moving the camera.
    const stops = [0, 55, ...MEMORIES.map(m => (m[0] + m[1]) / 2), 88, SHELF_TIME, END];
    // Once scrolling has stopped for a moment, drift to the closest rendered frame, so a still view is always a real render.
    const settle = time - moved > 350;
    const goal = still.matches ? stops.filter(s => s <= t + 3).pop() : settle ? TIMES[Math.round(place(t))] : t;
    const dt = clamp(time - last, 4, 60); last = time;
    if (goal !== cur) heading = goal > cur ? 1 : -1;
    cur = still.matches ? goal : cur + (goal - cur) * (1 - Math.exp(-dt / (settle ? 220 : 95)));
    if (Math.abs(goal - cur) < .003) cur = goal;
    redraw();
    caps.forEach(c => c.el.classList.toggle('on', !held && cur >= c.a && cur < c.b));
    picks.classList.toggle('on', !held && Math.abs(cur - SHELF_TIME) < .12);
    hint.classList.toggle('off', cur > .4);
    if (sparse && cur > 92 && cur < 112) for (let k = 0; k < 4; k++) loadClip(k);
    running = cur !== goal || !settle;
    if (running) requestAnimationFrame(step);
  }
  const kick = () => { if (!running) { running = true; last = performance.now() - 16; requestAnimationFrame(step); } };
  // Something finished loading or decoding: draw again on the next frame.
  let waking = false;
  function wake() { if (!waking) { waking = true; requestAnimationFrame(() => { waking = false; redraw(); }); } }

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
    if (!running) step(performance.now()); button.focus({ preventScroll: true });
  });
  $('#panel .close').addEventListener('click', () => panel.close());
  panel.addEventListener('click', e => { if (e.target === panel && !inside(e)) panel.close(); });
  const inside = e => { const r = panel.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };

  /* ---- start ---- */
  load();
  new ResizeObserver(() => {
    const d = Math.min(devicePixelRatio || 1, 2);
    canvas.width = canvas.clientWidth * d; canvas.height = canvas.clientHeight * d;
    shown = null; redraw(); kick();
  }).observe(canvas);
  wide.addEventListener('change', () => { load(); kick(); });
  addEventListener('scroll', () => { moved = performance.now(); kick(); }, { passive: true });
}
