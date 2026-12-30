import type { OntologyModel } from '../types';
import { incomingOf, isBlankId, isWritten } from './lines';
import type { SelectRow } from './sparqlResult';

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
  /** An anonymous (blank) node (for style sheets: node[?blank]). */
  blank?: boolean;
  /** The query's own ?flags and its marks from the hides filters (e.g. "Deprecated"), each a true value for style sheets (node[?flag]). */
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
  /** A link the view derived: the file node it came from (the map's "from" column). */
  from?: string;
}

export interface OntologyGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/**
 * Which draw-query column gives which part of the picture (a view's "map" in views/*.json). The core reads ?h ?r ?t
 * itself; every other column is the view's to name.
 */
export interface ColumnMap {
  /** A node's or link's name. */
  label: string;
  /** Its kind, for the legend and style sheets (node[kind = …]). */
  kind: string;
  /** The kind's legend name. */
  legend: string;
  /** The kind's legend order (a number). */
  order: string;
  /** "true": the link points up a hierarchy; the layout stacks along it. */
  stack: string;
  /** Space-separated words, each a true value for style sheets (node[?word]). */
  flags: string;
  /** A derived link's source node in the file (where the reverse lookup finds it). */
  from: string;
  /** A node row's tree folder ("A/B": folder B in folder A; none = the top level), see derive.ts. */
  group: string;
  /** "false": the node row only lists the thing (tree, names), it draws nothing. */
  drawn: string;
}
export const DEFAULT_MAP: ColumnMap = { label: 'label', kind: 'kind', legend: 'kindName', order: 'order', stack: 'up', flags: 'flags', from: 'from', group: 'group', drawn: 'drawn' };

const MAX_LABEL = 40;
const number = (value: string | undefined) => (value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : undefined);

/**
 * The graph of a view's draw rows, raw: a row with ?h alone names and styles a node, a row with ?h ?r ?t draws a link
 * (?t is a node: the query leaves literals out). The file only marks a node `external` (no triples about it).
 */
export function graphFromRows(model: OntologyModel, rows: SelectRow[], map: ColumnMap = DEFAULT_MAP, marks: ReadonlyMap<string, ReadonlyArray<{ label: string }>> = new Map()): OntologyGraph {
  const nodes = new Map<string, GraphNode>();
  // Legend order: the query's order column, else first appearance after the ordered kinds.
  const appearance = new Map<string, number>();
  const orderOf = (kind: string, order: number | undefined) => order ?? appearance.get(kind) ?? appearance.set(kind, 1_000_000 + appearance.size).get(kind)!;
  const node = (id: string) => {
    let n = nodes.get(id);
    if (!n) {
      const blank = isBlankId(id);
      n = { id, label: blank ? '[ ]' : id, kind: 'resource', external: !blank && !isWritten(model, id), ...(blank ? { blank: true } : {}) };
      for (const { label } of marks.get(id) ?? []) if (!Object.hasOwn(n, label)) n[label] = true;
      nodes.set(id, n);
    }
    return n;
  };
  // A node with several node rows (e.g. several kinds) takes the one with the lowest order (rows without it last).
  const rank = new Map<string, number>();
  const edges = new Map<string, GraphEdge>();
  for (const row of rows) {
    const { h, r, t } = row;
    if (!h) continue;
    const label = row[map.label] || undefined;
    const kind = row[map.kind] || undefined;
    const order = number(row[map.order]);
    if (!r || !t) {
      const n = node(h);
      const own = order ?? Infinity;
      if (rank.has(h) && rank.get(h)! <= own) continue;
      rank.set(h, own);
      if (label) n.label = n.blank && label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL - 1)}…` : label;
      if (kind) Object.assign(n, { kind, kindName: row[map.legend] || kind, kindOrder: orderOf(kind, order) });
      for (const flag of row[map.flags]?.split(/\s+/).filter(Boolean) ?? []) n[flag] = true;
      continue;
    }
    if (h === t) continue;
    // The triple itself, and its name: two links of one triple stay two (e.g. "exactly 1" and "exactly 2").
    const id = `${h}|${r}|${t}|${label ?? ''}`;
    if (edges.has(id)) continue;
    node(h);
    node(t);
    const relation = kind ?? r;
    const from = row[map.from];
    edges.set(id, {
      id,
      source: h,
      target: t,
      label: label ?? r,
      relation,
      relationName: row[map.legend] || label || r,
      relationOrder: orderOf(relation, order),
      predicate: r,
      ...(row[map.stack] === 'true' || row[map.stack] === '1' ? { up: true } : {}),
      ...(from ? { from } : {}),
    });
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/**
 * The drawn nodes some triples make: both ends of a triple drawn as a link, and the subject of a triple whose object
 * is not drawn (e.g. a type). Triples about things the graph does not draw (statements, provenance) make none.
 */
export function drawnBy(graph: OntologyGraph, triples: Array<{ subject: string; object: string }>): Set<string> {
  const drawn = new Set(graph.nodes.map((n) => n.id));
  const linked = new Set(graph.edges.map((e) => `${e.source}|${e.target}`));
  const out = new Set<string>();
  for (const { subject, object } of triples) {
    if (!drawn.has(subject)) continue;
    if (linked.has(`${subject}|${object}`)) out.add(subject).add(object);
    else if (!drawn.has(object)) out.add(subject);
  }
  return out;
}

/**
 * The graph without some nodes (the items hidden by filters) and their links. Anonymous nodes that only a hidden node
 * pointed at go too.
 */
export function withoutItems(graph: OntologyGraph, items: ReadonlySet<string>): OntologyGraph {
  if (!graph.nodes.some((n) => items.has(n.id))) return graph;
  const hidden = new Set(items);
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
    level = level.filter(isBlankId).flatMap((n) => incomingOf(model, n)).filter((n) => !seen.has(n) && !!seen.add(n));
  }
  return null;
}
