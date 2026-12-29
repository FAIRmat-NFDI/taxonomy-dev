import { DataFactory, Lexer, Writer, type Quad_Object } from 'n3';
import type { LineSpan, OntologyModel } from '../types';
import { blankSpan, isBlankId, type DocumentTriple } from './document';
import { RDF } from './vocab';

const { blankNode, literal, namedNode, quad } = DataFactory;

/**
 * Turtle for display: a pretty-printer for one node of the file, the file blocks a node
 * comes from, and a tokenizer for syntax highlighting. Read-only; nothing is written back.
 */

// ── Pretty-printing (N3's Turtle writer) ───────────────────────────────────
type Term = Pick<DocumentTriple, 'object' | 'literal' | 'language' | 'datatype'>;

/** An RDF list's items (its rdf:first triples), or null when the node is not a well-formed list. */
function listItems(model: OntologyModel, id: string): Term[] | null {
  const items: Term[] = [];
  const seen = new Set<string>();
  for (let n: string | undefined = id; n !== RDF.nil; ) {
    const triples: DocumentTriple[] | undefined = n ? model.document.nodes[n]?.triples : undefined;
    const first = triples?.find((t) => t.predicate === RDF.first);
    if (!n || !first || seen.has(n)) return null;
    seen.add(n);
    items.push(first);
    n = triples!.find((t) => t.predicate === RDF.rest)?.object;
  }
  return items;
}

const typeFirst = (triples: DocumentTriple[]) => [...triples].sort((a, b) => Number(b.predicate === RDF.type) - Number(a.predicate === RDF.type));

/** Triples of one subject as Turtle: anonymous nodes and lists inline, only the prefixes it uses. */
function writeTurtle(model: OntologyModel, subject: string | null, triples: DocumentTriple[]): string {
  const doc = model.document.nodes;
  // The writer turns a nested blank into text when it is made: its prefixes have to be known first.
  const iris = new Set<string>(subject ? [subject] : []);
  const seen = new Set<string>();
  const walk = (t: Term): void => {
    if (t.literal) return void (t.datatype && !t.language && iris.add(t.datatype));
    if (!isBlankId(t.object)) return void iris.add(t.object);
    if (seen.has(t.object)) return;
    seen.add(t.object);
    const items = listItems(model, t.object);
    if (items) items.forEach(walk);
    else walkAll(doc[t.object]?.triples ?? []);
  };
  const walkAll = (list: DocumentTriple[]) => list.forEach((t) => (t.predicate !== RDF.type && iris.add(t.predicate), walk(t)));
  walkAll(triples);
  // Each IRI's longest matching namespace (rep: rather than tax: for …/vocab/representation#…).
  const best = (x: string) => Object.entries(model.prefixes).filter(([, ns]) => ns && x.startsWith(ns)).sort(([, a], [, b]) => b.length - a.length)[0];
  const prefixes = Object.fromEntries([...iris].map(best).filter((e): e is [string, string] => !!e));
  const writer = new Writer({ prefixes });
  const visiting = new Set<string>();
  const term = (t: Term): Quad_Object => {
    if (t.literal) return literal(t.object, t.language ?? (t.datatype ? namedNode(t.datatype) : undefined));
    if (!isBlankId(t.object)) return namedNode(t.object);
    if (visiting.has(t.object)) return writer.blank([]) as unknown as Quad_Object;
    visiting.add(t.object);
    const items = listItems(model, t.object);
    const out = items ? writer.list(items.map(term)) : writer.blank(typeFirst(doc[t.object]?.triples ?? []).map((s) => ({ predicate: namedNode(s.predicate), object: term(s) })));
    visiting.delete(t.object);
    return out as unknown as Quad_Object;
  };
  writer.addQuads(typeFirst(triples).map((t) => quad(subject ? namedNode(subject) : blankNode('x'), namedNode(t.predicate), term(t))));
  let out = '';
  writer.end((_, result: string) => (out = result));
  return subject ? out.trim() : out.trim().replace(/_:x\b/g, '[]');
}

/** Whether a triple's object is `id` or an anonymous node (or list) that holds it. */
function mentions(model: OntologyModel, t: DocumentTriple, id: string, seen = new Set<string>()): boolean {
  if (t.literal) return false;
  if (t.object === id) return true;
  if (!isBlankId(t.object) || seen.has(t.object)) return false;
  seen.add(t.object);
  return (model.document.nodes[t.object]?.triples ?? []).some((s) => mentions(model, s, id, seen));
}

/** The outermost node an anonymous node is written in: an IRI, or an anonymous node nothing points at. */
function ownerOf(model: OntologyModel, id: string): string {
  const seen = new Set<string>();
  let n = id;
  while (isBlankId(n) && !seen.has(n)) {
    seen.add(n);
    const up = model.document.nodes[n]?.incoming[0];
    if (!up) break;
    n = up;
  }
  return n;
}

/**
 * Pretty Turtle for one node (with the prefixes it uses):
 *  an IRI             → all its triples, anonymous nodes inline
 *  an anonymous node  → the triples of the IRI it is written in that hold it, so it is shown in context;
 *                       one nothing points at (an axiom) → `[] a owl:AllDisjointClasses ; …`
 */
export function formatNodeTurtle(model: OntologyModel, id: string): string | null {
  const own = model.document.nodes[id]?.triples ?? [];
  if (!isBlankId(id)) return own.length ? writeTurtle(model, id, own) : null;
  const owner = ownerOf(model, id);
  const triples = model.document.nodes[owner]?.triples ?? [];
  if (!triples.length) return null;
  if (isBlankId(owner)) return writeTurtle(model, null, triples);
  return writeTurtle(model, owner, triples.filter((t) => mentions(model, t, id)));
}

/** File blocks a node is written in, and (for an anonymous node) the exact lines inside them. */
export function sourceSpans(model: OntologyModel, id: string): { blocks: LineSpan[]; focus?: LineSpan } {
  const spans = model.document.nodes[id]?.spans ?? [];
  if (!isBlankId(id)) return { blocks: spans };
  const span = blankSpan(model, id)[0];
  const block = spans[0];
  if (!span) return { blocks: block ? [block] : [] };
  return { blocks: [block ?? span], focus: block && (block.start !== span.start || block.end !== span.end) ? span : undefined };
}


// ── Syntax highlighting ─────────────────────────────────────────────────────
export type TurtleTokenClass = 'iri' | 'keyword' | 'literal' | 'annotation' | 'comment' | 'punctuation' | 'plain';
export interface TurtleSegment {
  text: string;
  type: TurtleTokenClass;
}

const CLASS_OF: Record<string, TurtleTokenClass> = {
  IRI: 'iri',
  prefixed: 'iri',
  blank: 'iri',
  prefix: 'iri',
  abbreviation: 'keyword',
  '@prefix': 'keyword',
  '@base': 'keyword',
  PREFIX: 'keyword',
  BASE: 'keyword',
  literal: 'literal',
  langcode: 'annotation',
  type: 'annotation',
  typeIRI: 'annotation',
  comment: 'comment',
};

/** Splits Turtle text into highlighted segments, one array per line. Falls back to plain text if it does not lex. */
export function highlightTurtle(text: string): TurtleSegment[][] {
  const lines = text.split('\n');
  const out: TurtleSegment[][] = lines.map(() => []);
  const cursor = lines.map(() => 0);
  const push = (line: number, end: number, type: TurtleTokenClass) => {
    const source = lines[line] ?? '';
    const start = cursor[line]!;
    if (end > start) out[line]!.push({ text: source.slice(start, end), type });
    cursor[line] = Math.max(start, end);
  };
  try {
    for (const token of new Lexer({ comments: true }).tokenize(text) as Array<{ type: string; line: number; start: number; end: number; endLine?: number }>) {
      if (token.type === 'eof') break;
      const type = CLASS_OF[token.type] ?? 'punctuation';
      const first = token.line - 1;
      const last = (token.endLine ?? token.line) - 1;
      push(first, token.start, 'plain'); // whitespace / "^^" before the token
      for (let l = first; l <= last; l++) push(l, l === last ? token.end : (lines[l] ?? '').length, type);
    }
  } catch {
    return lines.map((line) => [{ text: line, type: 'plain' }]);
  }
  lines.forEach((line, i) => push(i, line.length, 'plain'));
  return out;
}
