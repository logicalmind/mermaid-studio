# AGENTS.md

Mermaid Studio: a fully static, no-backend web app (Vite + TypeScript, no
framework). Paste markdown or a mermaid diagram; get a live preview, inline
error underlines, and conservative autoformatting. Everything is bundled
locally — no runtime fetches, no CDN.

## Build, Lint, and Test Commands

- `npm install` — install dependencies.
- `npm run dev` — Vite dev server on http://localhost:5175.
- `npm run build` — `tsc --noEmit` typecheck + Vite bundle into `dist/`. A
  `prebuild` hook regenerates license notices first.
- `npm run serve` / `npm run preview` — serve the built `dist/`.
- `npx tsc --noEmit` — fastest typecheck-only verification.
- `node scripts/collect-notices.mjs` — regenerate license notice artifacts.

There is no test framework and no lint config. Verification is: typecheck
passes, `npm run build` succeeds, and manual checks in the dev server.

## Architecture & Boundaries

- `index.html` — app shell; all DOM element IDs referenced by `src/main.ts`.
- `src/main.ts` — entry point: wires UI elements, toolbar, autosave
  (`localStorage` keys `mermaid-studio.*`), share-link fragment handling.
- `src/lib/` — logic modules, each single-purpose:
  - `input-model.ts` — detect markdown vs single-diagram document, build model.
  - `fences.ts` — locate ```mermaid fences (any casing, `~~~`, info attrs).
  - `diagnostics.ts` — map mermaid (Langium/jison) parse errors onto original
    source positions (mermaid parses *cleaned* text; `lineMap` reverses that).
  - `editor.ts` — CodeMirror state, diagnostics pipeline, format transactions.
  - `format.ts` — conservative, idempotent formatter (never touches prose or
    indentation-sensitive constructs like `venn-beta`).
  - `render.ts` — mermaid config + lazy per-diagram rendering.
  - `preview.ts` — render preview cards / single diagram, error HTML.
  - `share.ts` — deflate document into `#p=` share fragment (pako).
  - `keywords.ts` — registered diagram-type keyword list.
  - `about.ts` — About dialog fed by generated notices.
- Generated — never hand-edit:
  - `src/examples.generated.ts` — example gallery; entries mirror
    `mermaid/dist/diagram-api/detectType.js` registrations and must parse
    with `mermaid.parse()`.
  - `src/generated/third-party-notices.json`, `public/THIRD-PARTY-NOTICES.txt`
    — produced by `scripts/collect-notices.mjs`; keep in sync with
    `package-lock.json` (regenerate via `npm run notices`).
- `dist/` — build output, committed but regenerated; deploy via GitHub Pages
  (`.github/workflows/pages.yml`, Node 22, builds `dist/` on push to `main`).
- Vite `base: './'` is intentional: `dist/` must open from any path.

## Code Conventions

- TypeScript strict mode (`strict`, `noUnusedLocals/Parameters`,
  `noImplicitOverride`, `isolatedModules`); `noEmit` — Vite does the bundling.
- ES modules only (`"type": "module"`), target ES2022.
- DOM access centralized via the `els` map in `main.ts` with `!` non-null
  assertions (shell guarantees IDs exist).
- Files use a top doc-comment explaining the module's contract; keep that style.
- Prefer small pure functions in `src/lib/` over stateful code; mermaid errors
  arrive in two shapes (Langium and jison) — normalize in `diagnostics.ts`.
- Dependency additions require rerunning `npm run notices` (bundled licenses
  must ship in `dist/`).

## Session Continuity (PROGRESS.md)

- At session start, read `PROGRESS.md` (if present) before proposing changes.
- When finishing a milestone or asked to save progress, prepend a dated entry
  (`## YYYY-MM-DD HH:MM` using local system time) to `PROGRESS.md` with
  **Completed**, **Current State**, and **Next Steps** (keep the file under
  ~80 lines by trimming older entries).