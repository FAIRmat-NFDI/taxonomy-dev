import type { LineSpan, OntologyModel } from '../types';
import type { OntologyGraph } from './graph';
import type { SelectRow } from './sparqlResult';

/**
 * The reverse lookup: from an h r t back to where the file writes it. The RDF adaptor puts every triple also in the
 * named graph of its place (`urn:line:<line>#<block start>-<block end>`, see sparqlStore.ts); this query reads those
 * graphs back, by exact term (IRIs and blank-node ids as in every other result), so a line is never guessed.
 */
export const LINE_QUERY = `SELECT ?g ?h ?r ?t WHERE {
  GRAPH ?g { ?h ?r ?o }
  FILTER(STRSTARTS(STR(?g), "urn:line:"))
  BIND(IF(isLiteral(?o), ?none, ?o) AS ?t)
}`;

/** One written triple: h r t (t unset for a literal), the line that completed it and its statement block. */
export interface FileTriple {
  h: string;
  r: string;
  t?: string;
  line: number;
  block: LineSpan;
}

const PLACE = /^urn:line:(\d+)#(\d+)-(\d+)$/;

/** The model from the line query's rows (in file order), and the file's line count. */
export function modelFromRows(rows: SelectRow[], lineCount: number): OntologyModel {
  const triples: FileTriple[] = [];
  for (const row of rows) {
    const place = PLACE.exec(row.g ?? '');
    if (!place || !row.h || !row.r) continue;
    triples.push({ h: row.h, r: row.r, ...(row.t ? { t: row.t } : {}), line: Number(place[1]), block: { start: Number(place[2]), end: Number(place[3]) } });
  }
  triples.sort((a, b) => a.line - b.line || a.block.start - b.block.start || cmp(a.h, b.h) || cmp(a.r, b.r) || cmp(a.t ?? '', b.t ?? ''));
  return { triples, lineCount };
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const isBlankId = (id: string) => !id.includes(':');

interface Index {
  about: Map<string, FileTriple[]>;
  incoming: Map<string, string[]>;
}
const indexes = new WeakMap<OntologyModel, Index>();
function indexOf(model: OntologyModel): Index {
  let index = indexes.get(model);
  if (index) return index;
  index = { about: new Map(), incoming: new Map() };
  for (const t of model.triples) {
    (index.about.get(t.h) ?? index.about.set(t.h, []).get(t.h)!).push(t);
    if (t.t === undefined) continue;
    const from = index.incoming.get(t.t) ?? index.incoming.set(t.t, []).get(t.t)!;
    if (!from.includes(t.h)) from.push(t.h);
  }
  indexes.set(model, index);
  return index;
}

/** The file writes triples about it (else it is only pointed at: not defined in this file). */
export const isWritten = (model: OntologyModel, id: string) => indexOf(model).about.has(id);

/** The subjects of the triples that point at it, in file order. */
export const incomingOf = (model: OntologyModel, id: string) => indexOf(model).incoming.get(id) ?? [];

/** The lines that write exactly h r t (several if the file writes it twice); t unset = any literal. */
export const linesOf = (model: OntologyModel, h: string, r: string, t?: string) => (indexOf(model).about.get(h) ?? []).filter((x) => x.r === r && x.t === t).map((x) => x.line);

/** An IRI's statement blocks, in file order. */
function blocksOf(model: OntologyModel, id: string): LineSpan[] {
  const out: LineSpan[] = [];
  for (const t of indexOf(model).about.get(id) ?? []) if (!out.some((b) => b.start === t.block.start)) out.push(t.block);
  return out;
}

/** An anonymous node's lines: from its first to its last triple, the anonymous nodes inside it included. */
export function blankSpan(model: OntologyModel, id: string): LineSpan[] {
  const lines: number[] = [];
  const seen = new Set<string>();
  const walk = (n: string) => {
    if (seen.has(n)) return;
    seen.add(n);
    for (const t of indexOf(model).about.get(n) ?? []) {
      lines.push(t.line);
      if (t.t !== undefined && isBlankId(t.t)) walk(t.t);
    }
  };
  walk(id);
  return lines.length ? [{ start: Math.min(...lines), end: Math.max(...lines) }] : [];
}

/** Where a node is written: an IRI's statement blocks; an anonymous node's lines. */
export const spansOf = (model: OntologyModel, id: string): LineSpan[] => (isBlankId(id) ? blankSpan(model, id) : blocksOf(model, id));

/**
 * Where a drawn link is written: the file's own triple h r t, else (a link the view derived) the node it came from
 * (the draw query's ?from), else nowhere: never a guess.
 */
export function linkSpans(model: OntologyModel, link: { source: string; predicate: string; target: string; from?: string }): LineSpan[] {
  const lines = linesOf(model, link.source, link.predicate, link.target);
  if (lines.length) return lines.map((line) => ({ start: line, end: line }));
  return link.from ? spansOf(model, link.from) : [];
}

/** File blocks a node is written in, and (for an anonymous node) the exact lines inside them. */
export function sourceSpans(model: OntologyModel, id: string): { blocks: LineSpan[]; focus?: LineSpan } {
  if (!isBlankId(id)) return { blocks: blocksOf(model, id) };
  const span = blankSpan(model, id)[0];
  const block = blocksOf(model, id)[0];
  if (!span) return { blocks: block ? [block] : [] };
  return { blocks: [block ?? span], focus: block && (block.start !== span.start || block.end !== span.end) ? span : undefined };
}

const contains = (span: LineSpan, line: number) => span.start <= line && line <= span.end;

/**
 * The node written at `line`: an IRI whose statement block starts there, else the smallest anonymous node around
 * it, else an IRI whose block holds it.
 */
export function nodeAtLine(model: OntologyModel, line: number): string | null {
  const ids = [...indexOf(model).about.keys()];
  const named = ids.filter((id) => !isBlankId(id));
  const starting = named.find((id) => blocksOf(model, id).some((s) => s.start === line));
  if (starting) return starting;
  let best: { id: string; size: number } | null = null;
  for (const id of ids.filter(isBlankId)) {
    const span = blankSpan(model, id)[0];
    if (span && contains(span, line) && (!best || span.end - span.start < best.size)) best = { id, size: span.end - span.start };
  }
  return best?.id ?? named.find((id) => blocksOf(model, id).some((s) => contains(s, line))) ?? null;
}

/** What a view says about one node, and where the file writes it: for node pages, issues and /vocab. */
export interface NodeFacts {
  id: string;
  /** Its name in the view (its graph, else its listed names), else its id. */
  label: string;
  /** Its kind's legend name in the view's graph, else its listed kind name. */
  kind: string | null;
  blank: boolean;
  /** No triples about it in the file. */
  external: boolean;
  /** Its marks in the view (the hides filters' ?group ?label, e.g. Status: Deprecated). */
  marks: Array<{ group: string; label: string }>;
  /** Where it is written (spansOf). */
  spans: LineSpan[];
  /** The subjects of the triples that point at it. */
  incoming: string[];
}

/** The view's part: its graph, and the names and kinds of what its draw rows draw or list. */
export interface ViewFacts {
  graph: OntologyGraph | null;
  labels: Record<string, string>;
  kinds: Record<string, string>;
  /** Each thing's marks (the hides filters' queries). */
  marks?: ReadonlyMap<string, Array<{ group: string; label: string }>>;
}

/** The facts about one node, or null when neither the file nor the view has it. */
export function nodeFacts(model: OntologyModel, id: string, view: ViewFacts | null): NodeFacts | null {
  const written = isWritten(model, id);
  const drawn = view?.graph?.nodes.find((n) => n.id === id);
  if (!written && !drawn && !view?.labels[id] && !incomingOf(model, id).length) return null;
  const blank = isBlankId(id);
  return {
    id,
    label: (drawn && drawn.label !== '[ ]' ? drawn.label : undefined) ?? view?.labels[id] ?? (blank ? 'anonymous' : id),
    kind: drawn?.kindName ?? view?.kinds[id] ?? null,
    blank,
    external: !written,
    marks: view?.marks?.get(id) ?? [],
    spans: spansOf(model, id),
    incoming: incomingOf(model, id),
  };
}
