import { KEYWORD_SET } from './keywords';
import { scanFences, type CodeBlock } from './fences';

export type DocKind = 'markdown' | 'diagram';

export interface DiagramRegion {
  /** Stable id derived from the block position; changes when the doc is edited structurally. */
  id: string;
  /** Diagram source, exactly as it appears in the document. */
  source: string;
  /** Line index of the first source line, within the whole document. */
  lineOffset: number;
  /** Character offset of the first source character within the whole document. */
  charFrom: number;
  charTo: number;
  /** The fence that contains it, absent in single-diagram mode. */
  block: CodeBlock | null;
}

export interface DocumentModel {
  kind: DocKind;
  lines: string[];
  diagrams: DiagramRegion[];
  fences: CodeBlock[];
}

/** Leading directive/frontmatter noise that can precede a diagram keyword. */
function firstMeaningfulLine(lines: string[]): { line: string; index: number } {
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('%%')) continue; // %%comment or %%{init}%%
    if (trimmed === '---') continue; // frontmatter delimiter
    return { line: trimmed, index: i };
  }
  return { line: '', index: -1 };
}

export function startsWithDiagramKeyword(text: string): boolean {
  const { line } = firstMeaningfulLine(text.split('\n'));
  const word = line.split(/[\s[{(;:]/)[0] ?? '';
  return KEYWORD_SET.has(word);
}

export function detectKind(text: string): DocKind {
  const lines = text.split('\n');
  const fences = scanFences(lines);
  if (fences.some((fence) => fence.lang === 'mermaid' || fence.lang === 'mmd')) return 'markdown';
  if (!text.trim()) return 'diagram';
  // A document that is nothing but one diagram body.
  if (fences.length === 0 && startsWithDiagramKeyword(text)) return 'diagram';
  return 'markdown';
}

export function buildModel(text: string): DocumentModel {
  const lines = text.split('\n');
  const fences = scanFences(lines);
  const kind = detectKind(text);
  const diagrams: DiagramRegion[] = [];

  if (kind === 'diagram') {
    if (text.trim()) {
      diagrams.push({
        id: 'doc',
        source: text,
        lineOffset: 0,
        charFrom: 0,
        charTo: text.length,
        block: null,
      });
    }
  } else {
    for (const fence of fences) {
      if (fence.lang !== 'mermaid' && fence.lang !== 'mmd') continue;
      diagrams.push({
        id: `f${fence.openLine}`,
        source: lines.slice(fence.contentStart, fence.contentEnd).join('\n'),
        lineOffset: fence.contentStart,
        charFrom: fence.contentFrom,
        charTo: fence.contentTo,
        block: fence,
      });
    }
  }
  return { kind, lines, diagrams, fences };
}

export function isMermaidInfo(info: string): boolean {
  const lang = (info.split(/\s+/)[0] ?? '').toLowerCase();
  return lang === 'mermaid' || lang === 'mmd';
}
