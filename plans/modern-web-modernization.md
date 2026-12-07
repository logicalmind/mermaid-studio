# Modernize mermaid-studio: prioritized web-platform patterns

## Context

Audit request: run `modern-web-guidance` `legacy-scan` on the repo, retrieve the
matching modern web platform guides, and produce a **prioritized list of CSS,
HTML and JS patterns to modernize without breaking browser compatibility**.

App constraints that shape every choice below:
- Ships as a fully static bundle to GitHub Pages (`.github/workflows/pages.yml`);
  **nothing is fetched at runtime** (README + `AGENTS.md`). CDN polyfills are out;
  an npm dependency that Vite bundles into `dist/` is acceptable.
- `src/lib/render.ts` uses mermaid `securityLevel: 'loose'` and injects generated
  SVG into `innerHTML`, so sanitization choices can break rendering.
- No test runner / linter: verification is `npx tsc --noEmit`, `npm run build`,
  and manual checks on `npm run dev` (port 5175).

Decisions from the operator (these bind the plan):
- **Graceful degradation, no polyfills.** Every newly-available API gets a
  feature check or a CSS fallback so browsers without it keep today's behavior.
  Zero new dependencies.
- **Ship all four commits** (P0 + P1 + P2).
- **Sanitization: keep the hand-rolled scrubber and harden it.** No DOMPurify,
  no Sanitizer API (no Safari), no `securityLevel` change.
- **Toast keeps its ~2.2s auto-dismiss** (`src/main.ts:347`); only the
  announcement is added.

Scanned: `index.html`, `src/main.ts`, `src/styles.css`, `src/lib/*.ts`,
`scripts/` (17 files, 52 deterministic rules ≈ 20% of the corpus), then
cross-checked against retrieved guides: `dialog`, `light-dismiss-a-dialog`,
`platform-controls-dismiss-dialog`, `declarative-dialog-popover-control`,
`prevent-page-scroll-under-modal-dialog`, `animate-to-from-top-layer`,
`dark-mode`, `dark-mode-toggle`, `browser-ui-theming`,
`component-specific-light-dark-theme`, `sanitize-untrusted-html`,
`trusted-types`, `js`, `html`, `defer-rendering-heavy-content`,
`persistent-toast-notifications`, `copy-button`, `responsive-design`,
`performance`.

## Reuse (existing code to build on)

- `els` element map + `aboutEls` (`src/main.ts:37-55`) — the only DOM-access
  point; new overlay/landmark refs go here.
- `src/lib/preview.ts:escapeHtml` — already exported; `src/lib/about.ts:27`
  duplicates it. Single shared helper before any `setHTML` work.
- `closeAboutOnEscape` (`src/lib/about.ts:96`) and `closeLightbox`
  (`src/main.ts:405`) — replaced by native dialog close handling.
- `applyUiTheme` / `STORAGE_KEYS.ui` (`src/main.ts:327-330`) — existing
  localStorage theme state to migrate to a "system unless overridden" model.

## Prioritized modernization list

Compat key: **WA** = Baseline widely available (adopt freely) · **NA** = Baseline
newly available (adopt as progressive enhancement, degrades to today's look) ·
**LA** = limited availability (needs the guide's fallback).

### P0 — correctness/a11y bugs that are also legacy patterns

| # | Where | Legacy pattern | Modern replacement | Compat |
|---|---|---|---|---|
| 1 | `index.html:77-110`, `src/lib/about.ts:54-99`, `src/main.ts:391-417` | Two hand-rolled overlays: `div role="dialog" aria-modal="true"` + `hidden` toggling, manual focus move/return (`lastFocus`), global `keydown` Escape, click-target backdrop test | Native `<dialog>` + `showModal()`/`close()`; drop `role`, `aria-modal`, focus trap, focus-return and the Escape handler (browser supplies inert background, focus containment, top layer, `::backdrop`, Esc + mobile back gesture). Light dismiss: `closedby="any"` **plus** the guide's `closedBy`-missing pointerdown/pointerup fallback (Safari lacks `closedby`) — geometry-based, not `event.target`-based | dialog WA; `closedby` LA (graceful) |
| 2 | `index.html:109`, `src/main.ts:341-348` | `#toast` is a bare `div[hidden]`; toast text is never announced ("Formatted 3 regions", "Markdown copied") | Keep the visual toast and its ~2.2s timer, but move the announcement to a separate live region that exists in the DOM at load (`<div id="a11y-status" role="status">`), because a live region added at announce time is unreliable; use `Element.prototype.ariaNotify?.()` when present (LA, Chrome 141/Safari 27) with the live region as the always-on path; suppress the toast entirely while a `<dialog>` is open (guide: content outside a modal is inert) | live region WA; `ariaNotify` NA (skipped when absent) |
| 3 | `index.html:61`, `src/main.ts:423-439` | `div role="separator" tabindex="0"` with no `aria-valuenow`, no keyboard resize, `dragging` stuck if `pointerup` is lost | Keep the splitter but finish it: `aria-valuenow/min/max` + Arrow/Home/End resize, `pointercancel` + `lostpointercapture` cleanup, `touch-action: none` and `user-select: none` on the chrome only (`browser-ui-theming` forbids `user-select: none` on content) | all WA |
| 4 | `src/lib/render.ts:91-107` | Hand-rolled scrubber runs pre-insertion via `DOMParser` (good) but is **fail-open** (`return svg` on `parsererror`) and only strips `<script>` + `on*` + `href^=javascript:` | Harden in place, still zero deps: (a) fail closed — return an error SVG, never the raw string; (b) single `querySelectorAll('*')` pass keyed on `localName` (XML is case-sensitive, so `querySelectorAll('script')` misses `<SCRIPT>`), removing `script/iframe/object/embed/handler/set`; (c) strip any attribute whose local name starts with `on`, and any `href`/`xlink:href`/`src`/`formaction` whose value still looks like `javascript:`/`vbscript:`/`data:text/html` **after removing all whitespace and control chars** (today `java\nscript:` slips through); (d) allow only `#fragment` and `data:image/*` for hrefs, dropping absolute URLs (diagrams never need them, and it kills exfil pings). Keep `<style>`/`foreignObject`/`marker`/`data-*` — mermaid needs them. Residual risk (label CSS, `securityLevel: 'loose'`) gets documented in `AGENTS.md`, not patched | n/a |
| 5 | `src/main.ts:252-259` | `await navigator.clipboard.writeText(...)` with no rejection path → silent failure / unhandled rejection | `copy-button` guide shape: try/catch with a failure toast, `role="status"` feedback, no disabling of the button on feedback | clipboard WA |

### P1 — visible platform gaps, cheap and safe

| # | Where | Legacy pattern | Modern replacement | Compat |
|---|---|---|---|---|
| 6 | `index.html:5`, `src/styles.css:1-24`, `src/main.ts:316-330,376,452` | No `color-scheme` anywhere; theme is JS `data-theme` only, always defaults to dark, and the toggle can never return to "follow system" | `<meta name="color-scheme" content="light dark">` + FOUC inline script + `:root { color-scheme: light dark }` mapped back from the meta with `:root:has(> head > meta[name="color-scheme"][content="dark"])`; tri-state system/light/dark where "system" = stored key removed; handle `storage` (other tab) and `matchMedia(...).change` (guide mandate when reading `prefers-color-scheme`) | color-scheme WA; `light-dark()`/`:has()` NA (fallback = today's `@media`/token pairs) |
| 7 | `src/styles.css` (whole file) | Native UI (select popups, scrollbars, caret, text selection) ignores the dark palette; only `::selection` is customized and there is no scrollbar rule at all | `accent-color` + `scrollbar-color: <thumb> <track>` built from `light-dark()` tokens; no `::-webkit-scrollbar` block needed — where `scrollbar-color` is unsupported the native scrollbar already follows `color-scheme` (item 6); do **not** set `scrollbar-width: thin` (thumb becomes too small to operate) | scrollbar-color NA, `accent-color` LA — both pure enhancement |
| 8 | `src/styles.css:41` | `100vh` app shell | `100dvh` (dynamic viewport unit) so mobile URL-bar show/hide does not clip the editor | dvh WA |
| 9 | `index.html:52,100` | No `<main>` landmark, no `<h1>`, `div#app` shell, filter input not grouped | `<main>` around `.workbench`, `<h1>` (visually-hidden brand title is fine inside `<header>`), wrap `#about-filter` in `<search>` | WA |
| 10 | `src/styles.css:44-46` | `.sr-only` uses the legacy `clip: rect(0 0 0 0)` | `clip-path: inset(50%)` + `overflow: clip` | WA |
| 11 | `src/styles.css:183-187` (toast) | `left:50%; transform: translateX(-50%)` centering competes with any other transform | Individual transform property (`translate: -50% 0`) — keeps the toast animatable later without fighting the shorthand | WA |
| 12 | `index.html:107`, `src/styles.css:174` | `.lightbox-body { background: #fff }` hardcodes light while the page may be dark; dialogs have no entry/exit transition | `color-scheme: light` on the always-light diagram surface (`component-specific-light-dark-theme`, re-specify inherited colors), then `@starting-style` + `transition-behavior: allow-discrete` entry animation gated by `prefers-reduced-motion` | `@starting-style` NA; exit animation needs `overlay` (LA) → use the guide's `data-closing` fallback or ship entry-only |

### P2 — performance and structure

| # | Where | Legacy pattern | Modern replacement | Compat |
|---|---|---|---|---|
| 13 | `src/styles.css:139-143` | Long documents render every diagram card eagerly | `content-visibility: auto` + `contain-intrinsic-size: auto <estimate>` on `.diagram-card` (below-the-fold only), `contain: layout style paint` on isolated widgets; verify sequential keyboard reachability per the guide | NA (ignored where unsupported) |
| 14 | `src/main.ts:182,335-338,290` | `paint()` re-parses the whole preview via `innerHTML` on every zoom change; zoom passed by rebuilding an inline `style="transform: scale()"` string | Persistent `.preview-zoom` wrapper; pass zoom as a custom property (`style.setProperty('--zoom', …)` + `scale: var(--zoom)`) so zoom never re-renders; keep the `zoom`-aware export maths at `main.ts:290-291` working; consider the `zoom` property for correct scroll-area accounting | custom props WA; `scale` NA; `zoom` NA |
| 15 | `src/lib/about.ts:27-45,86` | 100+ license rows built as one escaped HTML string, then `innerHTML` | Build rows with DOM APIs and commit with `replaceChildren(...rows)`; `Object.groupBy(packages, p => p.license)` instead of the manual count loop; `for (const el of els.list.children)` instead of `Array.from(...)` | WA |
| 16 | `src/lib/share.ts:26,35` | Two regexes hand-parse the fragment (`[#&](?:p\|code)=`, `[#&](?:d\|text)=`) | `new URLSearchParams(location.hash.slice(1))` (never pass `location.hash` directly — the leading `#` becomes part of the first key) then read `p`/`code` and `d`/`text`; keep the byte loops, since `Uint8Array.prototype.toBase64` is only Baseline-newly (2025-09-05, wide ~2028) and the base64url munging is needed anyway | URLSearchParams WA |
| 17 | `src/lib/about.ts:27` + `src/lib/preview.ts:14` | Duplicate `escapeHtml` | Single shared helper in `src/lib/` (also the seam for a Trusted Types policy later) | n/a |
| 18 | `src/main.ts:398-401` | Reads the diagram line number back out of rendered UI text (`/(\d+)/.exec('.at'.textContent)`) | Emit `data-line` on the card head and read `dataset.line` | WA |
| 19 | `src/main.ts:407` | `innerHTML = ''` to clear (the one surviving `legacy-scan` hit) | `replaceChildren()` | WA |
| 20 | `src/main.ts:414-416` | `event.key === '/' && event.metaKey` — Mac-only shortcut | `event.ctrlKey \|\| event.metaKey` (and let native dialog Esc handling go away with P0-1) | n/a |
| 21 | `src/lib/{about,editor,format}.ts` | `.slice().sort(...)` × 3 | `toSorted(...)` — requires `tsconfig.json` `lib`/`target` ES2022 → ES2023 (the only reason `legacy-scan` flagged them); runtime is WA, and `build.target: 'es2022'` needs no change because `toSorted` is a runtime method, not syntax | toSorted WA at runtime; blocked today by `lib: ES2022` |

### P3 — documented, deliberately not implemented

- **Trusted Types enforcement + CSP.** The guide's rollout is report-only CSP then
  enforcement; GitHub Pages cannot send `require-trusted-types-for`, and
  `<meta http-equiv>` CSP is explicitly weaker and would also have to allow
  mermaid's inline styles/workers. Recommend a written note instead of code.
- **Sanitizer API / `Element.setHTML()`.** Unsupported in Safari, and its default
  configuration strips the `style`/`foreignObject`/`marker` output mermaid needs;
  hardening the existing scrubber (item 4) is the chosen zero-dep path.
- **`Uint8Array.prototype.toBase64()` for share links.** Baseline only since
  2025-09-05 (wide availability estimated 2028), and base64url still needs the
  `+ / =` munging — the existing loops stay.
- **Invokers polyfill / `command`+`commandfor`.** Baseline 2025-12-12
  (Safari 26.2). The guide mandates a conditionally-loaded `invokers-polyfill`;
  cheaper to keep the existing `addEventListener` + `showModal()` path.
- **`structuredClone`, `Promise.withResolvers`, `AbortSignal.timeout`** — no
  matching call sites worth changing; `render.ts`'s `exclusive()` queue and the
  `setTimeout` debounces are the closest fits and already correct.
- **`aria-live` for the editor status bar** — already `role="status"` (correct).
- **`-webkit-font-smoothing: antialiased` (`src/styles.css:38`).** Non-standard and
  now largely redundant; leaving it avoids an unrelated visual diff on macOS.

## Approach

Land in five independently shippable commits, P0 first, each verified with
`npx tsc --noEmit` + `npm run build` + a dev-server pass:

1. **Overlays** (items 1, 12, 19, 20): `index.html` → `<dialog>` × 2, `about.ts`
   and `main.ts` lose ~40 lines of focus/Escape/backdrop code; add the
   `closedBy` light-dismiss fallback helper shared by both dialogs.
2. **Color scheme** (items 6, 7, 10, 11): meta + FOUC guard + `color-scheme`
   mapping, tri-state theme storage, `light-dark()` token pairs (keep the raw
   pairs so the existing `data-theme` branch still works as the fallback),
   `accent-color` / `scrollbar-color`, `100dvh`, `clip-path` sr-only.
3. **Splitter + clipboard + toast semantics** (items 2, 3, 5).
4. **Perf/structure sweep** (items 13-18, 21 with the ES2023 lib bump, and the
   shared `escapeHtml`).

Keep `data-theme` as the styling hook even after adding `color-scheme`, so the
existing `:root[data-theme='light']` block remains the fallback for browsers
without `light-dark()`.

Sanitizer hardening (item 4) rides along as its own diff at the end of commit 4,
since it is the only change with a plausible "diagram stops rendering" failure
mode; verify it against graph/sequence/class/state/markdown samples.

## Files to modify

- `index.html` — dialogs, `<main>`/`<h1>`, `<search>`, `color-scheme` meta + inline FOUC script
- `src/styles.css` — color-scheme/tokens, browser-UI theming, `100dvh`, sr-only, toast/splitter, `content-visibility`
- `src/main.ts` — dialogs, zoom-as-custom-property, splitter keyboard/ARIA, clipboard errors, `replaceChildren`, shortcut
- `src/lib/about.ts` — native dialog wiring, `replaceChildren` rows, `Object.groupBy`
- `src/lib/preview.ts` — `data-line`, shared escape helper
- `src/lib/render.ts` — fail-closed, `localName`-keyed scrubber (no new deps)
- `src/lib/share.ts` — `URLSearchParams` hash parsing
- `src/lib/{editor,format}.ts` — `toSorted`
- `tsconfig.json` — `lib`/`target` ES2023
- `AGENTS.md` — record the browser-support policy and the sanitizer residual risk

## Steps

- [x] Commit 1: native `<dialog>` overlays + light-dismiss fallback + `replaceChildren`
- [x] Commit 2: `color-scheme` / meta / tri-state theme / browser-UI colors / `100dvh`
- [x] Commit 3: toast region + announcement fallback, splitter keyboard+ARIA, clipboard catch
- [x] Commit 4: `content-visibility`, zoom custom property, `escapeHtml` dedupe, `Object.groupBy`, `URLSearchParams`, `data-line`, ES2023 + `toSorted`
- [x] Commit 4b: hardened SVG scrubber in `src/lib/render.ts`, checked against graph/flowchart, sequence, class, state, journey and a markdown-mode doc
- [x] Update `AGENTS.md` with the browser-support policy and the "no runtime fetch ⇒ bundled-only polyfill" rule

## Verification

- `npx tsc --noEmit` and `npm run build` after each commit (`prebuild` regenerates notices).
- `npm run dev` (http://localhost:5175) manual pass:
  - About + lightbox: open via button, Tab cycles only inside, Esc closes, backdrop click closes in **Safari** (fallback path), focus returns to the invoker, background cannot scroll-chain.
  - Theme: with no stored key the UI follows the OS in both directions, and flipping the OS setting while the tab is open updates the UI; a stored override survives OS changes; a second tab stays in sync.
  - Toast: "Formatted …" / "Markdown copied" are announced by VoiceOver/NVDA via
    the always-present live region, text stays visible at 200% zoom, and no toast
    shows while About or the lightbox is open.
  - Splitter: mouse drag, Arrow keys, Home/End; `aria-valuenow` tracks the pane; no stuck drag after dragging off-window.
  - Preview: long example doc (markdown mode) scrolls smoothly, `content-visibility` does not drop cards from Tab order, zoom changes do not rebuild the DOM (verify in the Performance panel) and the scroll position survives a re-render.
  - Share links: `#p=` links produced by mermaid.live still open (including the
    `code=` spelling and `+` inside text); `#d=` / `text=` still works; reload
    after editing keeps the edited text.
  - Diagrams: every built-in example plus a markdown-mode doc renders identically
    before/after the scrubber change, and a hand-written
    `click A "javascript:alert(1)"` source executes nothing.
- `npx -y modern-web-guidance@latest legacy-scan src index.html` — expect 0 findings kept (the 3 `toSorted` hits resolve only after the ES2023 bump).
