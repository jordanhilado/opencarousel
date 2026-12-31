// SPDX-License-Identifier: MIT OR Apache-2.0
// Reads CHANGELOG.md and turns it into the list of versions on the landing
// page. The file is the only place where changes are written down, so the
// page can't say anything else. A line this doesn't understand stops the
// build: better than leaving it out without a word.

const KINDS = ['New', 'Improved', 'Fixed'];
// Versions on the page. Older ones are a link away.
const SHOWN = 8;
const FILE = 'https://github.com/jordanhilado/opencarousel/blob/main/CHANGELOG.md';

/** The versions in CHANGELOG.md, newest first: { number, date, summary, groups: [{ kind, items }] }. */
export function parse(text) {
  const versions = [];
  let version = null;
  let items = null;
  // What a line without a mark of its own continues.
  let open = null;
  text.split(/\r?\n/).forEach((line, i) => {
    const fail = (why) => { throw new Error(`CHANGELOG.md, line ${i + 1}: ${why}`); };
    if (line.startsWith('## ')) {
      const [, number, date] = line.match(/^## (\d+\.\d+\.\d+) - (\d{4}-\d{2}-\d{2})$/) ?? fail('a version is written as “## 1.2.3 - 2026-12-31”');
      if (Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) fail(`${date} is not a date`);
      const newer = versions.at(-1);
      if (newer && order(newer.number, number) <= 0) fail(`${number} comes after ${newer.number}, but the newest version is first`);
      if (newer && newer.date < date) fail(`${number} is dated after the newer ${newer.number}`);
      version = { number, date, summary: '', groups: [] };
      versions.push(version);
      items = open = null;
    } else if (!version) {
      // What the file says about itself, above the first version.
    } else if (line.startsWith('### ')) {
      const kind = line.slice(4);
      if (!KINDS.includes(kind)) fail(`“${kind}” is not one of ${KINDS.join(', ')}`);
      if (version.groups.some((g) => g.kind === kind)) fail(`${version.number} has “${kind}” twice`);
      items = [];
      version.groups.push({ kind, items });
      open = null;
    } else if (line.startsWith('- ')) {
      if (!items) fail('an item needs a heading above it, such as “### Fixed”');
      items.push(line.slice(2).trim());
      open = 'item';
    } else if (!line.trim()) {
      open = null;
    } else if (open === 'item' && line.startsWith('  ')) {
      items[items.length - 1] += ` ${line.trim()}`;
    } else if (!items && !line.startsWith(' ') && (open === 'summary' || !version.summary)) {
      version.summary += `${version.summary ? ' ' : ''}${line.trim()}`;
      open = 'summary';
    } else {
      fail('this line belongs to nothing. Items start with “- ” and go on indented by two spaces');
    }
  });
  if (!versions.length) throw new Error('CHANGELOG.md has no versions');
  for (const v of versions) {
    if (!v.summary) throw new Error(`CHANGELOG.md: ${v.number} needs a sentence under its heading that sums it up`);
    if (!v.groups.length || v.groups.some((g) => !g.items.length)) throw new Error(`CHANGELOG.md: ${v.number} has a heading with nothing under it, or no items at all`);
  }
  return versions;
}

function order(a, b) {
  const [x, y] = [a, b].map((n) => n.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The little Markdown the file uses: `code`, **bold** and links. */
function inline(text) {
  return text.split(/(`[^`]+`)/).map((part) => {
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return `<code>${escape(part.slice(1, -1))}</code>`;
    return escape(part.replace(/'/g, '’'))
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
      .replace(/(^|[\s(])(https:\/\/[^\s<]*[^\s<.,)])/g, (_, before, url) => `${before}<a href="${url}">${url.replace(/^https:\/\//, '')}</a>`);
  }).join('');
}

const day = (date) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(date));

/** What the landing page shows: the line under its buttons, and the list of versions. */
export function changes(text) {
  const versions = parse(text);
  const [newest] = versions;
  const list = versions.slice(0, SHOWN).map((v, i) => `<details${i ? '' : ' open'}>
            <summary><span class="which"><b>${v.number}</b><time datetime="${v.date}">${day(v.date)}</time></span><span class="gist">${inline(v.summary)}</span></summary>
${v.groups.map((g) => `            <div class="kind"><h3>${g.kind}</h3><ul>
${g.items.map((item) => `              <li>${inline(item)}</li>`).join('\n')}
            </ul></div>`).join('\n')}
          </details>`).join('\n          ');
  const older = versions.length > SHOWN ? `\n        <p class="older"><a href="${FILE}">Older versions, on GitHub</a></p>` : '';
  return {
    version: newest.number,
    now: `<p class="now">Version ${newest.number}, from ${day(newest.date)}. <a href="#changes">See what’s new</a></p>`,
    list: `<div class="log">\n          ${list}\n        </div>${older}`,
  };
}
