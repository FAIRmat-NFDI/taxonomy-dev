import type { LineSpan, OntologyModel, ParsedOntology } from '../types';
import type { OntologyGraph } from './graph';
import type { GraphTriple } from './sparqlResult';

/** A triple of the file, with its line. */
export type DocumentTriple = GraphTriple & { line: number };

/** One node of the file (an IRI or a blank-node id, the SPARQL store's ids): plain RDF, no vocabulary. */
export interface RdfNode {
  /** The triples it is the subject of, in file order, with the line of each. */
  triples: DocumentTriple[];
  /** The statement blocks (`subject … .`) its triples are in, in file order. */
  spans: LineSpan[];
  /** The subjects of the triples that point at it, in file order. */
  incoming: string[];
}

/** The ontology file as RDF: every node by id. Built with the parse (in the worker); plain data. */
export interface RdfDocument {
  nodes: Record<string, RdfNode>;
  lineCount: number;
  tripleCount: number;
}

/** Builds the document from the parser's located triples. */
export function rdfDocument(parsed: ParsedOntology): RdfDocument {
  const nodes: Record<string, RdfNode> = {};
  const node = (id: string) => (nodes[id] ??= { triples: [], spans: [], incoming: [] });
  for (const t of parsed.triples) {
    const s = node(t.subject.value);
    const literal = t.object.termType === 'Literal';
    const language = t.object.termType === 'Literal' ? t.object.language : undefined;
    s.triples.push({
      subject: t.subject.value,
      predicate: t.predicate.value,
      object: t.object.value,
      ...(literal ? { literal: true as const } : {}),
      ...(language ? { language } : {}),
      line: t.line,
    });
    const span = parsed.statements[t.statement];
    if (span && !s.spans.includes(span)) s.spans.push(span);
    if (!literal) {
      const target = node(t.object.value);
      if (!target.incoming.includes(t.subject.value)) target.incoming.push(t.subject.value);
    }
  }
  // A node only pointed at (no triples of its own) is not defined in this file.
  return { nodes, lineCount: parsed.lineCount, tripleCount: parsed.triples.length };
}

/** The loaded model: the file as plain triples (what queries and the views say comes from SPARQL). */
export const ontologyModel = (parsed: ParsedOntology): OntologyModel => ({ document: rdfDocument(parsed) });

export const isBlankId = (id: string) => !id.includes(':');

/** What a view says about one node, else what the file says: for node pages, issues and /vocab. */
export interface NodeFacts {
  id: string;
  /** Its name in the view (its graph, else its labels query), else its id. */
  label: string;
  /** Its kind's legend name in the view's graph, else what its labels query says. */
  kind: string | null;
  blank: boolean;
  /** No triples about it in the file. */
  external: boolean;
  deprecated: boolean;
  /** Where it is written: an IRI's statement blocks; an anonymous node's lines (its triples and the anonymous nodes inside it). */
  spans: LineSpan[];
  /** The subjects of the triples that point at it. */
  incoming: string[];
}

/** The view's part: its graph, and its labels query's names and kinds. */
export interface ViewFacts {
  graph: OntologyGraph | null;
  labels: Record<string, string>;
  kinds: Record<string, string>;
}

/** An anonymous node's lines: from its first to its last triple, the anonymous nodes inside it included. */
export function blankSpan(model: OntologyModel, id: string): LineSpan[] {
  const lines: number[] = [];
  const seen = new Set<string>();
  const walk = (n: string) => {
    if (seen.has(n)) return;
    seen.add(n);
    for (const t of model.document.nodes[n]?.triples ?? []) {
      lines.push(t.line);
      if (!t.literal && isBlankId(t.object)) walk(t.object);
    }
  };
  walk(id);
  return lines.length ? [{ start: Math.min(...lines), end: Math.max(...lines) }] : [];
}

/** The facts about one node, or null when neither the file nor the view has it. */
export function nodeFacts(model: OntologyModel, id: string, view: ViewFacts | null): NodeFacts | null {
  const doc = model.document.nodes[id];
  const drawn = view?.graph?.nodes.find((n) => n.id === id);
  if (!doc && !drawn && !view?.labels[id]) return null;
  const blank = isBlankId(id);
  return {
    id,
    label: (drawn && drawn.label !== '[ ]' ? drawn.label : undefined) ?? view?.labels[id] ?? (blank ? 'anonymous' : id),
    kind: drawn?.kindName ?? view?.kinds[id] ?? null,
    blank,
    external: !doc?.triples.length,
    deprecated: !!drawn?.deprecated,
    spans: blank ? blankSpan(model, id) : (doc?.spans ?? []),
    incoming: doc?.incoming ?? [],
  };
}

const contains = (span: LineSpan, line: number) => span.start <= line && line <= span.end;

/**
 * The node written at `line`: an IRI whose statement block starts there, else the smallest anonymous node around
 * it, else an IRI whose block holds it.
 */
export function nodeAtLine(model: OntologyModel, line: number): string | null {
  const nodes = Object.entries(model.document.nodes).filter(([, n]) => n.triples.length);
  const named = nodes.filter(([id]) => !isBlankId(id));
  const starting = named.find(([, n]) => n.spans.some((s) => s.start === line));
  if (starting) return starting[0];
  let best: { id: string; size: number } | null = null;
  for (const [id] of nodes.filter(([id]) => isBlankId(id))) {
    const span = blankSpan(model, id)[0];
    if (span && contains(span, line) && (!best || span.end - span.start < best.size)) best = { id, size: span.end - span.start };
  }
  return best?.id ?? named.find(([, n]) => n.spans.some((s) => contains(s, line)))?.[0] ?? null;
}

