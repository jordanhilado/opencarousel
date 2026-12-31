# Changelog

What changed in each version of OpenCarousel, newest first. The website always runs the newest one, and its start
page shows this list.

Versions are numbered `0.MINOR.PATCH`, and the website and the desktop app share one number. The middle number goes
up when the editor can do something new, the last one when things were fixed or polished. How to add a version is in
[CONTRIBUTING.md](CONTRIBUTING.md#versions).

## 0.5.1 - 2026-12-31

The start page lists what changed in each version.

### New
- The start page has a list of every version and what changed in it, newest first.
- Versions have numbers from here on, and the start page shows which one is running. The numbers below were given
  afterwards, one for each day something was published.

## 0.5.0 - 2026-12-31

Looping clips play smoothly, and the online editor works in Safari.

### New
- The online editor is checked in Safari, where slides with clips export as they do in Chrome. On a Mac, photos and
  videos can be dragged straight out of the Photos app there. Chrome and Edge get only a still picture of a video
  from Photos.

### Improved
- The trimmer for clips is taller, with wider handles, and its filmstrip shows fewer frames in their own shape.
- Deleting the picture in a layout's frame leaves the frame, so the next picture dropped there fills it. Deleting the
  empty frame removes it.

### Fixed
- Looping clips start over without a freeze or a flash, in the editor and the preview.
- Online, a looping clip froze on its last frame at every pass, in exported videos too, because phones record sound
  for a moment longer than the picture. A clip now lasts as long as its picture. Videos exported before this have the
  freeze in them and need exporting again.
- Online, clips with spatial sound, as recent iPhones record them, keep their sound when exported. They used to come
  out silent.
- Emptying a frame, or dropping a photo on it, while its clip plays no longer stops the canvas.

## 0.4.0 - 2026-12-30

A new name, and an online editor that is safe for daily work.

### New
- OpenScroll is now called OpenCarousel, and the website moved to https://opencarousel.pages.dev. The desktop app
  renames the projects, exports, templates and fonts saved under the old name when it opens their folder.
- Online, “Save a copy” puts a project with its photos, clips and fonts into one file, as a backup or for another
  browser, and “Open a copy” brings it back.
- Online, HEIC photos from an iPhone open in every browser.
- Online, the projects menu leads to a searchable list when there are more than twelve.

### Improved
- Online, a browser that can't make video exports the photo slides and says which slides it left out, instead of
  refusing the whole carousel.
- The start page's carousel and the sample photos are real photographs, and a link to the site shows a picture of it.

### Fixed
- Online, a project open in two tabs belongs to the one that opened it last, so tabs no longer overwrite each
  other's work.

## 0.3.0 - 2026-12-24

The editor runs online, with nothing to install.

### New
- The editor as a website. Photos and clips are kept in the browser and never uploaded, the export downloads as a
  ZIP, and the browser makes the videos of slides with clips.
- A start page that shows how a carousel is designed as one wide picture.

## 0.2.0 - 2026-12-18

Liquid glass, and more to do with text.

### New
- Liquid glass behind text: a pane that blurs and bends the photos and playing clips below it, in the editor and in
  exports.
- Thickness for text, which thins or thickens any font, also between or beyond its own weights.
- DSEG7 Modern, a seven-segment font in three weights, with a race-clock text preset.

## 0.1.0 - 2026-12-15

The first version, a desktop app called OpenScroll.

### New
- The editor: photos, clips, stickers and text on one continuous strip, where they can overlap and run across the
  edges between slides. Crops, masks, film looks and colour adjustments, layouts, templates, layers, undo and
  autosave.
- A preview that swipes through the carousel on a phone-sized screen.
- Export of numbered files at full resolution: a JPEG for each still slide and an H.264 MP4 for each slide with a
  clip.
