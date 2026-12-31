// SPDX-License-Identifier: MIT OR Apache-2.0
// Video playback in the editor and the preview.
//
// Every video element gets one <video> playing its proxy, however many slides
// it touches, so a clip that runs across an edge is always in sync with itself.
//
// A looping clip has a second one, the spare, waiting on its first frame. Going
// back within one <video> freezes the picture until the decoder has caught up,
// and leaves nothing to draw meanwhile, so at the end the two change places.

import { mediaUrl } from './api.js';
import { lutKey } from './color.js';
import { adjustedSurface, applyLut, library, previewSurface } from './media.js';

const players = new Map();
let onFrame = () => {};
export const setOnFrame = (f) => { onFrame = f; };

const MAX_PLAYERS = 12;
// Seconds a <video> needs to get going, until that has been measured. The spare starts this long before its turn.
const LEAD = 0.045;
// Seconds before its turn at which the spare is woken up. A <video> that was only sought takes long
// to show its next picture, in Safari above all: over a second for 4K, and waking it takes as long.
// Played and paused at once, it stays where it is and starts quickly.
const WARM = 2.5;

function playerFor(el) {
  const item = library.byPath.get(el.src);
  if (!item?.proxy) return null;
  let p = players.get(el.id);
  if (p && p.key !== item.key) {
    release(el.id);
    p = null;
  }
  if (!p) {
    p = { key: item.key, item, playing: false, ended: false, el, target: null, used: 0, spare: null, spareAt: 0, rolling: false, warm: false, rolled: null, lead: LEAD, swapped: 0, held: false, alone: false };
    p.video = makeVideo(p, restTime(el));
    players.set(el.id, p);
    evict();
  }
  p.el = el;
  p.used = performance.now();
  return p;
}

function makeVideo(p, time) {
  const video = document.createElement('video');
  Object.assign(video, { muted: true, playsInline: true, preload: 'auto', src: mediaUrl(p.item, 'proxy') });
  video.addEventListener('seeked', () => {
    if (video !== p.video) return;
    if (p.target !== null && Math.abs(p.target - video.currentTime) > 0.02) video.currentTime = p.target;
    p.target = null;
    onFrame();
  });
  video.addEventListener('loadeddata', () => onFrame());
  video.currentTime = time;
  return video;
}

function unload(video) {
  video.pause();
  video.removeAttribute('src');
  video.load();
}

function dropSpare(p) {
  if (p.spare) unload(p.spare);
  p.spare = null;
  p.rolling = false;
  p.warm = false;
  p.rolled = null;
}

function release(id) {
  const p = players.get(id);
  if (!p) return;
  dropSpare(p);
  unload(p.video);
  players.delete(id);
}

function evict() {
  const idle = [...players].filter(([, p]) => !p.playing).sort((a, b) => a[1].used - b[1].used);
  while (players.size > MAX_PLAYERS && idle.length) release(idle.shift()[0]);
}

/** Where a clip stops. Its trim can end after the picture does, in projects from before that was measured. */
const endOf = (el) => Math.min(el.video.end, library.byPath.get(el.src)?.duration ?? Infinity);
const restTime = (el) => Math.min(Math.max(el.video.poster || el.video.start, 0), Math.max(0, endOf(el) - 0.03));

function seek(p, time) {
  // One seek at a time: scrubbing faster than the decoder just skips ahead.
  if (p.target !== null) {
    p.target = time;
    return;
  }
  if (Math.abs(p.video.currentTime - time) < 0.005) return;
  p.target = time;
  p.video.currentTime = time;
}

function applySound(p, sound) {
  const v = p.el.video;
  for (const video of [p.video, p.spare]) {
    if (!video) continue;
    // The spare is never heard. A browser may stop a <video> that makes a sound nobody clicked for.
    const waiting = video === p.spare;
    video.muted = waiting || !sound || v.muted;
    video.volume = waiting ? 0 : Math.min(1, v.volume);
    video.playbackRate = Math.min(16, Math.max(0.0625, v.speed));
  }
}

/** Has the spare wait where the next pass starts. */
function prepareSpare(p) {
  const { start } = p.el.video;
  if (p.alone) return;
  if (!p.spare) {
    p.spare = makeVideo(p, start);
    p.spareAt = start;
    applySound(p, p.sound);
  } else if (p.spare.error) {
    dropSpare(p);
    p.alone = true;
  } else if (p.spareAt !== start) {
    rewindSpare(p);
  }
}

function rewindSpare(p) {
  p.rolling = false;
  p.warm = false;
  p.rolled = null;
  p.spare.pause();
  p.spare.currentTime = p.el.video.start;
  p.spareAt = p.el.video.start;
}

const spareReady = (p) => p.spare?.readyState >= 2 && !p.spare.seeking;

/**
 * Starts the new spare for a moment, while the click that started the clip still counts.
 * Some browsers, Safari among them, only let a <video> be heard that was started by one.
 */
function introduceSpare(p) {
  const { spare } = p;
  spare.play().then(() => {
    if (spare === p.spare && !p.rolling && !p.warm) rewindSpare(p);
  }, () => {});
}

function warmSpare(p) {
  const { spare } = p;
  p.warm = true;
  spare.play().then(() => {
    if (spare === p.spare && !p.rolling) spare.pause();
  }, () => {});
}

const audible = (video) => !video.muted && video.volume > 0;

/** The browser stopped the clip, for making a sound that nobody clicked for. */
function silenced(p) {
  if (p.spare && !p.alone && performance.now() - p.swapped < 1000) {
    // Only the <video> that was clicked may be heard, and it waits at the start. Loop that one by itself.
    [p.video, p.spare] = [p.spare, p.video];
    dropSpare(p);
    p.alone = true;
    applySound(p, p.sound);
  } else {
    p.sound = false;
    applySound(p, false);
  }
  p.video.play().catch(() => { p.playing = false; });
}

function rollSpare(p) {
  const { spare } = p;
  p.rolling = true;
  p.rolled = { video: spare, at: performance.now(), from: spare.currentTime };
  spare.play().catch((e) => {
    if (e.name === 'AbortError' || !p.playing || (spare !== p.spare && spare !== p.video)) return;
    // It won't play. Loop the other one by itself.
    const itsTurn = spare === p.video;
    if (itsTurn) [p.video, p.spare] = [p.spare, spare];
    dropSpare(p);
    p.alone = true;
    applySound(p, p.sound);
    if (itsTurn) startOver(p);
  });
}

function startOver(p) {
  const { start } = p.el.video;
  if (p.alone) {
    p.video.currentTime = start;
    if (p.video.paused) p.video.play().catch(() => {});
    return;
  }
  if (!spareReady(p)) {
    // Not there yet, as with very short clips. The last frame stays until it is.
    p.video.pause();
    p.held = true;
    return;
  }
  if (!p.rolling) rollSpare(p);
  const { rolled } = p;
  [p.video, p.spare] = [p.spare, p.video];
  p.held = false;
  p.target = null;
  p.swapped = performance.now();
  applySound(p, p.sound);
  rewindSpare(p);
  p.rolled = rolled;
}

export function play(elements, { sound = true, restart = true } = {}) {
  for (const el of elements) {
    const p = playerFor(el);
    if (!p) continue;
    applySound(p, sound);
    const t = p.video.currentTime;
    if (restart || t < el.video.start || t >= endOf(el) - 0.05) {
      p.target = null;
      if (Math.abs(t - el.video.start) > 0.005) p.video.currentTime = el.video.start;
    }
    Object.assign(p, { playing: true, ended: false, held: false, sound });
    const had = p.spare;
    if (el.video.loop) prepareSpare(p);
    p.video.play().catch((e) => {
      if (e.name === 'AbortError') return;
      // Browsers may refuse sound before the first click.
      p.sound = false;
      applySound(p, false);
      p.video.play().catch(() => { p.playing = false; });
    });
    if (p.spare && p.spare !== had) introduceSpare(p);
  }
  onFrame();
}

/** Stops the given elements, or all of them, and shows their poster frame. */
export function stop(elements, { rest = true } = {}) {
  const ids = elements?.map((e) => e.id) ?? [...players.keys()];
  for (const id of ids) {
    const p = players.get(id);
    if (!p) continue;
    p.playing = false;
    p.video.pause();
    dropSpare(p);
    if (rest && p.el.video) seek(p, restTime(p.el));
  }
  onFrame();
}

export const isPlaying = (el) => !!players.get(el.id)?.playing;
export const anyPlaying = () => [...players.values()].some((p) => p.playing);

/** Shows one frame, for scrubbing and trimming. */
export function scrub(el, time) {
  const p = playerFor(el);
  if (!p) return;
  if (p.playing) {
    p.playing = false;
    p.video.pause();
    dropSpare(p);
  }
  seek(p, time);
}

export const currentTime = (el) => players.get(el.id)?.video.currentTime ?? el.video.start;

/** Picks up changed settings, and shows the poster frame of resting videos. */
export function refresh(el) {
  const p = players.get(el.id);
  if (!p) return;
  p.el = el;
  applySound(p, p.sound);
  if (!p.playing) seek(p, restTime(el));
}

/** Keeps playing clips inside their trim. Call once per animation frame. */
export function tick() {
  let active = false;
  for (const [id, p] of players) {
    if (!p.playing) continue;
    // Emptied, or given a photo, while it was playing.
    if (!p.el.video) {
      release(id);
      continue;
    }
    active = true;
    const { loop } = p.el.video;
    const left = p.video.ended ? 0 : endOf(p.el) - p.video.currentTime;
    if (p.video.paused && left > 0.02 && !p.ended) {
      // Held at the end for the spare, and the end was moved away meanwhile.
      if (p.held) p.video.play().catch(() => {});
      else if (audible(p.video)) silenced(p);
      p.held = false;
    }
    if (p.rolled && p.rolled.video.currentTime > p.rolled.from + 0.001) {
      // How long it took to get going is how early it starts next time.
      const took = (performance.now() - p.rolled.at) / 1000;
      p.lead = Math.min(0.3, Math.max(0.03, (p.lead + took) / 2));
      p.rolled = null;
    }
    if (loop) {
      prepareSpare(p);
      const wait = left / p.video.playbackRate;
      if (wait >= p.lead) {
        // The end was moved further away meanwhile.
        if (p.rolling) rewindSpare(p);
        else if (wait < WARM && !p.warm && spareReady(p)) warmSpare(p);
      } else if (!p.rolling && spareReady(p)) {
        rollSpare(p);
      }
    } else {
      dropSpare(p);
    }
    if (left > 0.02) continue;
    if (loop) {
      startOver(p);
    } else if (!p.video.paused) {
      p.video.pause();
      p.ended = true;
    }
  }
  return active;
}

export function forgetExcept(ids) {
  for (const id of [...players.keys()]) if (!ids.has(id)) release(id);
}

/** The `env` for drawStrip() used by the editor and the preview. */
export const liveEnv = {
  placeholders: true,
  get ready() {
    return !library.busy;
  },
  item: (path) => library.byPath.get(path),
  image: (path, width) => previewSurface(library.byPath.get(path), width)?.pick(width),
  picture(el, width) {
    const item = library.byPath.get(el.src);
    if (el.kind === 'video') {
      const video = playerFor(el)?.video;
      if (video?.readyState >= 2) {
        return lutKey(el.adjust) ? applyLut(video, video.videoWidth, video.videoHeight, el.adjust) : video;
      }
    }
    const surface = previewSurface(item, width);
    return surface && adjustedSurface(item.key, surface, el.adjust).pick(width);
  },
};
