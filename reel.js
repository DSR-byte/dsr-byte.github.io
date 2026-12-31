// Draws the tour film onto a canvas, frame by frame, from the file that is already on the device. A video element has to
// search the file before it can play from another place, and some browsers do that badly or refuse to play at all. This
// has neither problem, and going back works exactly like going forward.

const HEVC = 'hvc1.1.6.L120.90', AV1 = 'av01.0.08M.08';

// Where each frame sits in the MP4 file, and what the decoder needs to know about it.
export function index(buffer, fps) {
  const view = new DataView(buffer), u32 = at => view.getUint32(at);
  const name = at => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
  const boxes = (from, to) => {
    const found = {};
    for (let at = from; at + 8 <= to;) {
      let size = u32(at), head = 8;
      if (size === 1) { size = Number(view.getBigUint64(at + 8)); head = 16; }
      if (size === 0) size = to - at;
      if (size < head) break;
      found[name(at + 4)] ??= { from: at + head, to: at + size };
      at += size;
    }
    return found;
  };
  const inside = (box, ...path) => path.reduce((b, key) => boxes(b.from, b.to)[key], box);
  const track = inside({ from: 0, to: buffer.byteLength }, 'moov', 'trak'), media = inside(track, 'mdia');
  const mdhd = inside(media, 'mdhd').from, scale = u32(mdhd + (view.getUint8(mdhd) ? 20 : 12));
  const table = boxes(...Object.values(inside(media, 'minf', 'stbl')));

  // The format: a fixed header of 78 bytes, then the decoder's own settings.
  const entry = table.stsd.from + 8, kind = name(entry + 4), extra = boxes(entry + 86, entry + u32(entry));
  const setup = extra.avcC ?? extra.hvcC;
  const hex = at => view.getUint8(at).toString(16).padStart(2, '0');
  const config = {
    codec: kind === 'avc1' ? 'avc1.' + hex(setup.from + 1) + hex(setup.from + 2) + hex(setup.from + 3) : kind === 'av01' ? AV1 : HEVC,
    codedWidth: view.getUint16(entry + 32), codedHeight: view.getUint16(entry + 34),
  };
  if (setup) config.description = new Uint8Array(buffer, setup.from, setup.to - setup.from);

  const count = u32(table.stsz.from + 8), same = u32(table.stsz.from + 4), frames = [];
  for (let i = 0; i < count; i++) frames.push({ size: same || u32(table.stsz.from + 12 + i * 4), key: !table.stss });
  // Runs of [how many, value]: how long each frame lasts, and how far its showing is from its decoding.
  const runs = (box, use) => { for (let i = 0, r = 0; r < u32(box.from + 4); r++) for (let n = u32(box.from + 8 + r * 8); n--; i++) use(frames[i], view.getInt32(box.from + 12 + r * 8)); };
  let time = 0;
  runs(table.stts, (f, d) => { f.time = time; time += d; });
  if (table.ctts) runs(table.ctts, (f, d) => { f.time += d; });
  if (table.stss) for (let i = 0; i < u32(table.stss.from + 4); i++) frames[u32(table.stss.from + 8 + i * 4) - 1].key = true;
  const wide = !!table.co64, places = table.co64 ?? table.stco, chunks = u32(places.from + 4), groups = u32(table.stsc.from + 4);
  for (let c = 0, g = 0, i = 0; c < chunks; c++) {
    if (g + 1 < groups && u32(table.stsc.from + 8 + (g + 1) * 12) === c + 1) g++;
    let at = wide ? Number(view.getBigUint64(places.from + 8 + c * 8)) : u32(places.from + 8 + c * 4);
    for (let n = u32(table.stsc.from + 12 + g * 12); n--; i++) { frames[i].at = at; at += frames[i].size; }
  }
  const zero = frames.reduce((least, f) => Math.min(least, f.time), Infinity);
  for (const f of frames) f.n = Math.round((f.time - zero) / scale * fps);
  return { config, frames };
}

// Throws if this browser can't decode the film. Otherwise the first picture is on the canvas once it answers.
export async function open(blob, canvas, fps, opening) {
  const buffer = await blob.arrayBuffer(), { config, frames } = index(buffer, fps);
  if (!(await VideoDecoder.isConfigSupported(config)).supported) throw Error('cannot draw');
  const pen = canvas.getContext('2d', { alpha: false }), AHEAD = 6;
  const put = frame => {
    const w = frame.displayWidth, h = frame.displayHeight;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    pen.drawImage(frame, 0, 0, w, h); frame.close();
  };

  // Decodes frames first to last, a few ahead of the one on screen. `waiting` holds them in showing order.
  function stretch(first, last) {
    let next = 0, end = 0, flushed = false;
    frames.forEach((f, i) => { if (f.key && f.n <= first) next = i; if (f.n <= last) end = i; });
    const it = { first, last, shown: first - 1, waiting: [], error: null, onframe: null, feed, close };
    const decoder = new VideoDecoder({
      output(frame) {
        const n = Math.round(frame.timestamp * fps / 1e6);
        if (it.closed || n <= it.shown || n > last) frame.close();
        else { it.waiting.push({ n, frame }); it.waiting.sort((a, b) => a.n - b.n); it.onframe?.(); }
        feed();
      },
      error(why) { it.error = why; it.onframe?.(); },
    });
    function feed() {
      if (it.closed || it.error) return;
      try {
        while (next <= end && decoder.decodeQueueSize < 8 && it.waiting.length < AHEAD) {
          const f = frames[next++];
          decoder.decode(new EncodedVideoChunk({ type: f.key ? 'key' : 'delta', timestamp: Math.round(f.n * 1e6 / fps), data: new Uint8Array(buffer, f.at, f.size) }));
        }
        if (next > end && !flushed) { flushed = true; decoder.flush().catch(() => {}); }
      } catch (why) { it.error = why; it.onframe?.(); }
    }
    function close() {
      it.closed = true; it.waiting.splice(0).forEach(w => w.frame.close());
      if (decoder.state !== 'closed') decoder.close();
    }
    decoder.ondequeue = feed; decoder.configure(config); feed();
    return it;
  }

  let ready = [], alone;
  // Have the first frames of these stretches decoded before they are asked for. Each is [first, last].
  function prepare(wanted) {
    const keep = ready.filter(r => !r.error && wanted.some(w => w[0] === r.first && w[1] === r.last));
    ready.filter(r => !keep.includes(r)).forEach(r => r.close());
    ready = keep;
    for (const [first, last] of wanted) if (!ready.some(r => r.first === first && r.last === last)) ready.push(stretch(first, last));
  }
  // Put one frame on the canvas.
  function still(n) {
    alone?.close(); const it = alone = stretch(n, n);
    return new Promise((done, fail) => {
      const late = setTimeout(() => { it.close(); fail(Error('stuck')); }, 4000);
      const check = () => {
        if (!it.waiting.length && !it.error) return;
        clearTimeout(late);
        if (it.waiting.length) put(it.waiting.shift().frame);
        const { error } = it; it.close(); error ? fail(error) : done();
      };
      it.onframe = check; check();
    });
  }
  // Show frames first to last at the film's own pace. `at` hears how far along it is, from 0 to 1.
  function play(first, last, speed, at) {
    const it = ready.find(r => r.first === first && r.last === last && !r.error) ?? stretch(first, last);
    ready.forEach(r => { if (r !== it) r.close(); }); ready = []; alone?.close();
    return new Promise((done, fail) => {
      let zero, asked;
      const finish = why => { it.close(); why ? fail(why) : done(); };
      const tick = now => {
        try {
          if (it.error) return finish(it.error);
          it.feed(); asked ??= now;
          if (it.waiting.length) {
            zero ??= now;
            const due = first + (now - zero) / 1000 * fps * speed;
            let pick;
            // Show the newest frame that is due. If the decoder is behind, slow down and show each one.
            while (it.waiting.length && it.waiting[0].n <= due) { pick?.frame.close(); pick = it.waiting.shift(); }
            if (pick) { put(pick.frame); it.shown = pick.n; asked = now; at((pick.n - first) / (last - first)); }
          } else if (zero !== undefined) zero = Math.max(zero, now - (it.shown + 1 - first) / fps / speed * 1000);
          if (it.shown >= last) return finish();
          if (now - asked > 3000) return finish(Error('stuck'));
        } catch (why) { return finish(why); }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }
  await still(opening);
  return { play, still, prepare, close: () => prepare([]) };
}
