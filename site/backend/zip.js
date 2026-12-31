// SPDX-License-Identifier: MIT OR Apache-2.0
// Hosted build only: ZIP archives without compression. JPEGs and MP4s are
// compressed already, so storing them as they are costs nothing.

const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

/** Reads the file piece by piece, so that a long clip never has to fit in memory. */
async function crc32(blob) {
  let c = 0xffffffff;
  const reader = blob.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return (c ^ 0xffffffff) >>> 0;
    for (let i = 0; i < value.length; i++) c = TABLE[(c ^ value[i]) & 0xff] ^ (c >>> 8);
  }
}

/** `files` is a list of { name, blob }. Returns one Blob. */
export async function zip(files, when = new Date()) {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const { name, blob } of files) {
    const label = new TextEncoder().encode(name);
    // Fields shared by the local header and the directory entry.
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0, 20, true); // version needed
    common.setUint16(2, 0x0800, true); // names are UTF-8
    common.setUint16(4, 0, true); // stored
    common.setUint16(6, time, true);
    common.setUint16(8, date, true);
    common.setUint32(10, await crc32(blob), true);
    common.setUint32(14, blob.size, true);
    common.setUint32(18, blob.size, true);
    common.setUint16(22, label.length, true);
    common.setUint16(24, 0, true);

    const local = new DataView(new ArrayBuffer(4));
    local.setUint32(0, 0x04034b50, true);
    parts.push(local, common, label, blob);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true); // version made by
    new Uint8Array(entry.buffer).set(new Uint8Array(common.buffer), 6);
    entry.setUint32(42, offset, true);
    directory.push(entry, label);
    offset += 30 + label.length + blob.size;
  }
  if (offset >= 0xffffffff) throw new Error('That is more than 4 GB, which is too large for one file.');
  const size = directory.reduce((n, p) => n + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}

/** The files of an archive made by `zip`, as a Map of name to Blob. Nothing is read before it is needed. */
export async function unzip(archive) {
  const view = async (from, to) => new DataView(await archive.slice(from, to).arrayBuffer());
  const end = await view(archive.size - 22, archive.size);
  if (end.byteLength < 22 || end.getUint32(0, true) !== 0x06054b50) throw new Error('not a ZIP archive');
  const start = end.getUint32(16, true);
  const directory = await view(start, start + end.getUint32(12, true));
  const files = new Map();
  for (let at = 0, n = end.getUint16(10, true); n > 0; n--) {
    if (directory.getUint32(at, true) !== 0x02014b50 || directory.getUint16(at + 10, true) !== 0) throw new Error('not one of our archives');
    const [size, label] = [directory.getUint32(at + 24, true), directory.getUint16(at + 28, true)];
    const name = new TextDecoder().decode(new Uint8Array(directory.buffer, at + 46, label));
    const data = directory.getUint32(at + 42, true) + 30 + label;
    files.set(name, archive.slice(data, data + size));
    at += 46 + label;
  }
  return files;
}
