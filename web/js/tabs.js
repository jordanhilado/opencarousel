// SPDX-License-Identifier: MIT OR Apache-2.0
// One project, one tab. Two tabs that both save a project would undo each
// other's work, so the tab that opens it last takes it over, and the other one
// saves what it has and steps aside.

import { pause, save, store } from './store.js';
import { stopEditing } from './textedit.js';
import { button, h } from './ui.js';

const WAIT = 3000;
const channel = navigator.locks && 'BroadcastChannel' in globalThis ? new BroadcastChannel('opencarousel') : null;
const lockName = (key) => `opencarousel/${key}`;

/** The project this tab may save: { key, release }. */
let mine = null;

/** Asks for the project `key`. Resolves once no other tab will save it any more. */
export async function claim(key) {
  if (!channel || mine?.key === key) return mine?.key === key ? mine : { key, release() {} };
  const lock = { key };
  const released = new Promise((resolve) => { lock.release = resolve; });
  const request = (options) => new Promise((resolve, reject) => {
    let held = false;
    navigator.locks.request(lockName(key), options, (granted) => {
      held = !!granted;
      resolve(held);
      return granted ? released : undefined;
    // Rejects when it wasn't granted in time, or later, when another tab took it without waiting.
    }).catch((e) => (held ? lost(lock) : reject(e)));
  });
  if (await request({ ifAvailable: true })) return lock;
  channel.postMessage({ claim: key });
  try {
    await request({ signal: AbortSignal.timeout(WAIT) });
  } catch {
    // The other tab is asleep. It saved when it was hidden, so there is nothing to wait for.
    await request({ steal: true });
  }
  return lock;
}

/** Makes `lock` this tab's project and lets go of the one before. */
export function keep(lock) {
  if (mine === lock) return;
  mine?.release();
  mine = lock;
}

/** Lets go of a claim that came to nothing. */
export const drop = (lock) => lock !== mine && lock.release();

function lost(lock) {
  if (mine === lock) stepAside();
}

function stepAside() {
  mine = null;
  pause();
  for (const box of document.querySelectorAll('dialog[open]')) box.close();
  for (const el of document.body.children) el.inert = true;
  // Shortcuts would change a project that is no longer saved.
  addEventListener('keydown', (e) => e.stopImmediatePropagation(), true);
  const here = button('Use it here', () => location.reload(), { className: 'button primary' });
  document.body.append(h('div.elsewhere', { role: 'alertdialog', 'aria-label': 'Open in another tab' },
    h('div', {},
      h('h2', {}, `“${store.name}” is open in another tab`),
      h('p', {}, `${store.saved === 'saved' ? 'Your work is saved.' : 'Your last changes here couldn’t be saved.'} Only one tab can change a project at a time, so that neither undoes the other.`),
      here)));
  here.focus();
}

channel?.addEventListener('message', async ({ data }) => {
  const lock = mine;
  if (!lock || data.claim !== lock.key) return;
  stopEditing();
  await save();
  // If it couldn't be saved, this tab still has the only copy: leave it to the other to insist.
  if (mine !== lock || store.saved === 'error') return;
  stepAside();
  lock.release();
});
