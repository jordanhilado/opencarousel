# Vendored for the hosted build

`mediabunny.js` is the minified ES module bundle of [Mediabunny](https://github.com/Vanilagy/mediabunny) 1.66.8
(`dist/bundles/mediabunny.min.mjs` from the npm package), unchanged. It reads and writes MP4 files in the browser
and drives the browser's own video encoder. Its licence, MPL-2.0, is in `MEDIABUNNY-LICENSE.txt`.

Only the hosted build loads it, and only once a clip is imported or exported. The desktop app doesn't include it.

To update: `npm pack mediabunny@<version>`, then copy that bundle and `LICENSE` over these two files.

`libheif.js` and `libheif.wasm` are the WebAssembly build of [libheif](https://github.com/strukturag/libheif) with
libde265, from the npm package [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7
(`libheif-wasm/`), unchanged. They open HEIC photos in browsers that can't. The licence, LGPL-3.0, is in
`LIBHEIF-LICENSE.txt`, and the source is at the two addresses above. The files stay separate from the rest of the
site, so anyone can swap in their own build.

They load in a worker, and only when a photo needs them. To update: `npm pack libheif-js@<version>`, then copy those
two files and their `LICENSE` over these.
