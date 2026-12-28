import { Parser, type Quad } from 'n3';
import type { ObjectTerm, Subject, Triple } from '../types';

/**
 * The adaptor: an RDF file (any supported syntax) → triples. Everything after it (presets, profile, graph) sees
 * only triples, so a new syntax is one more entry here. Turtle is parsed by N3.js; JSON-LD by Oxigraph, in the
 * SPARQL worker (no WebAssembly on the main thread). Remote JSON-LD contexts are refused (no network).
 */
export type RdfFormat = 'turtle' | 'jsonld';

/** Media types, as Oxigraph names them. */
export const MEDIA_TYPE: Record<RdfFormat, string> = { turtle: 'text/turtle', jsonld: 'application/ld+json' };

/** The syntax of a file, from its name (null = not an RDF file the app reads). */
export function formatOf(path: string): RdfFormat | null {
  if (/\.ttl$/i.test(path)) return 'turtle';
  if (/\.jsonld$/i.test(path)) return 'jsonld';
  return null;
}

/** Parses one syntax into triples (the browser: Oxigraph in the SPARQL worker; tests: Oxigraph for node). */
export type RdfEngine = (text: string, mediaType: string, baseIRI: string) => Promise<Triple[]>;

/** Plain triples from RDF/JS terms (N3.js and Oxigraph both use them). */
export function toTriples(quads: Iterable<{ subject: RdfJsTerm; predicate: RdfJsTerm; object: RdfJsTerm }>): Triple[] {
  const term = (t: RdfJsTerm): ObjectTerm =>
    t.termType === 'Literal'
      ? { termType: 'Literal', value: t.value, ...(t.language ? { language: t.language } : {}), ...(t.datatype ? { datatype: t.datatype.value } : {}) }
      : { termType: t.termType === 'BlankNode' ? 'BlankNode' : 'NamedNode', value: t.value };
  return [...quads].map((q) => ({ subject: term(q.subject) as Subject, predicate: { termType: 'NamedNode', value: q.predicate.value }, object: term(q.object) }));
}

interface RdfJsTerm {
  termType: string;
  value: string;
  language?: string;
  datatype?: { value: string };
}

/** The triples of an RDF text. Throws (rejects) on a syntax error. */
export async function parseRdf(text: string, format: RdfFormat, baseIRI: string, engine?: RdfEngine): Promise<Triple[]> {
  if (format === 'turtle') return toTriples(new Parser({ baseIRI }).parse(text) as Quad[]);
  if (!engine) throw new Error(`No parser for ${MEDIA_TYPE[format]}.`);
  return engine(text, MEDIA_TYPE[format], baseIRI);
}
