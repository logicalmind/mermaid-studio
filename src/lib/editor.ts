import { EditorState, type Extension, type TransactionSpec } from '@codemirror/state';
import { EditorView, keymap, type ViewUpdate, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, highlightSpecialChars, rectangularSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  indentOnInput,
  syntaxHighlighting,
  defaultHighlightStyle,
  HighlightStyle,
} from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { mermaid as mermaidLang, mermaidLanguageDescription, mermaidTags } from 'codemirror-lang-mermaid';

import { buildModel, type DocKind, type DocumentModel } from './input-model';
import { computeFormatEdits, type LineEdit } from './format';
import { checkDiagram } from './render';

/** Lines the caret sits on: the formatter leaves them alone so it never fights typing. */
export function caretLines(view: EditorView): Set<number> {
  const lines = new Set<number>();
  for (const range of view.state.selection.ranges) {
    lines.add(view.state.doc.lineAt(range.from).number - 1);
    lines.add(view.state.doc.lineAt(range.to).number - 1);
  }
  return lines;
}

/** Character offset where document line `line0` (0-based) begins. */
function lineStart(state: EditorState, line0: number): number {
  return state.doc.line(Math.min(state.doc.lines, line0 + 1)).from;
}

/**
 * Apply the conservative formatter, preserving the caret. A single line that
 * was only re-indented keeps the caret's column relative to the trimmed text.
 */
export function formatDocument(view: EditorView): boolean {
  const state = view.state;
  const text = state.doc.toString();
  const kind: DocKind = buildModel(text).kind;
  const edits = computeFormatEdits(text, kind, caretLines(view));
  if (edits.length === 0) return false;
  view.dispatch(formatTransaction(state, edits));
  return true;
}

export function formatTransaction(state: EditorState, edits: LineEdit[]): TransactionSpec {
  const sorted = edits.slice().sort((a, b) => a.line - b.line);
  const anchor = state.selection.main.head;
  const anchorLine0 = state.doc.lineAt(anchor).number - 1;
  let anchorShift = 0;

  const changes = sorted.map((edit) => {
    const from = lineStart(state, edit.line);
    const to =
      edit.deleteCount === 0
        ? from
        : state.doc.line(Math.min(state.doc.lines, edit.line + edit.deleteCount)).to;
    const delta = edit.insert.join('\n').length - (to - from);
    if (edit.line + edit.deleteCount <= anchorLine0) {
      anchorShift += delta;
    } else if (edit.deleteCount === 1 && edit.insert.length === 1 && edit.line === anchorLine0) {
      const before = state.doc.line(edit.line + 1).text;
      const after = edit.insert[0];
      const beforeLead = before.length - before.trimStart().length;
      const afterLead = after.length - after.trimStart().length;
      anchorShift += afterLead - beforeLead;
    }
    return { from, to, insert: edit.insert.join('\n') };
  });

  return {
    changes,
    selection: { anchor: Math.max(0, Math.min(state.doc.length + anchorShift, anchor + anchorShift)) },
    scrollIntoView: true,
    userEvent: 'format',
  };
}

/** Jump the editor to a document line (0-based) and focus it. */
export function revealLine(view: EditorView, line0: number): void {
  const line = Math.max(1, Math.min(view.state.doc.lines, line0 + 1));
  const pos = view.state.doc.line(line).from;
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: 'center' }),
    userEvent: '+select.pointer',
  });
  view.focus();
}

/** True when the formatter would change the document right now. */
export function formatPending(model: DocumentModel): boolean {
  const text = model.lines.join('\n');
  return computeFormatEdits(text, model.kind).length > 0;
}

const mermaidHighlight = HighlightStyle.define([
  { tag: mermaidTags.diagramName, color: 'var(--accent)', fontWeight: '600' },
]);

function baseExtensions(extra: Extension[]): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    history(),
    drawSelection(),
    rectangularSelection(),
    highlightSpecialChars(),
    foldGutter(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    highlightSelectionMatches(),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    syntaxHighlighting(mermaidHighlight),
    lintGutter(),
    EditorView.lineWrapping,
    keymap.of([
      // macOS reports Shift+f as 'F' with Alt (w3c base fallback is skipped), other
      // platforms resolve through base name 'f' — bind both spellings.
      { key: 'Alt-Shift-f', run: formatDocument, preventDefault: true },
      { key: 'Alt-Shift-F', run: formatDocument, preventDefault: true },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...completionKeymap,
      ...searchKeymap,
      indentWithTab,
    ]),
    ...extra,
  ];
}

/** Rebuild an editor state when the document kind flips. Language cannot be swapped in place. */
export function createState(text: string, kind: DocKind, onUpdate: (payload: ViewUpdate) => void): EditorState {
  const extra: Extension[] = [
    EditorView.updateListener.of(onUpdate),
    ...(kind === 'markdown'
      ? [markdown({ base: markdownLanguage, codeLanguages: [mermaidLanguageDescription], addKeymap: true })]
      : [mermaidLang()]),
  ];
  return EditorState.create({ doc: text, extensions: baseExtensions(extra) });
}

export interface RegionResult {
  ok: boolean;
  diagramType?: string;
  message?: string;
  /** Character range of the error in whole-document coordinates. */
  from: number;
  to: number;
}

/**
 * Parses every diagram region of the current model and publishes CodeMirror
 * diagnostics in whole-document coordinates. Results are dropped when a newer
 * run has started, so typing never shows stale squiggles.
 */
export class DiagnosticPipeline {
  private view: EditorView | null = null;
  private token = 0;

  attach(view: EditorView): void {
    this.view = view;
  }

  async run(model: DocumentModel): Promise<Map<string, RegionResult>> {
    const token = (this.token += 1);
    const results = new Map<string, RegionResult>();
    const diagnostics: Diagnostic[] = [];
    const docLength = model.lines.join('\n').length;

    for (const region of model.diagrams) {
      const outcome = await checkDiagram(region.source);
      if (outcome.ok) {
        results.set(region.id, { ok: true, diagramType: outcome.diagramType, from: region.charFrom, to: region.charTo });
        continue;
      }
      const range = outcome.error!;
      const from = Math.min(region.charFrom + offsetIn(model, region.lineOffset, range.from), docLength);
      const to = Math.max(from + 1, Math.min(region.charFrom + offsetIn(model, region.lineOffset, range.to), docLength));
      diagnostics.push({ from, to, severity: 'error', message: range.message });
      results.set(region.id, { ok: false, message: range.message, from, to });
    }

    if (token === this.token) this.publish(diagnostics);
    return results;
  }

  publish(diagnostics: Diagnostic[]): void {
    if (!this.view) return;
    // `setDiagnostics` (not the bare effect) also installs the decoration
    // extensions the underlines need, since we drive linting ourselves.
    const spec = setDiagnostics(this.view.state, diagnostics) as unknown as Parameters<EditorView['dispatch']>[0];
    this.view.dispatch(spec);
  }

  invalidate(): void {
    this.token += 1;
  }
}

/** Character offset of a (line, column) pair inside a region that starts at document line `lineOffset`. */
function offsetIn(model: DocumentModel, lineOffset: number, position: { line: number; column: number }): number {
  let offset = 0;
  for (let i = lineOffset; i < lineOffset + position.line; i++) offset += (model.lines[i]?.length ?? 0) + 1;
  return offset + position.column;
}
