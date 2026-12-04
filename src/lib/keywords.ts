/**
 * Leading keywords mermaid's type detector accepts, verified against mermaid
 * 12.4 by parsing `<keyword>` and checking that a diagram type is recognised
 * (no `UnknownDiagramError`). Mermaid's detectors are case-sensitive, so this
 * list is matched exactly as written.
 *
 * Only used to decide whether pasted text is one bare diagram or a markdown
 * document — the authoritative check is always `mermaid.parse`.
 */
export const DIAGRAM_KEYWORDS: readonly string[] = [
  'C4Component',
  'C4Container',
  'C4Context',
  'C4Deployment',
  'C4Dynamic',
  'agentflow',
  'agentflow-beta',
  'architecture',
  'architecture-beta',
  'block',
  'block-beta',
  'classDiagram',
  'cynefin-beta',
  'erDiagram',
  'eventmodeling',
  'flowchart',
  'flowchart-elk',
  'gantt',
  'gitGraph',
  'graph',
  'info',
  'ishikawa',
  'ishikawa-beta',
  'journey',
  'kanban',
  'mindmap',
  'packet',
  'packet-beta',
  'pie',
  'pieChart',
  'quadrantChart',
  'radar-beta',
  'railroad-abnf-beta',
  'railroad-beta',
  'railroad-ebnf-beta',
  'railroad-peg-beta',
  'requirement',
  'requirementDiagram',
  'sankey',
  'sankey-beta',
  'sequenceDiagram',
  'stateDiagram',
  'stateDiagram-v2',
  'swimlane-beta',
  'timeline',
  'treeView-beta',
  'treemap',
  'treemap-beta',
  'usecase-beta',
  'venn-beta',
  'wardley-beta',
  'xychart',
  'xychart-beta',
];

export const KEYWORD_SET: ReadonlySet<string> = new Set(DIAGRAM_KEYWORDS);
