import type { LocatedTriple } from '../types';

/** The RDF/JS term factory of an Oxigraph build ('oxigraph' in node, 'oxigraph/web.js' in the worker). */
export interface TermFactory<Q> {
  namedNode(iri: string): unknown;
  blankNode(id: string): unknown;
  literal(value: string, languageOrDatatype?: unknown): unknown;
  quad(subject: unknown, predicate: unknown, object: unknown): Q;
}

/**
 * The app's own parse as store quads. Blank nodes keep the parser's ids (b0, b1, …), so a query returns the
 * same ids as the ontology model's expressions — and blank nodes stay blank nodes (isBlank / isIRI unchanged).
 */
export function storeQuads<Q>(triples: LocatedTriple[], f: TermFactory<Q>): Q[] {
  const term = (t: LocatedTriple['object']) =>
    t.termType === 'NamedNode'
      ? f.namedNode(t.value)
      : t.termType === 'BlankNode'
        ? f.blankNode(t.value)
        : f.literal(t.value, t.language ?? (t.datatype ? f.namedNode(t.datatype) : undefined));
  return triples.map((t) => f.quad(term(t.subject), f.namedNode(t.predicate.value), term(t.object)));
}
