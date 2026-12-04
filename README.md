# Mermaid Studio

Paste markdown or a single mermaid diagram, get a live rendered preview, an
auto-formatted document, and inline error underlines — fully static, no backend,
no CDN.

**Live demo:** https://logicalmind.github.io/mermaid-studio/

## Features

- **Markdown or diagram, auto-detected.** Paste a markdown document and every
  ```` ```mermaid ```` fence (also `~~~`, any case, with info attributes) becomes
  a rendered card in document order; paste a bare diagram (first non-empty line
  matches a registered diagram keyword) and it is edited as a single diagram.
- **Live diagnostics.** Diagrams are parsed on a debounce. Mermaid's Langium and
  jison error shapes are normalized to document ranges, so the offending token
  gets a real CodeMirror squiggle, a gutter marker, and a card with a cleaned
  message and document-relative line number.
- **Conservative formatter.** Tabs, trailing whitespace, blank-line runs,
  keyword-aware indentation (`subgraph` / `alt` / `opt` / `loop` / `section` …)
  and fence-info casing. Idempotent, never touches prose or lines mermaid is
  indentation-sensitive about (`venn-beta`), preserves the caret line. The Format
  button shows a dirty dot when applying it would change the document.
- **Editor.** CodeMirror 6 with markdown + mermaid syntax highlighting,
  autocompletion, search, history, line wrap, resizable split.
- **Examples.** 37 gallery entries, one per registered diagram type, verified to
  parse. Replaces the document in diagram mode, appends a fence in markdown mode.
- **Themes and zoom.** Mermaid `default` / `dark` / `forest` / `neutral`, dark
  and light UI, zoom controls with Fit, click-to-expand lightbox.
- **Share links.** Document is deflated into `#p=`; the fragment is consumed once
  so your own later edits win on reload. Also `Copy markdown`.
- **Export.** Per-diagram SVG (vector) and PNG (2x raster).
- **Autosave** to `localStorage`.

## Run

```sh
npm install
npm run dev      # http://localhost:5175
```

## Build and serve statically

```sh
npm run build    # typechecks, then bundles everything into dist/
npx serve -s dist -l 4180
```

`dist/` is self-contained: every dependency, including all lazily loaded mermaid
diagram renderers, is bundled locally. Nothing is fetched at runtime.

## Deploy

`.github/workflows/pages.yml` builds and publishes `dist/` to GitHub Pages on
every push to `main`. `vite.config.ts` sets `base: './'`, so the bundle works
from any sub-path.

## Credits and licenses

Mermaid Studio's own source is under the [MIT license](LICENSE). It is an
independent client built on the [mermaid](https://github.com/mermaid-js/mermaid)
npm package and is not affiliated with or endorsed by the mermaid-js
organization.

The build bundles 140 third-party packages under their own licenses — mostly
MIT, ISC, Apache-2.0 and BSD. [NOTICE](NOTICE) records the dual-licensed ones
and which side is used; `public/THIRD-PARTY-NOTICES.txt` reproduces every
license text and is served with the site, linked from the in-app **About**
dialog.

```sh
npm run notices   # regenerate notices + inventory from package-lock.json
```

`prebuild` runs it automatically, so the shipped list always matches what is
actually bundled.

## Layout

| Path | |
| --- | --- |
| `src/main.ts` | app wiring: render loop, toolbar, preview, autosave |
| `src/lib/input-model.ts` | markdown vs diagram detection, diagram region extraction |
| `src/lib/fences.ts` | fenced code block scanner (fence chars, any case, info strings) |
| `src/lib/keywords.ts` | every diagram keyword mermaid 12.4 actually registers |
| `src/lib/diagnostics.ts` | jison/Langium error normalization, preprocessing-aware line map |
| `src/lib/format.ts` | the formatter |
| `src/lib/render.ts` | mermaid configure, parse check, render |
| `src/lib/preview.ts` | preview HTML: prose plus diagram cards |
| `src/lib/share.ts` | `#p=` deflate encode/decode |
| `src/lib/editor.ts` | CodeMirror setup, diagnostics publishing, keymaps |
| `src/examples.generated.ts` | gallery sources, one per diagram type |
| `src/lib/about.ts` | About dialog: credits and license inventory |
| `src/generated/third-party-notices.json` | generated inventory the dialog renders |
| `scripts/collect-notices.mjs` | generates notices + inventory from the lockfile |
