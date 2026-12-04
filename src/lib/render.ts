import mermaid from 'mermaid';
import { buildLineMap, toRange, type SourceRange } from './diagnostics';

export type MermaidTheme = 'default' | 'dark' | 'forest' | 'neutral' | 'base';

let configuredTheme: MermaidTheme | null = null;
let idSeq = 0;
export function configureMermaid(mermaidTheme: MermaidTheme, dark: boolean): void {
  configuredTheme = mermaidTheme;
  mermaid.initialize({
    startOnLoad: false,
    theme: mermaidTheme,
    securityLevel: 'loose',
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    darkMode: dark,
    suppressErrorRendering: true,
    flowchart: { htmlLabels: true },
    logLevel: 'fatal',
  });
}

/**
 * mermaid keeps diagram type and config in module globals, so parse and render
 * calls for different diagrams must never interleave.
 */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function themeIsSettled(theme: MermaidTheme): boolean {
  return configuredTheme === theme;
}

export interface DiagramOutcome {
  ok: boolean;
  diagramType?: string;
  svg?: string;
  /** Normalised position + message, in coordinates of `source`. */
  error?: SourceRange;
}

/** Parse only: cheap enough to run on every keystroke. */
export function checkDiagram(source: string): Promise<DiagramOutcome> {
  const lineMap = buildLineMap(source);
  return exclusive(async () => {
    try {
      const parsed = await mermaid.parse(source);
      return { ok: true, diagramType: parsed.diagramType } satisfies DiagramOutcome;
    } catch (error) {
      return { ok: false, error: toRange(error, source, lineMap) } satisfies DiagramOutcome;
    }
  });
}

/** Render to an SVG string. Assumes the source already parses. */
export function renderDiagram(source: string, label: string): Promise<{ svg: string } | { error: SourceRange }> {
  const lineMap = buildLineMap(source);
  const id = `mm-diagram-${(idSeq += 1)}`;
  return exclusive(async () => {
    try {
      const { svg } = await mermaid.render(id, source, detachedHost(label));
      return { svg: sanitize(svg) };
    } catch (error) {
      document.getElementById(`d-${id}`)?.remove();
      return { error: toRange(error, source, lineMap) };
    }
  });
}

/**
 * mermaid.render needs a host element that is in the document for measurement;
 * an off-screen container keeps that measurement honest without flashing.
 */
function detachedHost(label: string): HTMLElement {
  let host = document.getElementById('mermaid-measure-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'mermaid-measure-host';
    host.setAttribute('aria-hidden', 'true');
    document.body.appendChild(host);
  }
  host.setAttribute('data-label', label);
  return host;
}

/** Strip scripts and event handlers from generated SVG before it hits innerHTML. */
function sanitize(svg: string): string {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() === 'parsererror') return svg;
  for (const node of Array.from(root.querySelectorAll('script'))) node.remove();
  for (const node of Array.from(root.querySelectorAll('*'))) {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || (name === 'href' && attr.value.trim().toLowerCase().startsWith('javascript:'))) {
        node.removeAttribute(attr.name);
      }
    }
  }
  return new XMLSerializer().serializeToString(root);
}
