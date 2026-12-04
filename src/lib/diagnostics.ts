/**
 * Maps mermaid parse failures onto positions in the user's original text.
 *
 * Mermaid parses *cleaned* text: CRLF collapsed to LF, frontmatter removed and
 * whole-line `%%` comments deleted, so reported line numbers are relative to a
 * document that is shorter than the one on screen. `lineMap` rebuilds that
 * transformation as an index mapping so a squiggle lands on the right line.
 */

export interface SourcePosition {
  line: number;
  column: number;
}

export interface SourceRange {
  from: SourcePosition;
  to: SourcePosition;
  message: string;
  severity: 'error' | 'warning';
}

/** cleaned line index (0-based) -> original line index (0-based) */
export function buildLineMap(source: string): number[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const kept: number[] = [];

  let start = 0;
  while (start < lines.length && lines[start].trim() === '') start++;
  if (start < lines.length && lines[start].trim() === '---') {
    let end = -1;
    for (let i = start + 1; i < lines.length; i++) {
      const t = lines[i].trim();
      if (t === '---' || t === '...') {
        end = i;
        break;
      }
    }
    if (end !== -1) start = end + 1;
  }

  for (let i = start; i < lines.length; i++) {
    if (/^\s*%%(?!{)[^\n]*$/.test(lines[i])) continue;
    kept.push(i);
  }
  return kept;
}

interface JisonHash {
  loc?: { first_line: number; first_column: number; last_line: number; last_column: number };
  token?: string | number;
  line?: number;
  expected?: string[];
}

function asHash(error: unknown): JisonHash | null {
  if (typeof error !== 'object' || error === null || !('hash' in error)) return null;
  const hash: unknown = error.hash;
  return typeof hash === 'object' && hash !== null ? (hash as JisonHash) : null;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string') return error;
  return String(error);
}

function shorten(expected: string[] | undefined, got: string | undefined): string {
  if (!expected || expected.length === 0) {
    return got ? `Unexpected ${got}.` : 'Syntax error.';
  }
  const shown = expected.slice(0, 6).map((token) => token.replace(/^'|'$/g, ''));
  const hidden = expected.length - shown.length;
  const more = hidden > 0 ? ` (+${hidden} more)` : '';
  return `Expected ${shown.join(', ')}${more}${got ? `, got ${got}` : ''}.`;
}

/** `Parsing failed:  Parse error on line 4, column 8: Expecting ... but found ...` */
function parseLangium(message: string): { line: number; column: number; detail: string } | null {
  const match = /Parse error on line (\d+), column (\d+):\s*([\s\S]*)/.exec(message);
  if (!match) return null;
  return { line: Number(match[1]), column: Number(match[2]), detail: match[3].trim().replace(/\s+`/g, ' ') };
}

/**
 * Convert a thrown parse/render error into a range inside `source`.
 * `lineMap` maps cleaned lines to source lines; positions are clamped to the text.
 */
export function toRange(error: unknown, source: string, lineMap: number[]): SourceRange {
  const message = messageOf(error);
  const lines = source.split('\n');
  const clamp = (line: number, column: number): SourcePosition => {
    const l = Math.max(0, Math.min(line, lines.length - 1));
    const text = lines[l] ?? '';
    const cleaned = /\s*$/.exec(text)![0].length > 0 && column >= text.trimEnd().length ? text.trimEnd().length : column;
    return { line: l, column: Math.max(0, Math.min(Math.max(0, cleaned), Math.max(0, text.length))) };
  };
  const toSourceLine = (cleanedLine0: number): number => {
    const mapped = lineMap[cleanedLine0];
    return mapped ?? (lineMap.length ? lineMap[lineMap.length - 1] : 0);
  };
  /**
   * Errors reported past the last line (a missing edge, an unterminated block)
   * clamp onto that line, where `from` and `to` would land on the same
   * character and draw nothing. Underline the last line with content instead.
   */
  const anchored = (from: SourcePosition, to: SourcePosition): { from: SourcePosition; to: SourcePosition } => {
    if (from.line !== to.line || from.column !== to.column) return { from, to };
    // The reported line usually still has content worth underlining; only when
    // it is blank (error past the last line) walk back to the nearest one.
    for (let l = from.line; l >= 0; l--) {
      const text = lines[l].trimEnd();
      if (!text.trim()) continue;
      const column = Math.max(0, lines[l].length - text.length);
      return { from: { line: l, column }, to: { line: l, column: text.length } };
    }
    return { from: { line: 0, column: 0 }, to: { line: 0, column: 1 } };
  };

  const hash = asHash(error);
  if (hash?.loc) {
    const loc = hash.loc;
    // jison reports end-of-input as a numeric token type, which reads badly.
    const raw = hash.token === undefined ? undefined : String(hash.token);
    const token = raw === undefined || raw === 'EOF' || /^\d+$/.test(raw) ? 'end of input' : raw;
    const detail = shorten(hash.expected, token);
    const fromLine = toSourceLine(loc.first_line - 1);
    const toLine = toSourceLine(Math.max(loc.first_line - 1, loc.last_line - 1));
    return {
      ...anchored(clamp(fromLine, loc.first_column), clamp(toLine, Math.max(loc.last_column, loc.first_column + 1))),
      message: detail,
      severity: 'error',
    };
  }

  const langium = parseLangium(message);
  if (langium) {
    const fromLine = toSourceLine(langium.line - 1);
    const column = Math.max(0, langium.column - 1);
    return {
      ...anchored(clamp(fromLine, column), clamp(fromLine, column + 1)),
      message: langium.detail.replace(/^Expecting\b/, 'Expected').slice(0, 240),
      severity: 'error',
    };
  }

  const numbered = /Parse error on line (\d+)/.exec(message);
  if (numbered) {
    const fromLine = toSourceLine(Number(numbered[1]) - 1);
    return {
      from: clamp(fromLine, 0),
      to: clamp(fromLine, Math.max(1, (lines[fromLine] ?? '').length)),
      message: message.split('\n').slice(3).join(' ').trim() || message.split('\n')[0],
      severity: 'error',
    };
  }

  // Unknown diagram type or a failure without position information.
  const firstContent = lines.findIndex((line) => line.trim() !== '');
  const at = firstContent === -1 ? 0 : firstContent;
  return {
    from: clamp(at, 0),
    to: clamp(at, Math.max(1, (lines[at] ?? '').length)),
    message: message.replace(/\s+/g, ' ').trim().slice(0, 300),
    severity: 'error',
  };
}
