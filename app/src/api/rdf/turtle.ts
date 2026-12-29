import { DataFactory, Lexer, Writer, type Quad_Object } from 'n3';
import type { LineSpan, NodeStatement, NodeValue, OntologyModel } from '../types';
import { RDF } from './vocab';

const { blankNode, literal, namedNode, quad } = DataFactory;

/**
 * Turtle for display: a pretty-printer for one node of the model, the file blocks a node
 * comes from, and a tokenizer for syntax highlighting. Read-only; nothing is written back.
 */

// ── Pretty-printing (N3's Turtle writer) ───────────────────────────────────
/** One node's statements as Turtle: nested blank nodes and lists inline, only the prefixes it uses. */
function writeTurtle(model: OntologyModel, subject: string | null, statements: NodeStatement[]): string {
  // The writer turns a nested blank into text when it is made: its prefixes have to be known first.
  const iris = new Set<string>(subject ? [subject] : []);
  const seen = new Set<string>();
  const collect = (list: NodeStatement[]) =>
    list.forEach((st) => {
      if (st.predicate !== RDF.type) iris.add(st.predicate);
      walk(st.value);
    });
  const walk = (v: NodeValue): void => {
    if (v.type === 'iri') iris.add(v.iri);
    else if (v.type === 'literal' && v.datatype && !v.language) iris.add(v.datatype);
    else if (v.type === 'list') v.items.forEach(walk);
    else if (v.type === 'expression' && !seen.has(v.id)) {
      seen.add(v.id);
      collect(model.blankNodes[v.id] ?? []);
    }
  };
  collect(statements);
  // Each IRI's longest matching namespace (rep: rather than tax: for …/vocab/representation#…).
  const best = (x: string) => Object.entries(model.prefixes).filter(([, ns]) => ns && x.startsWith(ns)).sort(([, a], [, b]) => b.length - a.length)[0];
  const prefixes = Object.fromEntries([...iris].map(best).filter((e): e is [string, string] => !!e));
  const writer = new Writer({ prefixes });
  const visiting = new Set<string>();
  const term = (v: NodeValue): Quad_Object => {
    if (v.type === 'iri') return namedNode(v.iri);
    if (v.type === 'literal') return literal(v.value, v.language ?? (v.datatype ? namedNode(v.datatype) : undefined));
    if (v.type === 'list') return writer.list(v.items.map(term)) as unknown as Quad_Object;
    const inner = model.blankNodes[v.id];
    if (!inner || visiting.has(v.id)) return writer.blank([]) as unknown as Quad_Object;
    visiting.add(v.id);
    const blank = writer.blank(typeFirst(inner).map((st) => ({ predicate: namedNode(st.predicate), object: term(st.value) })));
    visiting.delete(v.id);
    return blank as unknown as Quad_Object;
  };
  writer.addQuads(typeFirst(statements).map((st) => quad(subject ? namedNode(subject) : blankNode('x'), namedNode(st.predicate), term(st.value))));
  let out = '';
  writer.end((_, result: string) => (out = result));
  return subject ? out.trim() : out.trim().replace(/_:x\b/g, '[]');
}

const typeFirst = (statements: NodeStatement[]) => [...statements].sort((a, b) => Number(b.predicate === RDF.type) - Number(a.predicate === RDF.type));

const mentions = (value: NodeValue, id: string, model: OntologyModel, seen = new Set<string>()): boolean => {
  if (value.type === 'list') return value.items.some((v) => mentions(v, id, model, seen));
  if (value.type !== 'expression') return false;
  if (value.id === id) return true;
  if (seen.has(value.id)) return false;
  seen.add(value.id);
  return (model.blankNodes[value.id] ?? []).some((s) => mentions(s.value, id, model, seen));
};

/**
 * Pretty Turtle for one node (with the prefixes it uses):
 *  entity / header → all its statements, nested expressions inline
 *  axiom           → `[] a owl:AllDisjointClasses ; …`
 *  expression      → the owning statement(s) it appears in, so it is shown in context
 */
export function formatNodeTurtle(model: OntologyModel, id: string): string | null {
  if (model.header?.iri === id) return writeTurtle(model, id, model.header.statements);
  if (model.entities[id]?.statements.length) return writeTurtle(model, id, model.entities[id]!.statements);
  if (model.axioms[id]) return writeTurtle(model, null, model.axioms[id]!.statements);
  if (!model.expressions[id]) return null;
  const owner = model.expressions[id]!.owners[0];
  if (owner && model.entities[owner]) return writeTurtle(model, owner, model.entities[owner]!.statements.filter((s) => mentions(s.value, id, model)));
  if (owner && model.axioms[owner]) return writeTurtle(model, null, model.axioms[owner]!.statements);
  return writeTurtle(model, null, model.blankNodes[id] ?? []);
}

/** File blocks a node is written in, and (for expressions / axioms) the exact lines inside them. */
export function sourceSpans(model: OntologyModel, id: string): { blocks: LineSpan[]; focus?: LineSpan } {
  const blockAt = (line: number) => model.blocks.find((b) => b.start <= line && line <= b.end);
  if (model.header?.iri === id) return { blocks: model.header.location ? [model.header.location] : [] };
  if (model.entities[id]) return { blocks: model.entities[id]!.locations };
  const span = model.axioms[id]?.location ?? model.expressions[id]?.location;
  if (!span) return { blocks: [] };
  const block = blockAt(span.start);
  return { blocks: block ? [block] : [span], focus: block && (block.start !== span.start || block.end !== span.end) ? span : undefined };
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
