/**
 * Fence scanner: finds fenced code blocks in a markdown document and reports
 * both line indices and character offsets, so the editor and the preview can
 * address the same region.
 */

export interface CodeBlock {
  /** Info string as written, e.g. `mermaid` or `Mermaid title=x`. */
  info: string;
  /** Lowercased first info token, empty for untitled fences. */
  lang: string;
  /** Line index of the opening fence. */
  openLine: number;
  /** Line index of the closing fence, or the last line when unclosed. */
  closeLine: number;
  /** True when the document ends without a closing fence. */
  unclosed: boolean;
  /** First/last content line index (exclusive end). */
  contentStart: number;
  contentEnd: number;
  /** Character offset of the first content character. */
  contentFrom: number;
  /** Character offset just past the last content character (excludes the newline before the closing fence). */
  contentTo: number;
  fenceChar: string;
  fenceLen: number;
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

export function scanFences(lines: string[]): CodeBlock[] {
  const blocks: CodeBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const open = FENCE_RE.exec(lines[i]);
    if (!open) {
      i++;
      continue;
    }
    const fenceChar = open[1][0];
    const fenceLen = open[1].length;
    const info = open[2].trimEnd();
    // A backtick fence's info string may not contain a backtick (CommonMark).
    if (fenceChar === '`' && info.includes('`')) {
      i++;
      continue;
    }
    const contentStart = i + 1;
    let closeLine = -1;
    const closeRe = new RegExp(`^ {0,3}${fenceChar === '`' ? '`' : '~'}{${fenceLen},}\\s*$`);
    for (let j = contentStart; j < lines.length; j++) {
      if (closeRe.test(lines[j])) {
        closeLine = j;
        break;
      }
    }
    const unclosed = closeLine === -1;
    const contentEnd = unclosed ? lines.length : closeLine;
    let contentFrom = 0;
    for (let j = 0; j < contentStart; j++) contentFrom += lines[j].length + 1;
    let contentTo = contentFrom;
    for (let j = contentStart; j < contentEnd; j++) contentTo += lines[j].length + 1;
    if (!unclosed && contentEnd > contentStart) contentTo -= 1; // drop newline before closing fence
    blocks.push({
      info,
      lang: (info.split(/\s+/)[0] ?? '').toLowerCase(),
      openLine: i,
      closeLine: unclosed ? lines.length - 1 : closeLine,
      unclosed,
      contentStart,
      contentEnd,
      contentFrom,
      contentTo,
      fenceChar,
      fenceLen,
    });
    i = contentEnd + (unclosed ? 1 : 1);
  }
  return blocks;
}
