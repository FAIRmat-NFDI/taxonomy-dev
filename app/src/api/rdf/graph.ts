import type { OntologyModel } from '../types';
import { compactIri } from './materialize';
import type { GraphTriple } from './sparqlResult';
import { BUILTIN_NAMESPACES, RDF, RDFS } from './vocab';

/**
 * A graph as plain data (for any graph library): what a view's CONSTRUCT output describes (see graphFromTriples).
 * Kinds are CURIEs from the output (a node's rdf:type, a link's predicate); the view files name and style them.
 */
/** A node kind: the CURIE of its rdf:type in the view's output (e.g. "owl:Class"), or "resource" (untyped). */
export type NodeKind = string;
/** A link kind: the CURIE of its predicate (e.g. "rdfs:subClassOf"). */
export type LinkKind = string;

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Legend name and order of its kind (views/*.json names). */
  kindName?: string;
  kindOrder?: number;
  /** Referenced, but not defined in this file (no triples about it). */
  external: boolean;
  /** One of the view's deprecated things (its "deprecated" query). */
  deprecated?: true;
  /** Its rdf:type IRIs outside the OWL / RDF vocabularies, space-separated (for style sheets: node[types *= '…']). */
  types: string;
  /** An anonymous (blank) node (for style sheets: node[?blank]). */
  blank?: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  relation: LinkKind;
  /** Legend name and order of its kind (views/*.json names). */
  relationName?: string;
  relationOrder?: number;
  /** Points up a hierarchy (views/*.json "hierarchy"): the layout stacks along it. */
  up?: boolean;
  /** The IRI that names the link: its predicate. */
  predicate: string;
  line: number;
}

export interface OntologyGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

const MAX_LABEL = 40;

const isVocabulary = (iri: string) => BUILTIN_NAMESPACES.some((ns) => iri.startsWith(ns));

/** How a view's output becomes a graph (views/*.json): kind names in legend order, and the links that point up. */
export interface GraphLook {
  /** Legend names by CURIE or IRI; their order is the legend order, and for a thing with several types the first named one is its kind. */
  names?: Record<string, string>;
  /** Link kinds (CURIEs) that point up a hierarchy (the layout stacks along them). */
  hierarchy?: string[];
}

/**
 * The graph a view's CONSTRUCT output describes (h r t), read from the output alone, with no vocabulary of its own:
 *
 * - a triple is a link from h to t; its kind is the predicate's CURIE (e.g. rdfs:subClassOf), its label the
 *   predicate's name;
 * - a labelled link is an rdf:Statement (rdf:subject, rdf:predicate, rdf:object, optional rdfs:label);
 * - a node's kind is the CURIE of its rdf:type in the output (the first one named in `look.names`, else the
 *   first); without a type it is an "Other resource" (`resource`);
 * - names are the output's rdfs:label literals (see owl/labels.rq), else the end of the IRI;
 * - "x rdf:type T" draws x; T and the "type" link only when T is a node of the view anyway (typed or linked);
 * - vocabulary IRIs (rdf:, rdfs:, owl:, xsd:) and literals are not nodes.
 *
 * `model` is the file's OWL 2 reading, used only for an anonymous expression's text and whether an IRI is
 * defined in this file.
 */
export function graphFromTriples(model: OntologyModel, triples: GraphTriple[], look: GraphLook = {}, deprecated: ReadonlySet<string> = new Set()): OntologyGraph {
  const names = look.names ?? {};
  const hierarchy = new Set(look.hierarchy ?? []);
  const types = new Map<string, string[]>();
  const labels = new Map<string, string>();
  const reifiers = new Set<string>();
  for (const t of triples) {
    if (t.predicate === RDF.type && !t.literal) {
      if (t.object === RDF.Statement) reifiers.add(t.subject);
      const list = types.get(t.subject) ?? types.set(t.subject, []).get(t.subject)!;
      if (!list.includes(t.object)) list.push(t.object);
    } else if (t.predicate === RDFS.label && t.literal && !labels.has(t.subject)) labels.set(t.subject, t.object);
  }
  const compact = (iri: string) => compactIri(iri, model.prefixes);
  const labelOf = (iri: string) => labels.get(iri) ?? (compact(iri) !== iri ? compact(iri).replace(/^[^:]*:/, '') : iri);
  // Legend order: the named kinds in their order, then the others as they come.
  const named = Object.keys(names).map((k) => (k.includes('://') ? compact(k) : k));
  const others: string[] = [];
  const orderOf = (curie: string) => {
    const i = named.indexOf(curie);
    if (i >= 0) return i;
    if (!others.includes(curie)) others.push(curie);
    return named.length + others.indexOf(curie);
  };
  const kindOf = (iri: string) => {
    const curie = compact(iri);
    return { curie, name: names[curie] ?? names[iri] ?? labelOf(iri), order: orderOf(curie) };
  };

  const nodes = new Map<string, GraphNode>();
  const nodeOf = (id: string): GraphNode | null => {
    const known = nodes.get(id);
    if (known) return known;
    const blank = !id.includes(':');
    if (!blank && isVocabulary(id)) return null;
    const own = types.get(id) ?? [];
    const rank = (t: string) => (named.includes(compact(t)) ? named.indexOf(compact(t)) : named.length + (isVocabulary(t) ? 1 : 0));
    const type = [...own].sort((a, b) => rank(a) - rank(b))[0];
    const label = blank ? (labels.get(id) ?? '[ ]') : labelOf(id);
    const base = {
      id,
      label: label.length > MAX_LABEL && blank ? `${label.slice(0, MAX_LABEL - 1)}…` : label,
      external: !blank && !model.document.nodes[id]?.triples.length,
      types: own.filter((t) => !isVocabulary(t)).join(' '),
      ...(blank ? { blank: true } : {}),
      ...(deprecated.has(id) ? { deprecated: true as const } : {}),
    };
    if (!type) return { ...base, kind: 'resource' };
    const kind = kindOf(type);
    return { ...base, kind: kind.curie, kindName: kind.name, kindOrder: kind.order };
  };
  const linkOf = (p: string): Pick<GraphEdge, 'relation' | 'relationName' | 'relationOrder' | 'up'> => {
    const kind = kindOf(p);
    return { relation: kind.curie, relationName: kind.name, relationOrder: kind.order, ...(hierarchy.has(kind.curie) ? { up: true } : {}) };
  };
  const predicateName = (p: string) => (p === RDF.type ? 'type' : labelOf(p));

  const parts = new Map<string, Partial<Record<'s' | 'p' | 'o' | 'label', string>>>();
  const links: Array<{ s: string; p: string; o: string; label?: string }> = [];
  for (const t of triples) {
    if (!reifiers.has(t.subject)) {
      if (!t.literal) links.push({ s: t.subject, p: t.predicate, o: t.object });
      continue;
    }
    const part = parts.get(t.subject) ?? {};
    if (t.predicate === RDF.subject) part.s = t.object;
    else if (t.predicate === RDF.predicate) part.p = t.object;
    else if (t.predicate === RDF.object) part.o = t.object;
    else if (t.predicate === RDFS.label && t.literal) part.label = t.object;
    parts.set(t.subject, part);
  }
  for (const { s, p, o, label } of parts.values()) if (s && p && o) links.push({ s, p, o, label });

  // A type is drawn (with "type" links to it) only when it is a node of the view anyway: typed, or linked.
  const linked = new Set(links.flatMap((l) => (l.p === RDF.type ? [] : [l.s, l.o])));
  const edges = new Map<string, GraphEdge>();
  for (const { s, p, o, label = predicateName(p) } of links) {
    const source = nodeOf(s);
    // "x a T" draws x even when T is not drawn (e.g. owl:Class, skos:Concept)
    if (source && p === RDF.type) nodes.set(s, source);
    const target = p === RDF.type && !types.has(o) && !linked.has(o) ? null : nodeOf(o);
    if (!source || !target || s === o) continue;
    nodes.set(s, source);
    nodes.set(o, target);
    const id = `${s}|${label}|${o}`;
    if (!edges.has(id)) edges.set(id, { id, source: s, target: o, label, ...linkOf(p), predicate: p, line: 0 });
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
  const isBlank = (n: string) => !n.includes(':');
  const seen = new Set([id]);
  for (let level = [id]; level.length; ) {
    const hit = level.find((n) => drawn.has(n));
    if (hit) return hit;
    level = level.filter(isBlank).flatMap((n) => model.document.nodes[n]?.incoming ?? []).filter((n) => !seen.has(n) && !!seen.add(n));
  }
  return null;
}
