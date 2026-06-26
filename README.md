# TIFF Viewer & Converter

A lightweight, **fully client-side** web app to view, inspect, and convert
TIFF / TIF images to **PNG**, **JPEG**, or **WebP**. Files never leave your
device — all decoding and conversion happens in the browser.

![overview](https://img.shields.io/badge/runs-in%20your%20browser-4f9dff)

## Features

- 📂 **Drag & drop or browse** — load one or many `.tif` / `.tiff` files at once
- 📑 **Multi-page TIFFs** — every page (IFD) is decoded and listed as a thumbnail
- 🔍 **Viewer** — zoom in/out, fit-to-window, 1:1, `Ctrl/⌘ + scroll` to zoom,
  arrow keys to flip between pages
- 🔄 **Convert** — export to PNG (lossless), JPEG, WebP, or **PDF**, with an
  adjustable quality slider for the lossy formats
- 📄 **PDF** — a single page exports as a one-page PDF; "all pages" combines
  every page into one multi-page PDF, each PDF page sized to its image
- 📦 **Batch export** — download a single page, all pages bundled into a `.zip`
  (for image formats), or a combined PDF. JPEG exports are flattened onto a
  white background since JPEG has no transparency
- 🔒 **Private** — no uploads, no server, no tracking

## Usage

No build step required. Just open the app:

```bash
# Option 1 — open directly
open index.html        # macOS
xdg-open index.html    # Linux

# Option 2 — serve it (recommended; some browsers restrict file:// access)
python3 -m http.server 8000
# then visit http://localhost:8000
```

Drop a TIFF onto the page (or click to browse), pick an output format on the
right, and download.

## How it works

| Concern        | Library |
| -------------- | ------- |
| TIFF decoding  | [UTIF.js](https://github.com/photopea/UTIF.js) |
| Deflate/zip TIFF support | [pako](https://github.com/nodeca/pako) |
| `.zip` packaging | [JSZip](https://stuk.github.io/jszip/) |
| PDF generation | [jsPDF](https://github.com/parallax/jsPDF) |
| Conversion     | Native `<canvas>.toBlob()` |

Each TIFF page is decoded to RGBA pixels, painted onto an off-screen
`<canvas>`, then re-encoded to the chosen format via the browser's built-in
canvas encoder.

## Project structure

```
index.html   # markup + dependency includes
styles.css   # dark, responsive UI
app.js       # decoding, rendering, zoom, conversion, batch export
```

## Browser support

Works in any modern browser (Chrome, Firefox, Safari, Edge). WebP export
requires a browser that supports WebP encoding (all current versions do).

## Notes & limitations

- Dependencies are **vendored locally** in `vendor/`, so the app works fully
  offline with no network connection. To refresh them, run `npm install` and
  copy the dist files (see `package.json`).
- Extremely large TIFFs (hundreds of megapixels) are limited by browser
  canvas size limits and available memory.
- Color profiles (ICC) are not applied — pixels are rendered as decoded.
