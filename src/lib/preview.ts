import MarkdownIt from 'markdown-it';
import type { DiagramRegion } from './input-model';

export interface DiagramOutput {
  state: 'ok' | 'error' | 'pending';
  diagramType?: string;
  svg?: string;
  /** Pre-rendered error markup for the card body. */
  errorHtml?: string;
}

const md = new MarkdownIt({ html: false, linkify: true, typographer: false });

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
}

/**
 * Render a markdown document in document order: prose segments through
 * markdown-it, mermaid fences as cards fed by `outputs`.
 */
export function renderDocument(lines: string[], regions: DiagramRegion[], outputs: Map<string, DiagramOutput>): string {
  const byOpenLine = new Map<number, DiagramRegion>();
  for (const region of regions) if (region.block) byOpenLine.set(region.block.openLine, region);

  const parts: string[] = [];
  let cursor = 0;
  for (const openLine of [...byOpenLine.keys()].sort((a, b) => a - b)) {
    const region = byOpenLine.get(openLine)!;
    const block = region.block!;
    if (openLine > cursor) parts.push(md.render(lines.slice(cursor, openLine).join('\n')));
    parts.push(card(region, outputs.get(region.id)));
    cursor = block.closeLine + 1;
  }
  if (cursor < lines.length) parts.push(md.render(lines.slice(cursor).join('\n')));
  return parts.join('');
}

function card(region: DiagramRegion, out: DiagramOutput | undefined): string {
  const state = out?.state ?? 'pending';
  const body =
    state === 'ok' && out?.svg
      ? out.svg
      : `<div class="diagram-error">${out?.errorHtml ?? '<span class="where">Rendering…</span>'}</div>`;
  const label = out?.diagramType ? out.diagramType : 'mermaid';
  const line = region.lineOffset + 1;
  return `<section class="diagram-card" data-region="${region.id}" data-line="${line}" data-state="${state}">
  <div class="diagram-head">
    <span class="kind">${escapeHtml(label)}</span>
    <span class="at">line ${line}</span>
    <span class="spacer"></span>
    <button class="expand" type="button" data-expand="${region.id}">Expand</button>
  </div>
  <div class="diagram-body">${body}</div>
</section>`;
}

/** Single-diagram mode: no markdown wrapper, just the card. */
export function renderSingle(region: DiagramRegion, out: DiagramOutput | undefined, emptyHint: string): string {
  if (region.source.trim() === '') return `<div class="empty-preview">${emptyHint}</div>`;
  return card(region, out);
}

/** Error markup with the offending source line and a caret under the column. */
export function errorHtml(
  message: string,
  sourceLines: string[],
  at: { line: number; column: number },
  documentLine: number,
): string {
  const text = sourceLines[at.line] ?? '';
  const caret = ' '.repeat(Math.max(0, at.column)) + '^';
  return (
    `<span class="where">Line ${documentLine}, column ${at.column + 1}</span>` +
    escapeHtml(message) +
    (text.trim()
      ? `<span class="context">${escapeHtml(text)}\n<span class="caret">${caret}</span></span>`
      : '')
  );
}
