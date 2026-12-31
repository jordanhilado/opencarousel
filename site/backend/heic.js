// SPDX-License-Identifier: MIT OR Apache-2.0
// Hosted build only: HEIC, what iPhones save photos as. Only Safari opens it by
// itself. Elsewhere the photo is turned into a JPEG when it is added.

/** Goes by what is in the file: photos that were passed around are often misnamed. */
export async function isHeic(file) {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 32).arrayBuffer());
  return head.slice(4, 8) === 'ftyp' && /hei[cxms]|hev[cxms]|mif1|msf1/.test(head.slice(8));
}

/** The same photo as a JPEG file. */
export async function toJpeg(file) {
  // One worker a photo: it gives its memory back when it ends.
  const worker = new Worker('/js/heicworker.js');
  try {
    const { blob, error } = await new Promise((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message || 'The HEIC decoder didn’t start.'));
      worker.postMessage(file);
    });
    if (!blob) throw new Error(error);
    return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified });
  } finally {
    worker.terminate();
  }
}
