import type { LineSpan, ParsedOntology } from '../types';
import type { GraphTriple } from './sparqlResult';

/** One node of the file (an IRI or a blank-node id, the SPARQL store's ids): plain RDF, no vocabulary. */
export interface RdfNode {
  /** The triples it is the subject of, in file order, with the line of each. */
  triples: Array<GraphTriple & { line: number }>;
  /** The statement blocks (`subject … .`) its triples are in, in file order. */
  spans: LineSpan[];
  /** The subjects of the triples that point at it, in file order. */
  incoming: string[];
}

/** The ontology file as RDF: every node by id. Built with the parse (in the worker); plain data. */
export interface RdfDocument {
  nodes: Record<string, RdfNode>;
}

/** Builds the document from the parser's located triples. */
export function rdfDocument(parsed: ParsedOntology): RdfDocument {
  const nodes: Record<string, RdfNode> = {};
  const node = (id: string) => (nodes[id] ??= { triples: [], spans: [], incoming: [] });
  for (const t of parsed.triples) {
    const s = node(t.subject.value);
    const literal = t.object.termType === 'Literal';
    const language = t.object.termType === 'Literal' ? t.object.language : undefined;
    s.triples.push({ subject: t.subject.value, predicate: t.predicate.value, object: t.object.value, ...(literal ? { literal: true as const } : {}), ...(language ? { language } : {}), line: t.line });
    const span = parsed.statements[t.statement];
    if (span && !s.spans.includes(span)) s.spans.push(span);
    if (!literal) {
      const target = node(t.object.value);
      if (!target.incoming.includes(t.subject.value)) target.incoming.push(t.subject.value);
    }
  }
  // A node only pointed at (no triples of its own) is not defined in this file.
  return { nodes };
}
