#!/usr/bin/env node
// SPDX-License-Identifier: MIT OR Apache-2.0
// Retakes the pictures in docs/images that show the hosted build, all from one
// carousel made with the sample photos:
//
//     editor-web.png   the editor, for the landing page and the README
//     preview.png      the phone preview
//     strip.jpg        the photos of the landing page's carousel; its words are in index.html
//     share.jpg        what a link to the site shows in a message or a post
//
// Run it after the editor's look, the carousel or the sample photos change.
//
//     node site/screenshot.mjs
//
// It needs Node 22+ and Chrome, and installs nothing.

import { spawn } from 'node:child_process';
import { cpSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../tests/browser/cdp.mjs';

const site = dirname(fileURLToPath(import.meta.url));
const server = spawn(process.execPath, [join(site, 'serve.mjs'), '--port', '7992'], { stdio: ['ignore', 'pipe', 'inherit'] });
const url = await new Promise((resolve, reject) => {
  let out = '';
  server.stdout.on('data', (d) => {
    out += d;
    const m = out.match(/http:\/\/127\.0\.0\.1:\d+/);
    if (m) resolve(m[0]);
  });
  server.on('exit', () => reject(new Error(`The server quit: ${out}`)));
});

const pictures = join(site, '../docs/images');
function keep(name, data) {
  writeFileSync(join(pictures, name), data);
  console.log(`Wrote docs/images/${name}, ${Math.round(data.length / 1000)} kB`);
}
const settle = () => new Promise((r) => setTimeout(r, 800));

// 2160 x 1215 pixels, as the other pictures of the editor.
const page = await launch({ width: 1440, height: 810, scale: 1.5 });
try {
  await page.goto(`${url}/app/`);
  await page.until(() => window.opencarousel?.store.project && document.querySelector('#stage canvas'), 'the editor');
  const strip = await page.eval(async () => {
    const [{ api }, { pollLibrary }, m, { renderSlide }] = await Promise.all([import('/js/api.js'), import('/js/media.js'), import('/js/model.js'), import('/js/export.js')]);
    await api.samples();
    await pollLibrary();
    const photo = (name, box, more = {}) => ({ ...m.media(box, `Imported/Sample ${name}.jpg`, 'photo'), ...more });
    const white = { color: '#ffffff' };
    const project = m.newProject(5);
    const photos = [
      // Cropped so that the two of them walk above the title.
      photo('surfers', { x: 0, y: 0, w: 1620, h: 1350 }, { crop: { ...m.newCrop(), zoom: 1.45, x: 0.3, y: 1 } }),
      photo('coast road', { x: 1620, y: 0, w: 540, h: 675 }),
      photo('shoreline', { x: 1620, y: 675, w: 540, h: 675 }),
      photo('surf', { x: 2160, y: 0, w: 540, h: 1350 }),
      photo('beach fire', { x: 2700, y: 0, w: 1620, h: 1350 }),
      photo('sundown', { x: 4320, y: 0, w: 1080, h: 1350 }),
    ];
    const print = photo('wave', { x: 3960, y: 320, w: 600, h: 720, rot: 7 }, { mask: 'polaroid', shadow: m.softShadow() });
    // The landing page draws the words itself, so they stay sharp at any size.
    project.elements = [...photos, print];
    const whole = Object.assign(document.createElement('canvas'), { width: 3240, height: 810 });
    const ctx = whole.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    for (let i = 0; i < 5; i++) ctx.drawImage(await renderSlide(project, i), i * 648, 0, 648, 810);

    project.elements = [
      ...photos,
      m.text({ x: 84, y: 830 }, 'LAST SUMMER', { ...white, font: 'Anton', size: 268, weight: 400 }),
      m.text({ x: 92, y: 1130 }, 'a week on the coast, with everyone', { ...white, font: 'Instrument Serif', size: 100, weight: 400, italic: true }),
      m.text({ x: 2800, y: 150 }, 'Golden hour', { ...white, font: 'Anton', size: 220, weight: 400 }),
      m.text({ x: 2806, y: 400 }, 'every single evening', { ...white, font: 'Instrument Serif', size: 96, weight: 400, italic: true }),
      print,
      m.text({ x: 4700, y: 1090 }, 'until next year', { font: 'Inter', size: 50, weight: 700 }, { bg: { ...m.newTextBackground(), color: '#ffffff', radius: 46, padX: 40, padY: 18 } }),
    ];
    await api.projects.save('Last summer', project);
    await window.opencarousel.openProject('Last summer');
    await document.fonts.ready;
    // The print across slides 4 and 5 is selected, so the panel on the right has something to show.
    window.opencarousel.select([print.id]);
    window.opencarousel.canvas.zoomToFit();
    return whole.toDataURL('image/jpeg', 0.82).split(',')[1];
  });
  await page.until(() => [...document.querySelectorAll('.tiles img')].every((i) => i.complete) && document.fonts.status === 'loaded', 'the pictures');
  await settle();
  keep('strip.jpg', Buffer.from(strip, 'base64'));
  keep('editor-web.png', await page.screenshot());

  await page.eval(() => document.querySelector('#preview-button').click());
  await page.until(() => document.querySelector('dialog[open] canvas'), 'the preview');
  // It opens on the slide in view, the third. Back to the first.
  for (let i = 0; i < 2; i++) {
    await page.key('ArrowLeft');
    await settle();
  }
  keep('preview.png', await page.screenshot());

  // The link picture is laid out on the landing page, for its fonts and its strip.
  cpSync(join(pictures, 'strip.jpg'), join(site, '../dist/images/strip.jpg'));
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  await page.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.goto(`${url}/`);
  await page.until(() => document.readyState === 'complete' && document.querySelector('.strip'), 'the landing page');
  await page.eval(async () => {
    const slide = (i) => `<svg viewBox="${i * 1080} 0 1080 1350" style="flex:none;width:258px;height:322px;border-radius:6px"><use href="#strip" width="5400" height="1350"/></svg>`;
    document.body.innerHTML = `${document.querySelector('.defs').outerHTML}
      <div style="position:fixed;inset:0;overflow:hidden;background:#101112">
        <div style="position:absolute;left:56px;top:50px;display:flex;align-items:center;gap:14px;font:650 34px Inter"><img src="/icon.svg" width="46" height="46">OpenCarousel</div>
        <h1 style="position:absolute;left:53px;top:112px;max-width:none;white-space:nowrap;font-size:88px;line-height:1">Design a carousel as one wide picture.</h1>
        <div style="position:absolute;left:56px;top:240px;display:flex;gap:10px">${[0, 1, 2, 3, 4].map(slide).join('')}</div>
      </div>`;
    await Promise.all(['88px "Instrument Serif"', 'italic 30px "Instrument Serif"', '30px Anton', '650 34px Inter', '700 20px Inter'].map((f) => document.fonts.load(f)));
  });
  await settle();
  keep('share.jpg', Buffer.from((await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 })).data, 'base64'));
  if (page.errors.length) throw new Error(page.errors.join('\n'));
} finally {
  await page.close();
  server.kill();
}
