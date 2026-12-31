// SPDX-License-Identifier: MIT OR Apache-2.0
// Hosted build only: turns one HEIC photo into a JPEG, off the page's thread.
// A classic worker, because libheif.js is a classic script. See heic.js.

/* global libheif */
importScripts('/js/vendor/libheif.js');

/** iPhones shoot in Display P3. The decoder hands over the numbers as they are, so say what they mean. */
function isDisplayP3(bytes) {
  // The colour profile sits in the header, before the picture.
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 65536)).replaceAll('\0', '');
  return head.includes('Display P3');
}

function pixels(width, height, p3) {
  if (p3) {
    try {
      return new ImageData(width, height, { colorSpace: 'display-p3' });
    } catch {
      // An older browser: slightly paler colours are better than no photo.
    }
  }
  return new ImageData(width, height);
}

onmessage = async ({ data: file }) => {
  try {
    const [bytes, wasmBinary] = await Promise.all([
      file.arrayBuffer().then((b) => new Uint8Array(b)),
      fetch('/js/vendor/libheif.wasm').then((r) => {
        if (!r.ok) throw new Error(`The HEIC decoder answered ${r.status}.`);
        return r.arrayBuffer();
      }),
    ]);
    const images = new (libheif({ wasmBinary }).HeifDecoder)().decode(bytes);
    const image = images.find((i) => i.is_primary()) ?? images[0];
    if (!image) throw new Error('There is no picture in it.');
    const [width, height] = [image.get_width(), image.get_height()];
    const picture = pixels(width, height, isDisplayP3(bytes));
    await new Promise((resolve, reject) => {
      image.display(picture, (done) => (done ? resolve() : reject(new Error('The picture is damaged.'))));
    });
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d').putImageData(picture, 0, 0);
    postMessage({ blob: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 }) });
  } catch (e) {
    postMessage({ error: e?.message ?? String(e) });
  }
};
