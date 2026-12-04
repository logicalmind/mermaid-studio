import { buildModel, type DocKind } from './input-model';

/**
 * A line-granular edit: replace `deleteCount` lines starting at `line`
 * (0-based, document coordinates) with `insert`.
 */
export interface LineEdit {
  line: number;
  deleteCount: number;
  insert: string[];
}

/** Keywords that open an indented block when they start a line. */
const OPENERS = ['subgraph', 'alt', 'opt', 'loop', 'par', 'rect', 'critical', 'break', 'box', 'section', 'menu', 'case'];
/** Keywords that continue a block: dedented for this line, block stays open. */
const MID = ['else', 'and', 'option', 'default'];
/** Whole-line closers. */
const CLOSERS = ['end'];

const MAX_DEPTH = 8;
const COMMENT_ONLY = /^\s*%%(?!{)[^\n]*$/;
const INDENT = /[ ]*/;

function startsKeyword(line: string, keyword: string): boolean {
  return new RegExp(`^${keyword}(?=$|[\\s({\\[:])`, 'i').test(line);
}

/** Drop a trailing `%% comment`, leaving `%%{init}` directives intact. */
function stripTrailingComment(line: string): string {
  const index = line.search(/\s%%(?!{)/);
  return index === -1 ? line : line.slice(0, index);
}

/**
 * Types whose grammar reads indentation itself, so the author's nesting ratio
 * must survive; everything else is re-indented from block keywords. Verified by
 * formatting every example in the gallery and re-parsing the result.
 */
const INDENT_SENSITIVE = new Set(['mindmap', 'journey', 'packet', 'venn', 'venn-beta']);

function preservesRelativeIndent(declaration: string): boolean {
  const word = declaration.trim().split(/[\s[{(;:]/)[0]?.toLowerCase() ?? '';
  return INDENT_SENSITIVE.has(word);
}

/**
 * Re-indent and trim one diagram body. Idempotent: running it on already
 * formatted text produces no changes.
 */
export function formatDiagram(source: string): string[] {
  const lines = source.split('\n');
  const out: string[] = [];
  let depth = 0;
  let baseIndent: number | null = null;
  let blankRun = 0;
  let sawContent = false;
  const keepIndent = preservesRelativeIndent(lines.find((line) => line.trim() && !COMMENT_ONLY.test(line)) ?? '');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\t/g, '  ').replace(/[ \u00a0]+$/, '');
    const trimmed = line.trim();

    if (!trimmed) {
      blankRun += 1;
      if (sawContent && blankRun === 1 && i < lines.length - 1) out.push('');
      continue;
    }
    blankRun = 0;
    sawContent = true;

    const body = stripTrailingComment(trimmed);
    let text: string;

    if (i === 0) {
      text = trimmed;
    } else if (keepIndent) {
      const raw = INDENT.exec(line)![0].length;
      if (baseIndent === null) baseIndent = raw;
      const level = Math.max(0, Math.round((raw - baseIndent) / 2));
      text = '  '.repeat(Math.min(level, MAX_DEPTH)) + trimmed;
    } else {
      const closes = CLOSERS.some((keyword) => body.toLowerCase() === keyword);
      const continues = MID.some((keyword) => body.toLowerCase().startsWith(keyword) && startsKeyword(body, keyword));
      const indent = closes || continues ? Math.max(0, depth - 1) : depth;
      text = '  '.repeat(Math.min(indent, MAX_DEPTH)) + trimmed;
    }
    out.push(text);

    const opens = OPENERS.some((keyword) => startsKeyword(body, keyword)) || (/[{(]$/.test(body) && !body.startsWith('%%'));
    if (opens) depth = Math.min(depth + 1, MAX_DEPTH);
    if (CLOSERS.some((keyword) => body.toLowerCase() === keyword) || body.startsWith('}')) depth = Math.max(0, depth - 1);
  }

  // A single trailing newline is idiomatic, not untidy; more than one is not.
  while (out.length > 1 && out[out.length - 1] === '') out.pop();
  if (out.length && lines.length > 1 && lines[lines.length - 1].trim() === '') out.push('');
  return out;
}

/** One edit replacing the differing middle of `original` -> `formatted`. */
function lineDiff(line: number, original: string[], formatted: string[]): LineEdit | null {
  let prefix = 0;
  while (prefix < original.length && prefix < formatted.length && original[prefix] === formatted[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < original.length - prefix &&
    suffix < formatted.length - prefix &&
    original[original.length - 1 - suffix] === formatted[formatted.length - 1 - suffix]
  ) {
    suffix++;
  }
  const deleteCount = original.length - prefix - suffix;
  const insert = formatted.slice(prefix, formatted.length - suffix);
  if (deleteCount === 0 && insert.length === 0) return null;
  return { line: line + prefix, deleteCount, insert };
}

/** Normalise a mermaid fence info string: `​```Mermaid` -> `​```mermaid`, `mmd` -> `mermaid`. */
function normalizeFenceInfo(line: string): string {
  return line.replace(/^(\s*(?:`{3,}|~{3,})\s*)(mermaid|mmd)(.*)$/i, (_all, head: string, lang: string, rest: string) => {
    return `${head}${lang.toLowerCase() === 'mmd' ? 'mermaid' : lang.toLowerCase()}${rest}`;
  });
}

/**
 * Edits for the conservative document formatter.
 *
 * Inside mermaid fences: tabs to spaces, trailing whitespace dropped,
 * keyword-aware re-indentation, blank-line runs collapsed to one. Outside
 * fences only the mermaid fence info casing is touched — prose is never reflowed.
 *
 * `keepLines` are document lines the user is editing right now, so the cursor
 * is never fighting the formatter mid-word.
 */
export function computeFormatEdits(text: string, kind: DocKind, keepLines: Set<number> = new Set()): LineEdit[] {
  const lines = text.split('\n');
  const edits: LineEdit[] = [];
  const guarded = (edit: LineEdit | null): void => {
    if (!edit) return;
    if (edit.insert.length === 1 && edit.deleteCount === 1 && keepLines.has(edit.line)) return;
    for (let i = 0; i < edit.deleteCount; i++) if (keepLines.has(edit.line + i)) return;
    edits.push(edit);
  };

  if (kind === 'diagram') {
    guarded(lineDiff(0, lines, formatDiagram(text)));
    return edits;
  }

  const model = buildModel(text);
  const inFence = new Set<number>();
  for (const region of model.diagrams) {
    const original = region.source === '' ? [] : region.source.split('\n');
    guarded(lineDiff(region.lineOffset, original, formatDiagram(region.source)));
    for (let i = region.lineOffset; i < region.lineOffset + original.length; i++) inFence.add(i);
  }
  for (let i = 0; i < lines.length; i++) {
    if (inFence.has(i)) continue;
    const normalized = normalizeFenceInfo(lines[i]);
    if (normalized !== lines[i]) guarded({ line: i, deleteCount: 1, insert: [normalized] });
  }
  return edits;
}

/** Apply edits bottom-up so earlier line indices stay valid. */
export function applyEdits(lines: string[], edits: LineEdit[]): string[] {
  const out = lines.slice();
  for (const edit of edits.slice().sort((a, b) => b.line - a.line)) {
    out.splice(edit.line, edit.deleteCount, ...edit.insert);
  }
  return out;
}
