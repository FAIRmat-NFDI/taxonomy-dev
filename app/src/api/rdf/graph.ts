import type { OntologyModel } from '../types';
import type { SelectLiterals, SelectRow } from './sparqlResult';

/**
 * A graph as plain data (for any graph library): the rows of a view's draw query, h r t. The core knows no
 * vocabulary: kinds, names, legend order and which links point up all come from the query (see presets/README.md).
 */
/** A node kind as the query names it (?kind, e.g. "owl:Class"), or "resource" (none given). */
export type NodeKind = string;
/** A link kind as the query names it (?kind, else ?r). */
export type LinkKind = string;

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Legend name and order of its kind (?kindName, ?order). */
  kindName?: string;
  kindOrder?: number;
  /** Referenced, but not defined in this file (no triples about it). */
  external: boolean;
  /** One of the view's deprecated things (its "deprecated" query). */
  deprecated?: true;
  /** An anonymous (blank) node (for style sheets: node[?blank]). */
  blank?: boolean;
  /** The query's own ?flags, each a true value for style sheets (node[?flag]). */
  [flag: string]: unknown;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  relation: LinkKind;
  /** Legend name and order of its kind (?kindName, ?order). */
  relationName?: string;
  relationOrder?: number;
  /** Points up a hierarchy (?up): the layout stacks along it. */
  up?: boolean;
  /** ?r as the query gave it (e.g. a predicate IRI). */
  predicate: string;
}

export interface OntologyGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/**
 * One row of an h r t query: a node row (?h alone) or a link row (?h ?r ?t), with what the query says about it.
 * The draw query's rows are the graph; a details or relations query's rows are the selected thing's rows.
 */
export interface HrtRow {
  h: string;
  r?: string;
  t?: string;
  /** The node's or the link's name. */
  label?: string;
  kind?: string;
  kindName?: string;
  order?: number;
  up?: boolean;
  /** Space-separated words that style sheets can select on (node[?word]). */
  flags?: string;
  /** ?t is a literal (its language tag, if any). */
  literal?: true;
  language?: string;
}

/** SELECT rows as h r t rows (rows without ?h are skipped). */
export function hrtRows(table: SelectRow[], literals: SelectLiterals[] = []): HrtRow[] {
  const out: HrtRow[] = [];
  table.forEach((row, i) => {
    if (!row.h) return;
    const literal = literals[i]?.t;
    const order = row.order !== undefined && row.order !== '' ? Number(row.order) : NaN;
    out.push({
      h: row.h,
      ...(row.r ? { r: row.r } : {}),
      ...(row.t !== undefined ? { t: row.t } : {}),
      ...(row.label ? { label: row.label } : {}),
      ...(row.kind ? { kind: row.kind } : {}),
      ...(row.kindName ? { kindName: row.kindName } : {}),
      ...(Number.isFinite(order) ? { order } : {}),
      ...(row.up === 'true' || row.up === '1' ? { up: true } : {}),
      ...(row.flags ? { flags: row.flags } : {}),
      ...(literal !== undefined ? { literal: true as const, ...(literal ? { language: literal } : {}) } : {}),
    });
  });
  return out;
}

const MAX_LABEL = 40;
const isBlank = (id: string) => !id.includes(':');

/**
 * The graph of a view's draw rows: a node row names and styles a node, a link row draws a link from ?h to ?t
 * (literals are not nodes). What the file says only marks a node `external` (no triples about it) and `blank`.
 */
export function graphFromRows(model: OntologyModel, rows: HrtRow[], deprecated: ReadonlySet<string> = new Set()): OntologyGraph {
  const nodes = new Map<string, GraphNode>();
  // Legend order: the query's ?order, else first appearance after the ordered kinds.
  const appearance = new Map<string, number>();
  const orderOf = (kind: string, row: HrtRow) => row.order ?? appearance.get(kind) ?? appearance.set(kind, 1_000_000 + appearance.size).get(kind)!;
  const node = (id: string) => {
    let n = nodes.get(id);
    if (!n) {
      const blank = isBlank(id);
      n = { id, label: blank ? '[ ]' : id, kind: 'resource', external: !blank && !model.document.nodes[id]?.triples.length, ...(blank ? { blank: true } : {}), ...(deprecated.has(id) ? { deprecated: true as const } : {}) };
      nodes.set(id, n);
    }
    return n;
  };
  // A node with several node rows (e.g. several kinds) takes the one with the lowest ?order (rows without it last).
  const rank = new Map<string, number>();
  const edges = new Map<string, GraphEdge>();
  for (const row of rows) {
    if (row.r === undefined || row.t === undefined) {
      const n = node(row.h);
      const own = row.order ?? Infinity;
      if (rank.has(row.h) && rank.get(row.h)! <= own) continue;
      rank.set(row.h, own);
      if (row.label) n.label = n.blank && row.label.length > MAX_LABEL ? `${row.label.slice(0, MAX_LABEL - 1)}…` : row.label;
      if (row.kind) Object.assign(n, { kind: row.kind, kindName: row.kindName ?? row.kind, kindOrder: orderOf(row.kind, row) });
      for (const flag of row.flags?.split(/\s+/).filter(Boolean) ?? []) n[flag] = true;
      continue;
    }
    if (row.literal || row.h === row.t) continue;
    node(row.h);
    node(row.t);
    const label = row.label ?? row.r;
    const id = `${row.h}|${label}|${row.t}`;
    if (edges.has(id)) continue;
    const relation = row.kind ?? row.r;
    edges.set(id, { id, source: row.h, target: row.t, label, relation, relationName: row.kindName ?? label, relationOrder: orderOf(relation, row), predicate: row.r, ...(row.up ? { up: true } : {}) });
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/**
 * The graph without its deprecated nodes and their links (except `keep`, e.g. the node being viewed).
 * Anonymous nodes that only a hidden node pointed at go too.
 */
export function withoutDeprecated(graph: OntologyGraph, keep: string | null = null): OntologyGraph {
  const hidden = new Set(graph.nodes.filter((n) => n.id !== keep && n.deprecated).map((n) => n.id));
  if (!hidden.size) return graph;
  const visible = graph.edges.filter((e) => !hidden.has(e.source) && !hidden.has(e.target));
  const targets = new Set(visible.map((e) => e.target));
  for (const n of graph.nodes) if (n.blank && !targets.has(n.id)) hidden.add(n.id);
  return { nodes: graph.nodes.filter((n) => !hidden.has(n.id)), edges: visible.filter((e) => !hidden.has(e.source)) };
}

/**
 * Graph node to centre on for a selected node id: itself, else for an anonymous node the nearest drawn node that
 * points at it in the file, through anonymous nodes only (a flattened restriction centres on the thing it belongs to).
 */
export function graphRootFor(model: OntologyModel, graph: OntologyGraph, id: string): string | null {
  const drawn = new Set(graph.nodes.map((n) => n.id));
  const seen = new Set([id]);
  for (let level = [id]; level.length; ) {
    const hit = level.find((n) => drawn.has(n));
    if (hit) return hit;
    level = level.filter(isBlank).flatMap((n) => model.document.nodes[n]?.incoming ?? []).filter((n) => !seen.has(n) && !!seen.add(n));
  }
  return null;
}
