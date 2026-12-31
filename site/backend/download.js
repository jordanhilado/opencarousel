// SPDX-License-Identifier: MIT OR Apache-2.0
// Hosted build only: hands a finished file to the browser's downloads.

let last;

/** Returns the file's address, which stays good until the next download. */
export function download(blob, name) {
  if (last) URL.revokeObjectURL(last);
  last = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: last, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  return last;
}
