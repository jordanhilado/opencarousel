# Contributing

Thanks for helping. Small fixes can go straight to a pull request. For a larger change, please open an issue
first so we can agree on the approach.

## Set up

You need Rust 1.88+, and ffmpeg for anything with video. There is no build step for the web part.

```sh
cargo run --release --example samples -- demo   # makes placeholder photos and clips
cargo run --release -- demo
```

The web files are compiled into the binary, so rebuild after changing them.

## Check

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

The browser test drives the real app. It needs Node 22+ and Chrome, and installs nothing:

```sh
cargo build --release && cargo build --release --example samples
node tests/browser/smoke.mjs              # or: smoke.mjs "part of a test name"
```

The hosted build in `site/` has its own test, which needs no Rust. Run it after changing anything in `web/js`
that talks to `api.js`, because the browser backend in `site/backend` answers the same calls:

```sh
node tests/browser/web.mjs
```

If you change the ffmpeg filter graph on purpose, run `UPDATE_SNAPSHOTS=1 cargo test` and review the difference
in `tests/snapshots`. The browser test compares exported video with the canvas pixel by pixel.

## Versions

Every change that someone using OpenCarousel can notice is written down in [`CHANGELOG.md`](CHANGELOG.md), in the
same pull request and in words for people who don't read code. The website's start page shows that file, and merging
to `main` publishes the website, so a version is out the moment it is merged.

The website and the desktop app share one number, `0.MINOR.PATCH`:

- **MINOR** goes up when the editor can do something new, or works somewhere it didn't. PATCH starts again at 0.
- **PATCH** goes up when things were only fixed or polished, the website's own pages included.
- Nothing to notice, such as tests, refactoring or docs: no version and no entry.
- 1.0.0 is for when the project file is promised to stay readable by every later version.

To add a version, put it at the top of `CHANGELOG.md` and set the same number in `Cargo.toml`, then run
`cargo check` so `Cargo.lock` follows:

```md
## 0.6.0 - 2027-01-15

One sentence that sums it up.

### New
- What can be done now. Start with “Online,” if it is only about the website.

### Improved
### Fixed
```

Leave out the headings with nothing under them. `node site/build.mjs` stops if the file has a line it can't read,
if the versions aren't newest first, or if `Cargo.toml` has another number. A tag such as `v0.6.0` on top of that
builds the desktop app for the Releases page.

## Ground rules

- **Local only.** No network requests, no telemetry. The hosted build loads its own files and nothing else, and
  its `_headers` forbid every other connection.
- **Source media is read-only.** Nothing may change or delete a user's photos and videos.
- **No frontend dependencies**, and few in Rust. New ones need a licence that `deny.toml` allows. The two
  exceptions are in `site/vendor`, and only the hosted build loads them: Mediabunny, to export video without
  ffmpeg, and libheif, to open HEIC photos.
- **One renderer.** The editor, the preview and the export all draw with `web/js/render.js`.
- **No personal files.** Don't commit photos, clips or projects. Test media is generated.
- **Original work.** Don't copy designs, templates or assets from other apps.
- Start new source files with `SPDX-License-Identifier: MIT OR Apache-2.0`.

Unless you say otherwise, what you contribute is licensed under MIT and Apache-2.0, like the rest.
