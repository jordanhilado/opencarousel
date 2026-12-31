# Changelog

This project follows [Semantic Versioning](https://semver.org).

## [Unreleased]

First version: the editor, phone preview, and photo and video export.

- OpenCarousel was called OpenScroll at first. The desktop app renames the projects, exports, templates and fonts
  saved under the old name when it opens their folder.
- A hosted build in `site/`, live at https://opencarousel.pages.dev: a landing page and the editor as a static
  website, with the browser standing in for the server. Files are kept in IndexedDB, exports download as a ZIP, and video slides are encoded with WebCodecs.
- In the hosted build: HEIC photos open in every browser, a project can be saved as one file with everything in it and
  opened elsewhere, and a browser that can't encode video still exports the photo slides.
- In the hosted build, clips with spatial sound, as recent iPhones record them, keep their sound when exported. The
  export used to pick the spatial track, which no browser can decode, and left the clip silent.
- The hosted build is checked in Safari too, where photos and videos can be dragged straight out of the Photos app.
- Looping clips start over without a freeze or a flash, in the editor and the preview. In the hosted build a clip now
  lasts as long as its picture: phones record sound for a moment longer, which froze the last frame of every pass, in
  exports too.
- Deleting the picture in a layout's frame leaves the frame, so the next one dropped there fills it. Deleting the
  empty frame removes it.
- Emptying a frame, or dropping a photo on it, while its clip plays no longer stops the canvas.
- The trimmer is taller, with wider handles, and its filmstrip shows fewer frames in their own shape.
- A project open in two tabs belongs to the one that opened it last, so tabs no longer overwrite each other's work.
- The projects menu leads to a searchable list when there are more than twelve.
- DSEG7 Modern, a seven-segment font in three weights, with a race-clock text preset.
- Liquid glass behind text: blurs and bends photos and playing clips below it, in the editor and in exports.
- Thickness for text: thins or thickens any font, also between or beyond its own weights.
