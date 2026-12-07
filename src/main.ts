import { EditorView } from '@codemirror/view';
import { EXAMPLES } from './examples.generated';
import { buildModel, type DocKind, type DocumentModel } from './lib/input-model';
import { computeFormatEdits } from './lib/format';
import { configureMermaid, renderDiagram, type MermaidTheme } from './lib/render';
import type { DialogElement } from './lib/dialog';
import { errorHtml, renderDocument, renderSingle, type DiagramOutput } from './lib/preview';
import { createState, DiagnosticPipeline, formatTransaction, revealLine, formatPending } from './lib/editor';
import { decodeShare, encodeShare } from './lib/share';
import { anyModalOpen, enableLightDismiss, openModal, closeModal } from './lib/dialog';
import { initAbout } from './lib/about';

const STORAGE_KEYS = { doc: 'mermaid-studio.doc', theme: 'mermaid-studio.theme', ui: 'mermaid-studio.ui' };
const DEFAULT_DOC = `# Mermaid Studio

Paste a markdown document or a single diagram. Diagrams inside \`\`\`mermaid fences are parsed as you type, errors are underlined in the editor, and everything renders below.

\`\`\`mermaid
flowchart LR
  A[Paste markdown] --> B{Autoformatted?}
  B -- yes --> C[Live preview]
  B -- no --> A
\`\`\`
`;

const els = {
  editor: document.getElementById('editor')!,
  preview: document.getElementById('preview')!,
  status: document.getElementById('status')!,
  docKind: document.getElementById('doc-kind')!,
  exampleSelect: document.getElementById('example-select') as HTMLSelectElement,
  themeSelect: document.getElementById('theme-select') as HTMLSelectElement,
  format: document.getElementById('btn-format')!,
  uiTheme: document.getElementById('btn-ui-theme')!,
  copyMd: document.getElementById('btn-copy-md')!,
  share: document.getElementById('btn-share')!,
  svg: document.getElementById('btn-svg')!,
  png: document.getElementById('btn-png')!,
  zoomIn: document.getElementById('btn-zoom-in')!,
  zoomOut: document.getElementById('btn-zoom-out')!,
  zoomFit: document.getElementById('btn-zoom-fit')!,
  zoomLabel: document.getElementById('zoom-label')!,
  gutter: document.getElementById('gutter')!,
  editorPane: document.querySelector<HTMLElement>('.pane-editor')!,
  lightbox: document.getElementById('lightbox') as DialogElement,
  a11yStatus: document.getElementById('a11y-status') as HTMLElement & { ariaNotify?: (text: string) => void },
  toast: document.getElementById('toast')!,
};

const aboutEls = {
  button: document.getElementById('btn-about')!,
  dialog: document.getElementById('about') as DialogElement,
  list: document.getElementById('about-list')!,
  count: document.getElementById('about-count')!,
  filter: document.getElementById('about-filter') as HTMLInputElement,
  close: document.querySelector<HTMLElement>('#about .about-close')!,
};

const lint = new DiagnosticPipeline();
const outputs = new Map<string, DiagramOutput>();
let model: DocumentModel;
let view: EditorView;
let zoom = 1;
let renderToken = 0;
let saveTimer: number | undefined;

/**
 * A `#p=` link is a deep link, consumed once: it wins over autosave on arrival,
 * then the fragment is dropped and the text stored, so a later reload picks up
 * whatever the user typed since rather than the stale shared snapshot.
 */
function initialText(): string {
  const shared = decodeShare(location.hash.slice(1));
  if (shared === null) return localStorage.getItem(STORAGE_KEYS.doc) ?? DEFAULT_DOC;
  consumeShareHash();
  localStorage.setItem(STORAGE_KEYS.doc, shared);
  return shared;
}

function consumeShareHash(): void {
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}

/* ---------------- editor ---------------- */

function mountEditor(text: string, kind: DocKind): void {
  const previous = view?.state.doc.toString();
  const scrollTop = view?.scrollDOM.scrollTop ?? 0;
  view?.destroy();
  view = new EditorView({
    state: createState(text, kind, (payload) => {
      if (payload.docChanged) {
        schedule();
        lint.invalidate();
      } else if (payload.transactions.some((tr) => tr.isUserEvent('select') || tr.isUserEvent('format'))) {
        scheduleFormatCheck();
      }
    }),
    parent: els.editor,
  });
  lint.attach(view);
  if (previous !== text) schedule();
  view.scrollDOM.scrollTop = scrollTop;
}

/* ---------------- pipeline ---------------- */

let debounce: number | undefined;

function schedule(): void {
  window.clearTimeout(debounce);
  debounce = window.setTimeout(run, 260);
  persist();
}

async function run(): Promise<void> {
  const text = view.state.doc.toString();
  model = buildModel(text);
  els.docKind.textContent = model.kind;

  const checkToken = (renderToken += 1);
  const results = await lint.run(model);
  if (checkToken !== renderToken) return;
  for (const id of [...outputs.keys()]) if (!results.has(id)) outputs.delete(id);

  // Paint the outline immediately so errors show before SVGs finish.
  for (const region of model.diagrams) {
    const result = results.get(region.id);
    if (!result || !result.ok) {
      const at = result ? documentPos(model, result.from) : { line: region.lineOffset, column: 0 };
      outputs.set(region.id, {
        state: 'error',
        errorHtml: result
          ? errorHtml(result.message ?? 'Syntax error', model.lines, at, at.line + 1)
          : undefined,
      });
    } else {
      const previous = outputs.get(region.id);
      outputs.set(region.id, { state: 'pending', diagramType: result.diagramType, svg: previous?.svg, errorHtml: previous?.errorHtml });
    }
  }
  paint();
  scheduleFormatCheck();

  await Promise.all(
    model.diagrams.map(async (region) => {
      const result = results.get(region.id);
      if (!result?.ok || !result.diagramType) return;
      const rendered = await renderDiagram(region.source, result.diagramType);
      if (checkToken !== renderToken) return;
      if ('svg' in rendered) {
        outputs.set(region.id, { state: 'ok', diagramType: result.diagramType, svg: rendered.svg });
      } else {
        outputs.set(region.id, {
          state: 'error',
          errorHtml: errorHtml(rendered.error.message, region.source.split('\n'), rendered.error.from, region.lineOffset + rendered.error.from.line + 1),
        });
      }
    }),
  );
  if (checkToken !== renderToken) return;
  paint();
  updateStatus();
}

/** Convert a document character offset to a (line, column) pair. */
function documentPos(m: DocumentModel, offset: number): { line: number; column: number } {
  let remaining = offset;
  for (let i = 0; i < m.lines.length; i++) {
    if (remaining <= m.lines[i].length) return { line: i, column: remaining };
    remaining -= m.lines[i].length + 1;
  }
  const last = m.lines.length - 1;
  return { line: last, column: m.lines[last].length };
}

/* ---------------- preview ---------------- */

function paint(): void {
  const scroll = els.preview.scrollTop;
  const body =
    model.kind === 'markdown'
      ? renderDocument(model.lines, model.diagrams, outputs)
      : renderSingle(model.diagrams[0] ?? { id: 'doc', source: '', lineOffset: 0, charFrom: 0, charTo: 0, block: null }, outputs.get('doc'), emptyHint());
  // Keep the zoom wrapper across re-renders so zooming never rebuilds the DOM.
  const wrapper =
    els.preview.firstElementChild?.classList.contains('preview-zoom') === true
      ? (els.preview.firstElementChild as HTMLElement)
      : document.createElement('div');
  wrapper.classList.add('preview-zoom');
  wrapper.innerHTML = body;
  if (wrapper.parentElement !== els.preview) els.preview.replaceChildren(wrapper);
  els.preview.scrollTop = scroll;
}

function emptyHint(): string {
  return 'Type a diagram, or pick an example above. <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> formats.';
}

function updateStatus(): void {
  const failed = [...outputs.values()].filter((out) => out.state === 'error').length;
  const rendered = [...outputs.values()].filter((out) => out.state === 'ok').length;
  const types = new Set([...outputs.values()].map((out) => out.diagramType).filter(Boolean));
  els.status.classList.toggle('error', failed > 0);
  els.status.classList.toggle('ok', failed === 0 && rendered > 0);
  els.status.textContent =
    model.diagrams.length === 0
      ? 'no diagram'
      : failed > 0
        ? `${failed} of ${model.diagrams.length} diagram${model.diagrams.length === 1 ? '' : 's'} in error`
        : `${rendered}/${model.diagrams.length} rendered${types.size ? ` · ${[...types].join(', ')}` : ''}`;
}

/* ---------------- formatting ---------------- */

function scheduleFormatCheck(): void {
  const pending = formatPending(model);
  els.format.classList.toggle('dirty', pending);
  els.format.title = pending ? 'Formatting pending (Alt+Shift+F)' : 'Already formatted (Alt+Shift+F)';
}

function format(): void {
  const text = view.state.doc.toString();
  const kind = buildModel(text).kind;
  const edits = computeFormatEdits(text, kind);
  if (edits.length === 0) {
    toast('Already formatted');
    scheduleFormatCheck();
    return;
  }
  view.dispatch(formatTransaction(view.state, edits));
  toast(`Formatted ${edits.length} region${edits.length === 1 ? '' : 's'}`);
}

/* ---------------- toolbar ---------------- */

/**
 * Insert an example. A markdown document gets a new fenced block appended so
 * prose is preserved; a bare diagram document is replaced outright, since two
 * diagrams cannot share one source.
 */
function insertExample(id: string): void {
  const example = EXAMPLES.find((item) => item.id === id);
  if (!example) return;
  const current = view.state.doc.toString();
  const fence = ['```mermaid', example.source, '```'].join('\n');
  const text =
    model.kind === 'markdown'
      ? current.trim() === ''
        ? `${fence}\n`
        : `${current.replace(/\s+$/, '')}\n\n${fence}\n`
      : `${example.source}\n`;
  const kind: DocKind = buildModel(text).kind;
  if (kind !== model.kind) mountEditor(text, kind);
  else view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: 'example' });
  els.preview.scrollTop = els.preview.scrollHeight;
  els.exampleSelect.value = '';
}

async function copyMarkdown(): Promise<void> {
  const text = view.state.doc.toString();
  try {
    await navigator.clipboard.writeText(text);
    toast('Markdown copied');
  } catch {
    toast('Copy failed — select the text and press Ctrl/Cmd+C', true);
  }
}

async function copyShare(): Promise<void> {
  const url = `${location.origin}${location.pathname}${encodeShare(view.state.doc.toString())}`;
  history.replaceState(null, '', encodeShare(view.state.doc.toString()));
  try {
    await navigator.clipboard.writeText(url);
    toast('Share link copied');
  } catch {
    toast('Copy failed — the link is in the address bar', true);
  }
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function firstSvg(): SVGSVGElement | null {
  return els.preview.querySelector<SVGSVGElement>('.diagram-body svg');
}

function exportSvg(): void {
  const svg = firstSvg();
  if (!svg) return toast('Nothing rendered to export', true);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const source = new XMLSerializer().serializeToString(clone);
  downloadBlob(new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${source}`], { type: 'image/svg+xml' }), 'diagram.svg');
  toast('SVG downloaded');
}

function exportPng(): void {
  const svg = firstSvg();
  if (!svg) return toast('Nothing rendered to export', true);
  const box = svg.getBoundingClientRect();
  const width = Math.max(1, Math.round(box.width / (zoom || 1)));
  const height = Math.max(1, Math.round(box.height / (zoom || 1)));
  const source = new XMLSerializer().serializeToString(svg);
  const image = new Image();
  const scale = 2;
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return toast('Canvas unavailable', true);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim() || '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.drawImage(image, 0, 0, width, height);
    canvas.toBlob((blob) => {
      if (blob) {
        downloadBlob(blob, 'diagram.png');
        toast('PNG downloaded');
      } else toast('PNG export failed', true);
    }, 'image/png');
  };
  image.onerror = () => toast('PNG export failed', true);
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
}

let theme: MermaidTheme = (localStorage.getItem(STORAGE_KEYS.theme) as MermaidTheme) ?? 'default';

function applyTheme(next: MermaidTheme, rerender = true): void {
  theme = next;
  localStorage.setItem(STORAGE_KEYS.theme, next);
  els.themeSelect.value = next;
  configureMermaid(next, document.documentElement.dataset.theme === 'dark');
  outputs.clear();
  if (rerender) void run();
}

const prefersDark = window.matchMedia('(prefers-color-scheme: dark)');
/** boot() applies the theme before the editor exists; the first run() covers it. */
let booted = false;

/** 'system' (no stored value), 'light' or 'dark'. */
function storedUiTheme(): 'system' | 'light' | 'dark' {
  const stored = localStorage.getItem(STORAGE_KEYS.ui);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

function applyUiTheme(next: 'system' | 'light' | 'dark'): void {
  const resolved = next === 'system' && prefersDark.matches ? 'dark' : next === 'system' ? 'light' : next;
  document.documentElement.dataset.theme = resolved;
  (document.querySelector('meta[name="color-scheme"]') as HTMLMetaElement).content = next === 'system' ? 'light dark' : next;
  // "System" removes the key instead of pinning a scheme against the OS.
  if (next === 'system') localStorage.removeItem(STORAGE_KEYS.ui);
  else localStorage.setItem(STORAGE_KEYS.ui, next);
  const shown = resolved === 'dark' ? 'dark' : 'light';
  els.uiTheme.title = `Interface theme: ${next}${next === 'system' ? ` (${shown})` : ''}. Click to switch to ${cycleUiTheme(next)}.`;
  els.uiTheme.setAttribute('aria-label', els.uiTheme.title);
  configureMermaid(theme, resolved === 'dark');
  if (!booted) return;
  outputs.clear();
  void run();
}

/** System -> Light -> Dark -> System. */
function cycleUiTheme(current: 'system' | 'light' | 'dark'): 'system' | 'light' | 'dark' {
  return current === 'system' ? 'light' : current === 'light' ? 'dark' : 'system';
}

function setZoom(next: number): void {
  zoom = Math.min(3, Math.max(0.25, Math.round(next * 4) / 4));
  els.zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  // Pure CSS change: no re-render of the preview.
  els.preview.style.setProperty('--zoom', String(zoom));
}

let toastTimer: number | undefined;
function toast(message: string, isError = false): void {
  // Never surface toasts behind a modal dialog: the background is inert and
  // the announcement would be missed.
  if (anyModalOpen()) return;
  els.toast.textContent = message;
  els.toast.classList.toggle('error', isError);
  els.toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (els.toast.hidden = true), 2200);
  announce(message);
}

/**
 * Screen-reader announcement for toasts. ariaNotify() when available; the
 * always-present role="status" region otherwise. Repeated identical messages
 * get a no-break space so VoiceOver re-reads them.
 */
let lastAnnouncement = '';
function announce(message: string): void {
  const text = lastAnnouncement === message ? `${message}\u00A0` : message;
  lastAnnouncement = message;
  els.a11yStatus.ariaNotify?.(text);
  els.a11yStatus.textContent = text;
}

function persist(): void {
  // Any leftover share link now describes an older draft than the editor holds.
  consumeShareHash();
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => localStorage.setItem(STORAGE_KEYS.doc, view.state.doc.toString()), 400);
}

/* ---------------- wiring ---------------- */

const MIN_SPLIT = 20;
const MAX_SPLIT = 80;

function editorPercent(): number {
  const value = Number.parseFloat(els.editorPane.style.flexBasis);
  return Number.isFinite(value) ? value : 50;
}

function setSplitPercent(percent: number): void {
  const clamped = Math.round(Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, percent)));
  els.editorPane.style.flexBasis = `${clamped}%`;
  els.gutter.setAttribute('aria-valuenow', String(clamped));
}

function populateExamples(): void {
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Insert example…';
  els.exampleSelect.append(placeholder);
  for (const example of EXAMPLES) {
    const option = document.createElement('option');
    option.value = example.id;
    option.textContent = `${example.title} (${example.keywords[0]})`;
    els.exampleSelect.append(option);
  }
}

function wire(): void {
  enableLightDismiss();
  els.exampleSelect.addEventListener('change', () => insertExample(els.exampleSelect.value));
  els.format.addEventListener('click', format);
  els.themeSelect.addEventListener('change', () => applyTheme(els.themeSelect.value as MermaidTheme));
  els.uiTheme.addEventListener('click', () => applyUiTheme(cycleUiTheme(storedUiTheme())));
  els.copyMd.addEventListener('click', () => void copyMarkdown());
  els.share.addEventListener('click', () => void copyShare());
  els.svg.addEventListener('click', exportSvg);
  els.png.addEventListener('click', exportPng);
  initAbout(aboutEls);
  els.zoomIn.addEventListener('click', () => setZoom(zoom + 0.25));
  els.zoomOut.addEventListener('click', () => setZoom(zoom - 0.25));
  els.zoomFit.addEventListener('click', () => setZoom(1));

  els.preview.addEventListener('click', (event) => {
    const expand = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-expand]');
    if (expand) {
      const svg = expand.closest('.diagram-card')?.querySelector('svg');
      if (!svg) return;
      els.lightbox.querySelector('.lightbox-body')!.replaceChildren(svg.cloneNode(true));
      openModal(els.lightbox);
      els.lightbox.querySelector<HTMLButtonElement>('.lightbox-close')?.focus();
      return;
    }
    const head = (event.target as HTMLElement).closest('.diagram-head');
    if (head) {
      const card = head.closest('.diagram-card') as HTMLElement | null;
      const line = Number(card?.dataset.line ?? '0');
      if (line) revealLine(view, line - 1);
    }
  });
  // Escape, backdrop and the close button all dismiss via the platform; only the
  // body is kept out of the light-dismiss path by `closedby="any"` geometry.
  els.lightbox.addEventListener('close', () => {
    els.lightbox.querySelector<HTMLElement>('.lightbox-body')!.replaceChildren();
  });
  els.lightbox.querySelector('.lightbox-close')!.addEventListener('click', () => closeModal(els.lightbox));
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && event.metaKey) {
      event.preventDefault();
      els.preview.querySelector<HTMLElement>('.diagram-card')?.scrollIntoView({ block: 'start' });
    }
  });

  let dragging = false;
  els.gutter.addEventListener('pointerdown', (event) => {
    dragging = true;
    els.gutter.setPointerCapture(event.pointerId);
    els.gutter.classList.add('dragging');
  });
  els.gutter.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    setSplitFromClientX(event.clientX);
  });
  els.gutter.addEventListener('pointerup', endDrag);
  // Dragging off-window or into a system gesture must not leave the split stuck.
  els.gutter.addEventListener('pointercancel', endDrag);
  els.gutter.addEventListener('lostpointercapture', endDrag);
  els.gutter.addEventListener('keydown', (event) => {
    const current = editorPercent();
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = current - 2;
    else if (event.key === 'ArrowRight') next = current + 2;
    else if (event.key === 'Home') next = MIN_SPLIT;
    else if (event.key === 'End') next = MAX_SPLIT;
    if (next === null) return;
    event.preventDefault();
    setSplitPercent(next);
  });
  setSplitPercent(editorPercent()); // seed aria-valuenow/min/max

  function endDrag(): void {
    if (!dragging) return;
    dragging = false;
    els.gutter.classList.remove('dragging');
  }

  function setSplitFromClientX(clientX: number): void {
    const workbench = document.querySelector('.workbench')!.getBoundingClientRect();
    setSplitPercent(((clientX - workbench.left) / workbench.width) * 100);
  }

  window.addEventListener('hashchange', () => {
    // location.hash keeps the leading '#', which URLSearchParams would carry into keys.
    const shared = decodeShare(location.hash.slice(1));
    if (shared === null) return;
    const kind = buildModel(shared).kind;
    if (kind !== model.kind) mountEditor(shared, kind);
    else view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: shared } });
  });
}

function boot(): void {
  populateExamples();
  applyUiTheme(storedUiTheme());
  els.themeSelect.value = theme;
  configureMermaid(theme, document.documentElement.dataset.theme === 'dark');
  model = buildModel(initialText());
  mountEditor(model.lines.join('\n'), model.kind);
  booted = true;
  wire();
  paint();
  void run();

  // The OS can flip at any time; keep following it while on "system".
  prefersDark.addEventListener('change', () => {
    if (storedUiTheme() === 'system') applyUiTheme('system');
  });
  // Another tab may have changed the stored preference.
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEYS.ui) applyUiTheme(storedUiTheme());
  });
}

boot();
