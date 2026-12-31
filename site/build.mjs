#!/usr/bin/env node
// SPDX-License-Identifier: MIT OR Apache-2.0
// Assembles the hosted site in dist/: the editor from web/ with its server
// replaced by site/backend/, and the landing page from site/public/.
//
//     node site/build.mjs
//
// It needs Node 22+ and nothing else. Cloudflare Pages runs the same command.

import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changes } from './changelog.mjs';

const site = dirname(fileURLToPath(import.meta.url));
const root = join(site, '..');
export const out = join(root, 'dist');

const DESCRIPTION = 'Design seamless Instagram carousels in your browser. Your photos and clips never leave your computer.';
// What a link to the site looks like in a message or a post. iMessage and others
// want the picture's full address.
const ADDRESS = 'https://opencarousel.pages.dev';
const share = (path) => `<meta property="og:site_name" content="OpenCarousel">
  <meta property="og:title" content="OpenCarousel: Seamless Instagram carousels">
  <meta property="og:description" content="Design a carousel as one wide picture. Free, no account, and your files never leave your computer.">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${ADDRESS}${path}">
  <meta property="og:image" content="${ADDRESS}/images/share.jpg">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="A carousel of beach photos, with its title running from the first slide into the second.">
  <meta name="twitter:card" content="summary_large_image">`;
const SMALL_SCREEN = `<div id="small-screen">
    <img src="/icon.svg" alt="" width="44" height="44">
    <h1>OpenCarousel needs more room</h1>
    <p>The editor is made for a computer screen. Open this page on a laptop or desktop, or make the window wider.</p>
    <a href="/">Back to the start page</a>
  </div>
  `;

function replaceOnce(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`A page changed: expected exactly one ${JSON.stringify(from)}`);
  return text.replace(from, to);
}

export function build() {
  rmSync(out, { recursive: true, force: true });
  cpSync(join(root, 'web'), out, { recursive: true });

  // The editor moves to /app/. Its files keep their absolute paths.
  let page = readFileSync(join(out, 'index.html'), 'utf8');
  rmSync(join(out, 'index.html'));
  page = replaceOnce(page, '<title>OpenCarousel</title>', `<title>OpenCarousel</title>\n  <meta name="description" content="${DESCRIPTION}">\n  ${share('/app/')}`);
  page = replaceOnce(page, '<link rel="stylesheet" href="/style.css">', '<link rel="stylesheet" href="/style.css">\n  <link rel="stylesheet" href="/hosted.css">');
  page = replaceOnce(page, '<noscript>', `${SMALL_SCREEN}<noscript>`);
  mkdirSync(join(out, 'app'));
  writeFileSync(join(out, 'app/index.html'), page);

  // The browser takes over what the local server does. api.js is replaced.
  cpSync(join(site, 'backend'), join(out, 'js'), { recursive: true });
  mkdirSync(join(out, 'js/vendor'));
  for (const file of ['mediabunny.js', 'MEDIABUNNY-LICENSE.txt', 'libheif.js', 'libheif.wasm', 'LIBHEIF-LICENSE.txt']) {
    cpSync(join(site, 'vendor', file), join(out, 'js/vendor', file));
  }

  cpSync(join(site, 'public'), out, { recursive: true });
  // The landing page says which version this is and what changed, as CHANGELOG.md has it.
  const log = changes(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'));
  const cargo = readFileSync(join(root, 'Cargo.toml'), 'utf8').match(/^version = "(.+)"$/m)[1];
  if (cargo !== log.version) throw new Error(`Cargo.toml says version ${cargo}, and the newest in CHANGELOG.md is ${log.version}`);
  const landing = join(out, 'index.html');
  let start = replaceOnce(readFileSync(landing, 'utf8'), '<!-- share -->', share('/'));
  start = replaceOnce(start, '<!-- version -->', log.now);
  start = replaceOnce(start, '<!-- changes -->', log.list);
  writeFileSync(landing, start);
  mkdirSync(join(out, 'images'));
  cpSync(join(root, 'docs/images/editor-web.png'), join(out, 'images/editor.png'));
  for (const picture of ['strip.jpg', 'share.jpg']) cpSync(join(root, 'docs/images', picture), join(out, 'images', picture));
  cpSync(join(root, 'config/limits.json'), join(out, 'limits.json'));
  for (const licence of ['LICENSE-MIT', 'LICENSE-APACHE']) cpSync(join(root, licence), join(out, `${licence}.txt`));
  return out;
}

function sizeOf(dir) {
  let [files, bytes] = [0, 0];
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    files++;
    bytes += statSync(join(entry.parentPath, entry.name)).size;
  }
  return { files, bytes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { files, bytes } = sizeOf(build());
  console.log(`dist/: ${files} files, ${(bytes / 1e6).toFixed(1)} MB`);
}
