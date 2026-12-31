// SPDX-License-Identifier: MIT OR Apache-2.0
// Hosted build only: a project as one file, with everything it uses. It is a
// backup, and the way to another browser or computer. The file is a ZIP:
//
//     project.json     { app, copy, name, project, media, fonts }
//     media/…          the photos and clips, as they are in the library
//     fonts/…          the fonts the visitor added, where the project uses them

import { importFile, originalOf, storedFonts } from './api.js';
import { library } from './media.js';
import { normalize } from './model.js';
import { addFont } from './fonts.js';
import { download } from './download.js';
import { unzip, zip } from './zip.js';

const EXTENSION = '.opencarousel';
const COPY = 1;

/** Everything in a project that names a file of the library. */
const holders = (project) => [...project.elements, project.background, ...project.slides.map((s) => s.bg)].filter((o) => o?.src);

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export async function save(name, project) {
  const notes = [];
  const sources = [...new Set(holders(project).map((o) => o.src))];
  const missing = sources.filter((src) => !originalOf(src));
  if (missing.length) notes.push(`${count(missing.length, 'file is', 'files are')} no longer in the library, so not in the copy: ${missing.map((s) => s.split('/').pop()).join(', ')}`);

  const files = [];
  const media = sources.filter((src) => originalOf(src)).map((src, i) => {
    const blob = originalOf(src);
    const item = library.byPath.get(src);
    const file = `media/${i + 1} ${item.name}`;
    files.push({ name: file, blob });
    return { src, file, name: item.name, type: blob.type, modified: item.modified };
  });
  const text = JSON.stringify(project);
  const used = (await storedFonts()).filter((f) => text.includes(JSON.stringify(f.family)));
  for (const f of used) files.push({ name: `fonts/${f.file}`, blob: f.bytes });

  const about = { app: 'OpenCarousel', copy: COPY, name, project, media, fonts: used.map((f) => f.file) };
  const archive = await zip([{ name: 'project.json', blob: new Blob([JSON.stringify(about)]) }, ...files]);
  const file = `${name.replace(/[\u0000-\u001f/\\:*?"<>|]/g, ' ').trim() || 'Carousel'}${EXTENSION}`;
  download(new Blob([archive], { type: 'application/octet-stream' }), file);
  return { file, notes };
}

/** Adds the files of a copy to the library. The project itself is the caller's to save. */
export async function open(file) {
  const wrong = new Error(`“${file.name}” is not a copy saved by OpenCarousel, or it is incomplete.`);
  const entries = await unzip(file).catch(() => { throw wrong; });
  const about = await entries.get('project.json')?.text().then(JSON.parse).catch(() => null);
  if (about?.app !== 'OpenCarousel' || !Array.isArray(about.media)) throw wrong;
  if (about.copy > COPY) throw new Error('This copy was made with a newer version of OpenCarousel. Reload the page, then try again.');
  const project = normalize(about.project);

  const notes = [];
  const paths = new Map();
  for (const m of about.media) {
    const blob = entries.get(m.file);
    // As when files are added by hand: the same name and size is the same file.
    const known = blob && library.items.find((i) => i.name === m.name && i.size === blob.size);
    try {
      if (!blob) throw new Error(`${m.name} is missing from the copy.`);
      paths.set(m.src, known?.path ?? (await importFile(new File([blob], m.name, { type: m.type, lastModified: m.modified }))).path);
    } catch (e) {
      notes.push(e.message);
    }
  }
  // A file that didn't make it must not turn into another one that has its name here.
  for (const o of holders(project)) o.src = paths.get(o.src) ?? `Missing/${o.src.split('/').pop()}`;

  const have = new Set((await storedFonts()).map((f) => f.file));
  for (const name of about.fonts ?? []) {
    const blob = entries.get(`fonts/${name}`);
    if (!blob || have.has(name)) continue;
    await addFont(new File([blob], name)).catch((e) => notes.push(e.message));
  }
  return { name: String(about.name || 'Carousel').slice(0, 80), project, notes };
}
