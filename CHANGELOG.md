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
- A project open in two tabs belongs to the one that opened it last, so tabs no longer overwrite each other's work.
- The projects menu leads to a searchable list when there are more than twelve.
- DSEG7 Modern, a seven-segment font in three weights, with a race-clock text preset.
- Liquid glass behind text: blurs and bends photos and playing clips below it, in the editor and in exports.
- Thickness for text: thins or thickens any font, also between or beyond its own weights.
