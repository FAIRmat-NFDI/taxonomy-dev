import type { CommentAnchor, LineSpan, LoadedSource, NodeFacts } from '@/api';
import type { OntologyNode } from '@/hooks/usePresets';
import { config } from '@/config';

/**
 * What an issue is about: the selected node (or, with nothing selected, the ontology itself)
 * at its place in the file — lines, branch and commit — so the issue links back
 * to exactly the Turtle it discusses.
 */
export interface IssueReference {
  /** Node id (an IRI, or an anonymous node's id). */
  nodeId: string;
  label: string;
  kind: string;
  /** IRI, for named nodes. */
  iri?: string;
  /** All statement blocks of the node in the file (first one is the anchor). */
  spans: LineSpan[];
  /** Commit if known (stable links), else the branch name. */
  ref: string;
  /** Hidden machine-readable anchor stored with the issue. */
  anchor: CommentAnchor;
  /** Markdown line placed at the top of the description. */
  markdown: string;
}

/** GitHub link to a line range of the ontology file. */
export function sourceUrl(source: LoadedSource, span: LineSpan): string {
  const lines = span.start === span.end ? `L${span.start}` : `L${span.start}-L${span.end}`;
  return `${config.githubWebUrl}/${source.owner}/${source.repo}/blob/${source.commit ?? source.branch}/${source.path}#${lines}`;
}

const linesText = (span: LineSpan) => (span.start === span.end ? `L${span.start}` : `L${span.start}–L${span.end}`);

/**
 * The reference for one node (its facts from the view and the file); the ontology's own name (its view query) for
 * the ontology itself. Null for no node.
 */
export function issueReference(source: LoadedSource, node: NodeFacts | null, ontology: OntologyNode | null = null): IssueReference | null {
  if (!node) return null;
  const id = node.id;
  const label = (ontology?.id === id ? ontology.label : null) ?? node.label;
  const kind = node.kind ?? (node.blank ? 'Anonymous node' : 'Resource');
  const iri = node.blank ? undefined : id;
  const spans = node.spans;

  const ref = source.commit ?? source.branch;
  const first = spans[0];
  // The first block is the anchor; further blocks are only counted (the reference card lists them all).
  const more = spans.length > 1 ? ` (+${spans.length - 1} more)` : '';
  const where = first ? `[\`${source.path}\` ${linesText(first)}](${sourceUrl(source, first)})${more}` : `\`${source.path}\``;
  const name = iri ? `[${label}](${iri})` : `\`${label}\``;
  const commit = source.commit ? ` @ \`${source.commit.slice(0, 7)}\`` : '';

  return {
    nodeId: id,
    label,
    kind,
    iri,
    spans,
    ref,
    anchor: { filePath: source.path, entityIri: id, lineStart: first?.start, lineEnd: first?.end, ref },
    markdown: `> **Reference:** ${kind.toLowerCase()} ${name} · ${where} · \`${source.branch}\`${commit}`,
  };
}
