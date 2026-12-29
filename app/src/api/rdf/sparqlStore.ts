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

/** The parts of an Oxigraph store a rule chain needs (web and node builds both fit). */
export interface ChainStore<Q> {
  query(query: string, options?: { default_graph?: unknown; named_graphs?: unknown }): unknown;
  add(quad: Q): void;
  match(subject: null, predicate: null, object: null, graph: unknown): Q[];
  delete(quad: Q): void;
}

/** Graph that holds what earlier rules of one chain produced. */
export const chainGraph = (chain: string) => `urn:fairtaxonomy:chain:${encodeURIComponent(chain)}`;

/**
 * One query of a chain (a view's queries run in order and each one's triples are added to the data the next
 * one sees). The query runs over the file plus the chain's graph; a CONSTRUCT result is added to that graph.
 * The chain's graph alone is also the one named graph (`GRAPH ?out { … }`): what the view made, apart from the file.
 */
export function queryInChain<Q extends { subject: unknown; predicate: unknown; object: unknown }>(
  store: ChainStore<Q>,
  query: string,
  chain: string,
  f: Pick<TermFactory<Q>, 'namedNode'> & { defaultGraph(): unknown; quad(s: unknown, p: unknown, o: unknown, g: unknown): Q },
): unknown {
  const graph = f.namedNode(chainGraph(chain));
  const result = store.query(query, { default_graph: [f.defaultGraph(), graph], named_graphs: [graph] });
  if (Array.isArray(result) && (result.length === 0 || (typeof result[0] === 'object' && 'subject' in result[0]))) {
    for (const q of result as Q[]) store.add(f.quad(q.subject, q.predicate, q.object, graph));
  }
  return result;
}

/** Removes what a chain added (after its last rule, or when it fails). */
export function endChain<Q>(store: ChainStore<Q>, chain: string, f: Pick<TermFactory<Q>, 'namedNode'>) {
  for (const q of store.match(null, null, null, f.namedNode(chainGraph(chain)))) store.delete(q);
}

/** Handles messages one after another: each one starts when the one before it (and its async work) is done. */
export function serially<T>(handle: (message: T) => Promise<void>): (message: T) => void {
  let last: Promise<void> = Promise.resolve();
  return (message) => {
    last = last.then(() => handle(message)).catch(() => undefined);
  };
}
