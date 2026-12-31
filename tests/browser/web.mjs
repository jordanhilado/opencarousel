// SPDX-License-Identifier: MIT OR Apache-2.0
// Drives the hosted build in a headless Chrome: the landing page, and the
// editor with the browser as its only backend. Run it with
//
//     node tests/browser/web.mjs
//
// It needs Node 22+ and Chrome. Nothing is installed. The site is built into
// dist/ and served on this computer only.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from './cdp.mjs';
import { parse } from '../../site/changelog.mjs';

const root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const server = spawn(process.execPath, [join(root, 'site/serve.mjs'), '--port', '7991'], { stdio: ['ignore', 'pipe', 'inherit'] });
const url = await new Promise((resolve, reject) => {
  let out = '';
  server.stdout.on('data', (d) => {
    out += d;
    const m = out.match(/http:\/\/127\.0\.0\.1:\d+/);
    if (m) resolve(m[0]);
  });
  server.on('exit', () => reject(new Error(`The server quit: ${out}`)));
});

const page = await launch();
let failed = 0;
const only = process.argv[2];
async function test(name, f) {
  if (only && !name.includes(only)) return;
  const start = Date.now();
  try {
    await f();
    assert.deepEqual(page.errors, []);
    console.log(`ok    ${name} (${Date.now() - start} ms)`);
  } catch (e) {
    failed++;
    page.errors.length = 0;
    console.log(`FAIL  ${name}\n${e.stack}`);
    writeFileSync(join(tmpdir(), `opencarousel-web-${name.replace(/\W+/g, '-')}.png`), await page.screenshot());
  }
}

async function openEditor() {
  await page.goto(`${url}/app/`);
  await page.until(() => window.opencarousel?.store.project && window.opencarousel.library.revision > 0 && document.querySelector('#stage canvas'), 'the editor');
}

/** Exports the open project and reads the ZIP it would have downloaded. */
const exportAll = () => page.eval(async () => {
  const o = window.opencarousel;
  const { api } = await import('/js/api.js');
  const click = HTMLAnchorElement.prototype.click;
  let downloaded = null;
  HTMLAnchorElement.prototype.click = function () { downloaded = this.download; };
  try {
    const result = await o.runExport(structuredClone(o.store.project), o.store.name, { limits: (await api.status()).limits, reveal: false });
    const bytes = new Uint8Array(await (await fetch(result.download.url)).arrayBuffer());
    const view = new DataView(bytes.buffer);
    const files = [];
    let at = 0;
    while (view.getUint32(at, true) === 0x04034b50) {
      const [size, n] = [view.getUint32(at + 18, true), view.getUint16(at + 26, true)];
      const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + n));
      const data = bytes.slice(at + 30 + n, at + 30 + n + size);
      const file = { name, size };
      if (name.endsWith('.jpg')) {
        const bitmap = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
        Object.assign(file, { width: bitmap.width, height: bitmap.height });
      } else {
        const mb = await import('/js/vendor/mediabunny.js');
        const input = new mb.Input({ source: new mb.BlobSource(new Blob([data])), formats: mb.ALL_FORMATS });
        const [video, audio] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()];
        const frame = await new mb.CanvasSink(video).getCanvas(0.5);
        Object.assign(file, {
          width: await video.getDisplayWidth(), height: await video.getDisplayHeight(), codec: await video.getCodec(),
          frames: (await video.computePacketStats()).packetCount,
          sound: audio && { codec: await audio.getCodec(), rate: await audio.getSampleRate(), seconds: await audio.computeDuration() },
          // The middle of the clip, half a second in.
          pixel: [...frame.canvas.getContext('2d').getImageData(540, 600, 1, 1).data].slice(0, 3),
        });
        input.dispose();
      }
      files.push(file);
      at += 30 + n + size;
    }
    const end = bytes.length - 22;
    return { downloaded, files, listed: result.files, notes: result.notes, entries: view.getUint16(end + 10, true), directory: view.getUint32(end + 16, true) === at };
  } finally {
    HTMLAnchorElement.prototype.click = click;
  }
});

try {
  await test('the landing page leads to the editor', async () => {
    const response = await fetch(`${url}/`);
    assert.match(response.headers.get('content-security-policy'), /connect-src 'self' blob:/);
    assert.equal((await fetch(`${url}/nothing-here`)).status, 404);
    // A shared link needs its picture at a full address, and of the size it says.
    for (const path of ['/', '/app/']) {
      const html = await (await fetch(`${url}${path}`)).text();
      const tag = (name) => html.match(new RegExp(`<meta property="${name}" content="([^"]+)">`))?.[1];
      const picture = new URL(tag('og:image'));
      assert.equal(picture.origin, 'https://opencarousel.pages.dev');
      const jpeg = await fetch(`${url}${picture.pathname}`);
      assert.equal(jpeg.headers.get('content-type'), 'image/jpeg');
      const size = await page.eval(async (base64) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${base64}`)).blob());
        return [bitmap.width, bitmap.height];
      }, Buffer.from(await jpeg.arrayBuffer()).toString('base64'));
      assert.deepEqual(size, [Number(tag('og:image:width')), Number(tag('og:image:height'))]);
    }
    // The page lists the versions as CHANGELOG.md has them, and the newest is the one Cargo builds.
    const versions = parse(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'));
    assert.equal(versions[0].number, readFileSync(join(root, 'Cargo.toml'), 'utf8').match(/^version = "(.+)"$/m)[1]);
    const entry = (number, date, rest = 'Sums it up.\n\n### Fixed\n- A thing\n  that went on.\n') => `## ${number} - ${date}\n\n${rest}\n`;
    assert.deepEqual(parse(`# Changelog\n\nAbout it.\n\n${entry('0.2.0', '2026-01-02')}${entry('0.1.9', '2026-01-02')}`).map((v) => [v.number, v.groups[0].items]),
      [['0.2.0', ['A thing that went on.']], ['0.1.9', ['A thing that went on.']]]);
    assert.throws(() => parse(entry('0.1.0', '2026-01-01') + entry('0.2.0', '2026-01-02')), /newest version is first/);
    assert.throws(() => parse(entry('0.2.0', '2026-01-01') + entry('0.1.0', '2026-01-02')), /dated after/);
    assert.throws(() => parse(entry('0.1.0', '2026-02-30')), /not a date/);
    assert.throws(() => parse(entry('0.1.0', '2026-01-01', '### Fixed\n- A thing\n')), /sums it up/);
    assert.throws(() => parse(entry('0.1.0', '2026-01-01', 'Sums it up.\n\n### Fixed\n- A thing\nleft hanging\n')), /belongs to nothing/);
    assert.throws(() => parse(entry('0.1.0', '2026-01-01', 'Sums it up.\n\n### Removed\n- A thing\n')), /is not one of/);
    await page.goto(`${url}/`);
    // Not before the stylesheet is in: everything below measures the layout.
    await page.until(() => document.readyState === 'complete' && document.fonts.status === 'loaded' && getComputedStyle(document.querySelector('.strip')).display === 'flex', 'the landing page');
    const seen = await page.eval(() => {
      const strip = document.querySelector('.strip');
      const demo = document.querySelector('.demo');
      const gap = () => getComputedStyle(strip).columnGap;
      demo.style.animation = 'none';
      demo.style.transition = 'none';
      // Pause stops the phone, and the frame and the line on the strip, alike.
      const playing = () => document.querySelector('.hero').getAnimations({ subtree: true }).filter((m) => m.playState === 'running').length;
      document.querySelector('.pause input').click();
      const paused = playing();
      document.querySelector('.pause input').click();
      const resumed = playing();
      // The phone swipes through the same strip: at 7 of its 12 seconds it shows slide 4,
      // and the frame on the strip is around slide 4, joined to the phone by a line.
      const moving = document.querySelector('.hero').getAnimations({ subtree: true });
      moving.forEach((m) => { m.pause(); m.currentTime = 7000; });
      const phone = {
        shift: Math.round(new DOMMatrix(getComputedStyle(document.querySelector('.track')).transform).m41 / document.querySelector('.feed-post').clientWidth),
        count: [...document.querySelectorAll('.feed-counter b')].findIndex((b) => getComputedStyle(b).opacity === '1') + 1,
        dot: [...document.querySelectorAll('.feed-dots i')].findIndex((d) => getComputedStyle(d, '::after').opacity === '1') + 1,
        framed: (() => {
          const box = (q) => document.querySelector(q).getBoundingClientRect();
          const [view, slide, body, down, along, drop] = ['.view', '.strip li:nth-child(4) .pane', '.phone', '.link.down', '.link.along', '.link.drop'].map(box);
          const near = (a, b) => Math.abs(a - b) < 1.5;
          return near(view.left, slide.left) && near(view.width, slide.width) && near(view.top, slide.top)
            // from the middle of the phone's lower edge, down, along and down to the middle of the frame
            && near(down.left + 1, body.left + body.width / 2) && Math.abs(down.top - body.bottom) < 9 && near(down.bottom, along.top)
            && near(drop.left + 1, view.left + view.width / 2) && near(drop.bottom, view.top) && near(along.left, drop.left) && near(along.right, down.right);
        })(),
      };
      const joined = gap();
      document.querySelector('#cut').click();
      return {
        title: document.querySelector('h1').textContent, paused, resumed, phone, joined, cut: gap(), slides: strip.children.length,
        editor: [...document.querySelectorAll('a[href="/app/"]')].length,
        wide: document.documentElement.scrollWidth > innerWidth,
      };
    });
    assert.deepEqual(seen, { title: 'Design a carousel as one wide picture.', paused: 0, resumed: 18, phone: { shift: -3, count: 4, dot: 4, framed: true }, joined: '0px', cut: '14px', slides: 5, editor: 3, wide: false });
    const log = await page.eval(() => ({
      now: document.querySelector('.now').textContent,
      shown: [...document.querySelectorAll('#changes details')].map((d) => [d.querySelector('b').textContent, d.open, d.querySelectorAll('li').length]),
      // Opening an older one shows what it says.
      older: (() => {
        const second = document.querySelectorAll('#changes details')[1];
        second.querySelector('summary').click();
        return second.open && second.querySelector('li').getBoundingClientRect().height > 0;
      })(),
      wide: document.documentElement.scrollWidth > innerWidth,
    }));
    assert.match(log.now, new RegExp(`^Version ${versions[0].number.replaceAll('.', '\\.')}, from \\d+ \\w+ \\d{4}\\.`));
    assert.deepEqual(log.shown, versions.slice(0, 8).map((v, n) => [v.number, n === 0, v.groups.reduce((sum, g) => sum + g.items.length, 0)]));
    assert.ok(log.older && !log.wide, JSON.stringify(log));
  });

  await test('the editor starts with nothing behind it', async () => {
    await openEditor();
    const state = await page.eval(async () => {
      const { api } = await import('/js/api.js');
      const status = await api.status();
      return { hosted: status.hosted, slides: status.limits.max_slides, items: window.opencarousel.library.items.length, title: document.title };
    });
    assert.deepEqual(state, { hosted: true, slides: 20, items: 0, title: 'Untitled carousel – OpenCarousel' });
  });

  await test('photos are kept in the browser, and so is the project', async () => {
    await page.eval(async () => {
      const [{ api }, { pollLibrary }, m] = await Promise.all([import('/js/api.js'), import('/js/media.js'), import('/js/model.js')]);
      await api.samples();
      // A picture with a see-through border, as a sticker has.
      const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 300 });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#e0503a';
      ctx.fillRect(100, 60, 200, 150);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      await api.import(new File([blob], 'sticker.png', { type: 'image/png' }));
      await api.import(new File([blob], 'sticker.png', { type: 'image/png' }));
      await pollLibrary();
      const o = window.opencarousel;
      const [a, b] = o.library.items;
      o.commands.addElements([
        m.media({ x: 80, y: 150, w: 1500, h: 1050 }, a.path, a.kind),
        m.media({ x: 1700, y: 150, w: 1400, h: 1050 }, b.path, b.kind),
        m.text({ x: 120, y: 40 }, 'Kept in the browser', { size: 80, weight: 700, color: '#111111' }),
      ], {});
      await o.save();
    });
    const read = () => page.eval(() => {
      const o = window.opencarousel;
      const sticker = o.library.byPath.get('Imported/sticker.png');
      return {
        names: o.library.items.map((i) => i.name), elements: o.store.project.elements.length,
        sample: [o.library.items[0].width, o.library.items[0].height, o.library.items[0].alpha],
        sticker: [sticker.alpha, sticker.trim], thumb: !!document.querySelector('#sidebar img[src^="blob:"], .tiles img[src^="blob:"]'),
      };
    });
    const before = await read();
    assert.equal(before.names.length, 9);
    assert.ok(before.names.includes('sticker 2.png'), 'a second file of the same name gets its own');
    assert.deepEqual(before.sample, [2160, 1440, false]);
    assert.deepEqual(before.sticker, [true, [0.25, 0.2, 0.5, 0.5]]);
    assert.ok(before.thumb, 'the library shows thumbnails');
    await openEditor();
    await page.until(() => window.opencarousel.library.items.length === 9 && window.opencarousel.store.project.elements.length === 3, 'the saved project');
    assert.deepEqual(await read(), before);
  });

  await test('still slides are exported as a ZIP of JPEGs', async () => {
    const out = await exportAll();
    assert.equal(out.downloaded, 'Untitled carousel.zip');
    assert.deepEqual(out.listed, ['01.jpg', '02.jpg', '03.jpg']);
    assert.deepEqual(out.files.map((f) => [f.name, f.width, f.height]), [['01.jpg', 1080, 1350], ['02.jpg', 1080, 1350], ['03.jpg', 1080, 1350]]);
    assert.ok(out.files.every((f) => f.size > 10000), 'the pictures are not empty');
    assert.ok(out.entries === 3 && out.directory, 'the ZIP has a directory');
  });

  await test('a slide with a clip is exported as an MP4 with sound', async () => {
    const able = await page.eval(async () => (await (await import('/js/api.js')).api.status()).ffmpeg);
    if (!able) return console.log('      skipped: this browser can’t encode video');
    await page.eval(async () => {
      const [mb, { api }, { pollLibrary }, m] = await Promise.all([import('/js/vendor/mediabunny.js'), import('/js/api.js'), import('/js/media.js'), import('/js/model.js')]);
      // Four seconds, a new colour every second, with a tone.
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
      const ctx = canvas.getContext('2d');
      const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
      const video = new mb.CanvasSource(canvas, { codec: 'avc', quality: new mb.Quality({ bitrate: 2e6 }) });
      const audio = new mb.AudioBufferSource({ codec: 'aac', quality: new mb.Quality({ bitrate: 128000 }) });
      output.addVideoTrack(video, { frameRate: 30 });
      output.addAudioTrack(audio);
      await output.start();
      for (let n = 0; n < 120; n++) {
        ctx.fillStyle = ['#d02020', '#20a040', '#2040d0', '#d0c020'][Math.floor(n / 30)];
        ctx.fillRect(0, 0, 640, 360);
        await video.add(n / 30, 1 / 30);
      }
      const tone = new AudioBuffer({ length: 48000 * 4, numberOfChannels: 2, sampleRate: 48000 });
      for (let c = 0; c < 2; c++) tone.getChannelData(c).forEach((_, i, d) => { d[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5; });
      await audio.add(tone);
      video.close();
      audio.close();
      await output.finalize();
      const { path } = await api.import(new File([output.target.buffer], 'clip.mp4', { type: 'video/mp4' }));
      await pollLibrary();
      const o = window.opencarousel;
      const item = o.library.byPath.get(path);
      if (!(item.audio && Math.abs(item.duration - 4) < 0.2 && item.width === 640)) throw new Error(`The clip was read wrong: ${JSON.stringify(item)}`);
      // On slide 2, from second 1 to 3 at double speed: one second that loops, green then blue.
      const el = m.media({ x: 1080 + 90, y: 300, w: 900, h: 600 }, path, 'video');
      el.video = { ...m.newVideo(item.duration), start: 1, end: 3, speed: 2, loop: true, muted: false, volume: 1 };
      o.edit((p) => { p.elements = [p.elements[0], el]; });
      await o.save();
    });
    const out = await exportAll();
    assert.deepEqual(out.listed, ['01.jpg', '02.mp4', '03.jpg']);
    assert.deepEqual(out.notes, []);
    const film = out.files[1];
    assert.deepEqual([film.width, film.height, film.codec, film.frames], [1080, 1350, 'avc', 90]);
    assert.equal(film.sound.codec, 'aac');
    assert.equal(film.sound.rate, 48000);
    assert.ok(Math.abs(film.sound.seconds - 3) < 0.1, `the sound lasts ${film.sound.seconds} s`);
    const [r, g, b] = film.pixel;
    assert.ok(b > 150 && r < 90 && g < 110, `half a second in, the clip is blue, not ${film.pixel}`);
  });

  await test('a clip loops without a hitch', async () => {
    const seen = await page.eval(async () => {
      const [mb, { api }, { db }, { pollLibrary }, m, playback] = await Promise.all(['vendor/mediabunny', 'api', 'db', 'media', 'model', 'playback'].map((f) => import(`/js/${f}.js`)));
      // One second that gets brighter with every frame, and sound that lasts longer, as phones record it.
      const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
      const ctx = canvas.getContext('2d');
      const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
      const video = new mb.CanvasSource(canvas, { codec: 'avc', quality: new mb.Quality({ bitrate: 2e6 }) });
      const audio = new mb.AudioBufferSource({ codec: 'aac', quality: new mb.Quality({ bitrate: 128000 }) });
      output.addVideoTrack(video, { frameRate: 30 });
      output.addAudioTrack(audio);
      await output.start();
      for (let n = 0; n < 30; n++) {
        ctx.fillStyle = `rgb(${n * 8} ${n * 8} ${n * 8})`;
        ctx.fillRect(0, 0, 320, 180);
        await video.add(n / 30, 1 / 30);
      }
      await audio.add(new AudioBuffer({ length: 48000 * 1.4, numberOfChannels: 2, sampleRate: 48000 }));
      video.close();
      audio.close();
      await output.finalize();
      const { path } = await api.import(new File([output.target.buffer], 'loop.mp4', { type: 'video/mp4' }));
      await pollLibrary();
      const o = window.opencarousel;
      const { duration } = o.library.byPath.get(path);

      const el = m.media({ x: 0, y: 0, w: 1080, h: 1350 }, path, 'video');
      // A trim from when the length of the sound counted too.
      el.video = m.newVideo(1.4);
      const before = structuredClone(o.store.project.elements);
      o.edit((p) => { p.elements = [el]; });
      const small = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      const watch = async (ms) => {
        const shown = [];
        playback.play([el]);
        for (const from = performance.now(); performance.now() - from < ms;) {
          await new Promise(requestAnimationFrame);
          const picture = playback.liveEnv.picture(el, 320);
          if (!picture) continue;
          small.drawImage(picture, 0, 0, 1, 1);
          const n = Math.round(small.getImageData(0, 0, 1, 1).data[0] / 8);
          if (shown.at(-1) !== n) shown.push(n);
        }
        playback.stop();
        return shown;
      };
      await watch(300);
      const smooth = await watch(3500);

      // A browser that lets nothing but the first <video> play.
      const { play } = HTMLMediaElement.prototype;
      let allowed;
      HTMLMediaElement.prototype.play = function () {
        allowed ??= this;
        return this === allowed ? play.call(this) : Promise.reject(new DOMException('no', 'NotAllowedError'));
      };
      const refused = await watch(3500).finally(() => { HTMLMediaElement.prototype.play = play; });

      // As a version before this one stored it.
      const { measured, ...old } = await db.get('media', path);
      await db.put('media', path, { ...old, duration: 1.4 });
      o.edit((p) => { p.elements = before; });
      await o.save();
      return { duration, measured, path, smooth, refused };
    });
    assert.ok(seen.measured && Math.abs(seen.duration - 1) < 0.02, `the clip lasts as long as its picture, not ${seen.duration} s`);
    // Until the clip gets going, a slow machine still shows the poster frame it rested on.
    const going = (shown) => shown.slice(Math.max(0, shown.findIndex((n) => n <= 2)));
    const passes = (all, shown = going(all)) => shown.flatMap((n, i) => (i && n < shown[i - 1] - 1 ? [[shown[i - 1], n]] : []));
    const turns = passes(seen.smooth);
    assert.ok(turns.length >= 2, `it loops: ${seen.smooth}`);
    // From the last frames straight to the first. The poster, frame 3, has no place between them.
    for (const [last, first] of turns) assert.ok(last >= 26 && first <= 2, `from frame ${last} to ${first}: ${seen.smooth}`);
    assert.ok(passes(seen.refused).length >= 2, `it loops with one <video> too: ${seen.refused}`);
    await openEditor();
    const duration = await page.eval((path) => window.opencarousel.library.byPath.get(path).duration, seen.path);
    assert.ok(Math.abs(duration - 1) < 0.02, `a clip from before is measured again, not ${duration} s`);
  });

  await test('a frame gives up its picture and takes another', async () => {
    const seen = await page.eval(async () => {
      const o = window.opencarousel;
      const [{ LAYOUTS, buildLayout, markSlots }, playback] = await Promise.all(['layouts', 'playback'].map((f) => import(`/js/${f}.js`)));
      const before = structuredClone(o.store.project.elements);
      o.edit((p) => { p.elements = []; });
      o.select([]);
      o.canvas.showSlide(0);
      o.commands.insertLayout(buildLayout(LAYOUTS.find((l) => l.label === '2 × 2 grid')));
      const photos = o.library.items.filter((i) => i.kind === 'photo' && !i.alpha).map((i) => i.path);
      const clip = o.library.items.find((i) => i.kind === 'video').path;
      const [first] = o.store.project.elements;
      [clip, ...photos].slice(0, 4).forEach((path, i) => o.commands.placeMedia([path], { x: 0, y: 0 }, o.store.project.elements[i]));
      const frames = async (n = 2) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); };
      const draws = async () => {
        const drawn = o.canvas.stats.frames;
        o.canvas.invalidate();
        await frames(3);
        return o.canvas.stats.frames > drawn;
      };

      // Emptying a clip while it plays used to stop the canvas for good.
      o.select([first.id]);
      playback.play([first]);
      await frames(6);
      const played = o.anyPlaying();
      let button;
      for (let i = 0; i < 100 && !button; i++) {
        await frames(1);
        button = [...document.querySelectorAll('#inspector button')].find((b) => b.textContent === 'Empty frame');
      }
      button.click();
      await frames();
      const emptied = { played, src: first.src, playing: o.anyPlaying(), draws: await draws() };
      // And so did giving it a photo.
      o.undo();
      const [again, second] = o.store.project.elements;
      playback.play([again]);
      await frames(6);
      o.commands.placeMedia([photos[4]], { x: 0, y: 0 }, again);
      await frames();
      const swapped = { src: again.src, playing: o.anyPlaying(), draws: await draws() };

      // Delete leaves the frame, for the next picture to be dropped on.
      const box = (el) => [el.src, el.x, el.y, el.w, el.h];
      const filled = box(second);
      o.select([second.id]);
      o.commands.removeSelected();
      const left = { count: o.store.project.elements.length, box: box(second), selected: [...o.store.selection].join() === second.id };
      const canvas = document.getElementById('canvas');
      const r = canvas.getBoundingClientRect();
      const { view } = o.canvas;
      const data = new DataTransfer();
      data.setData('application/x-opencarousel-media', photos[5]);
      const at = { clientX: r.left + (second.x + second.w / 2 - view.x) * view.zoom, clientY: r.top + (second.y + second.h / 2 - view.y) * view.zoom };
      for (const type of ['dragover', 'drop']) canvas.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, ...at }));
      const dropped = { count: o.store.project.elements.length, box: box(second) };
      // The second time it goes.
      o.commands.removeSelected();
      o.commands.removeSelected();
      const gone = o.store.project.elements.length;

      // A project from before frames were marked, with a photo of its own next to the layout.
      const old = structuredClone(o.store.project);
      old.elements.push({ ...structuredClone(old.elements[0]), x: 2300, y: 222, w: 648, h: 431 });
      for (const el of old.elements) delete el.slot;
      const marked = markSlots(old).elements.map((el) => el.slot);

      o.edit((p) => { p.elements = before; });
      await o.save();
      return { emptied, swapped, filled, left, dropped, gone, marked, photos };
    });
    assert.deepEqual(seen.emptied, { played: true, src: null, playing: false, draws: true });
    assert.deepEqual(seen.swapped, { src: seen.photos[4], playing: false, draws: true });
    assert.deepEqual(seen.left, { count: 4, box: [null, ...seen.filled.slice(1)], selected: true });
    assert.deepEqual(seen.dropped, { count: 4, box: [seen.photos[5], ...seen.filled.slice(1)] }, 'the new picture fills the frame');
    assert.equal(seen.gone, 3);
    assert.deepEqual(seen.marked, [true, true, true, false]);
  });

  await test('a file can be removed from the library', async () => {
    const left = await page.eval(async () => {
      const [{ api }, { pollLibrary }] = await Promise.all([import('/js/api.js'), import('/js/media.js')]);
      await api.media.remove('Imported/sticker 2.png');
      await pollLibrary();
      return window.opencarousel.library.items.some((i) => i.name === 'sticker 2.png');
    });
    assert.equal(left, false);
    await openEditor();
    assert.equal(await page.eval(() => window.opencarousel.library.byPath.has('Imported/sticker 2.png')), false);
  });
  await test('an iPhone photo is kept as a JPEG', async () => {
    if (process.platform !== 'darwin') return console.log('      skipped: only a Mac can make the HEIC');
    const dir = mkdtempSync(join(tmpdir(), 'opencarousel-heic-'));
    let heic;
    try {
      // Display P3, as iPhones do. There this green has other numbers, about 89, 158, 97.
      const png = await page.eval(async () => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 400 });
        const ctx = canvas.getContext('2d', { colorSpace: 'display-p3' });
        ctx.fillStyle = 'color(display-p3 1 0 0)';
        ctx.fillRect(0, 0, 300, 400);
        ctx.fillStyle = 'rgb(60 160 90)';
        ctx.fillRect(300, 0, 300, 400);
        return canvas.toDataURL('image/png').split(',')[1];
      });
      writeFileSync(join(dir, 'a.png'), Buffer.from(png, 'base64'));
      execFileSync('sips', ['-s', 'format', 'heic', join(dir, 'a.png'), '--out', join(dir, 'a.heic')], { stdio: 'ignore' });
      heic = readFileSync(join(dir, 'a.heic')).toString('base64');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const seen = await page.eval(async (base64) => {
      const { api, originalOf } = await import('/js/api.js');
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      // Safari would open it by itself. Take the way that Chrome, Edge and Firefox need.
      const { isHeic } = await import('/js/heic.js');
      const file = new File([bytes], 'IMG_0001.HEIC');
      const { path } = await api.import(file);
      const kept = originalOf(path);
      const bitmap = await createImageBitmap(kept);
      const canvas = new OffscreenCanvas(600, 400);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const at = (x) => [...ctx.getImageData(x, 200, 1, 1).data].slice(0, 3);
      return { heic: await isHeic(file), path, type: kept.type, size: [bitmap.width, bitmap.height], left: at(150), right: at(450) };
    }, heic);
    assert.deepEqual([seen.heic, seen.path, seen.type, seen.size], [true, 'Imported/IMG_0001.jpg', 'image/jpeg', [600, 400]]);
    const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 14);
    assert.ok(near(seen.left, [255, 0, 0]), `red stays red, not ${seen.left}`);
    assert.ok(near(seen.right, [60, 160, 90]), `green is converted from P3, not ${seen.right}`);
  });

  await test('every project can be found', async () => {
    const seen = await page.eval(async () => {
      const { api } = await import('/js/api.js');
      for (let i = 1; i <= 15; i++) await api.projects.save(`Client ${i}`, structuredClone(window.opencarousel.store.project));
      const click = async (el) => {
        el.click();
        await new Promise((r) => setTimeout(r, 200));
      };
      await click(document.querySelector('#topbar .project'));
      const inMenu = document.querySelectorAll('.menu [role=menuitemcheckbox]').length;
      await click([...document.querySelectorAll('.menu button')].find((b) => b.textContent.startsWith('All ')));
      const rows = () => [...document.querySelectorAll('.projects button')].filter((b) => !b.hidden);
      const all = rows().length;
      const search = document.querySelector('dialog input[type=search]');
      search.value = 'client 1';
      search.dispatchEvent(new Event('input'));
      const found = rows().length;
      await click(rows().find((b) => b.textContent.startsWith('Client 1') && !/Client 1\d/.test(b.querySelector('span').textContent)));
      return { inMenu, all, found, open: window.opencarousel.store.name };
    });
    assert.deepEqual(seen, { inMenu: 12, all: 16, found: 7, open: 'Client 1' });
  });

  await test('a second tab takes a project over without losing anything', async () => {
    const seen = await page.eval(async () => {
      const [{ api }, m] = await Promise.all([import('/js/api.js'), import('/js/model.js')]);
      const until = async (f) => {
        for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 50));
        return !!f();
      };
      const count = async () => (await api.projects.load('Client 1')).elements.length;
      const o = window.opencarousel;
      const before = await count();
      // Not saved yet when the other tab asks for the project.
      o.edit((p) => p.elements.push(m.text({ x: 0, y: 0 }, 'from the first tab')));
      const w = window.open('/app/');
      const ready = await until(() => w.opencarousel?.store.project && w.document.documentElement.dataset.ready === 'true');
      const taken = { name: w.opencarousel.store.name, elements: w.opencarousel.store.project.elements.length };
      const aside = await until(() => document.querySelector('.elsewhere'));
      // Whatever still happens in the first tab is not saved over the second.
      o.edit((p) => { p.elements = []; });
      await o.save();
      w.opencarousel.edit((p) => p.elements.push(m.text({ x: 0, y: 0 }, 'from the second tab')));
      await w.opencarousel.save();
      const after = await count();
      const secondAside = !!w.document.querySelector('.elsewhere');
      // Two different projects are fine side by side.
      await w.opencarousel.openProject('Client 2');
      w.close();
      return { ready, taken, aside, before, after, secondAside };
    });
    assert.deepEqual(seen, {
      ready: true, taken: { name: 'Client 1', elements: seen.before + 1 }, aside: true, before: seen.before, after: seen.before + 2, secondAside: false,
    });
    await openEditor();
    assert.equal(await page.eval(() => !!document.querySelector('.elsewhere')), false);
  });

  await test('a copy brings back the project and its files', async () => {
    const seen = await page.eval(async () => {
      const [{ api, originalOf }, { pollLibrary }, m] = await Promise.all([import('/js/api.js'), import('/js/media.js'), import('/js/model.js')]);
      const o = window.opencarousel;
      const photo = o.library.items.find((i) => i.kind === 'photo');
      const clip = o.library.items.find((i) => i.kind === 'video');
      const project = m.newProject(2);
      project.elements = [m.media({ x: 0, y: 0 }, photo.path), ...(clip ? [{ ...m.media({ x: 1080, y: 0 }, clip.path, 'video'), video: m.newVideo(2) }] : [])];
      project.background = { type: 'blur', src: photo.path, blur: 60, dim: 15, color: '#888888' };
      let file;
      const make = URL.createObjectURL;
      URL.createObjectURL = (b) => {
        file = b;
        return make.call(URL, b);
      };
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = () => {};
      const saved = await api.copies.save('Beach: day 1', project);
      Object.assign(URL, { createObjectURL: make });
      HTMLAnchorElement.prototype.click = click;

      const sizes = project.elements.map((e) => originalOf(e.src).size);
      // As on another computer: none of the files are there.
      for (const e of project.elements) await api.media.remove(e.src);
      const back = await api.copies.open(new File([file], saved.file));
      await pollLibrary();
      const again = await api.copies.open(new File([file], saved.file));
      // Without one of its files, it says so and doesn't pick another.
      const { unzip, zip } = await import('/js/zip.js');
      const parts = [...await unzip(file)].filter(([name]) => !name.startsWith('media/1 ')).map(([name, blob]) => ({ name, blob }));
      const partial = await api.copies.open(new File([await zip(parts)], 'partial.opencarousel'));
      const broken = await api.copies.open(new File([file.slice(0, file.size - 100)], 'broken.opencarousel')).catch((e) => e.message);
      return {
        saved, name: back.name, notes: back.notes, sizes,
        restored: back.project.elements.map((e) => originalOf(e.src)?.size),
        background: !!originalOf(back.project.background.src),
        same: JSON.stringify(again.project) === JSON.stringify(back.project), broken,
        partial: [partial.notes.length, partial.project.elements[0].src.startsWith('Missing/')],
      };
    });
    assert.deepEqual(seen.saved, { file: 'Beach  day 1.opencarousel', notes: [] });
    assert.deepEqual([seen.name, seen.notes, seen.background, seen.same], ['Beach: day 1', [], true, true]);
    assert.deepEqual(seen.restored, seen.sizes);
    assert.deepEqual(seen.partial, [1, true]);
    assert.match(seen.broken, /not a copy saved by OpenCarousel, or it is incomplete/);
  });

  await test('without a video encoder the photo slides are still exported', async () => {
    const seen = await page.eval(async () => {
      const [{ api }, m, { openExport }] = await Promise.all([import('/js/api.js'), import('/js/model.js'), import('/js/export.js')]);
      const o = window.opencarousel;
      const clip = o.library.items.find((i) => i.kind === 'video');
      if (!clip) return null;
      o.edit((p) => {
        p.slides = [m.newSlide(), m.newSlide(), m.newSlide()];
        p.elements = [{ ...m.media({ x: 1090, y: 10 }, clip.path, 'video'), video: m.newVideo(2) }];
      });
      const status = { ...await api.status(), ffmpeg: null, noVideo: 'No video here.' };
      openExport(status);
      const box = document.querySelector('dialog');
      const warning = box.querySelector('.warn').textContent;
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = () => {};
      box.querySelector('.primary').click();
      for (let i = 0; i < 100 && !/Saved/.test(box.textContent); i++) await new Promise((r) => setTimeout(r, 50));
      HTMLAnchorElement.prototype.click = click;
      const done = box.textContent;
      const url = box.querySelector('a[download]').href;
      const { unzip } = await import('/js/zip.js');
      const files = [...(await unzip(await (await fetch(url)).blob())).keys()];
      box.close();
      // It leaves the page when its close event arrives, which a busy machine delivers late.
      for (let i = 0; i < 100 && box.isConnected; i++) await new Promise((r) => setTimeout(r, 20));
      o.edit((p) => { p.slides = [p.slides[1]]; p.elements.forEach((e) => { e.x -= 1080; }); });
      openExport(status);
      const only = document.querySelector('dialog .primary').disabled;
      document.querySelector('dialog').close();
      return { warning, note: /Slide 2 has a clip and is left out/.test(done), files, only };
    });
    if (!seen) return console.log('      skipped: this browser can’t encode video');
    assert.deepEqual(seen, { warning: 'Slide 2 has a clip and is left out. No video here.', note: true, files: ['01.jpg', '03.jpg'], only: true });
  });
} finally {
  await page.close();
  server.kill();
  await new Promise((r) => server.on('exit', r));
}
console.log(failed ? `${failed} failed` : 'All good');
process.exit(failed ? 1 : 0);
