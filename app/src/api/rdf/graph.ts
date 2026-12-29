import type { ExpressionKind, NodeStatement, NodeValue, OntologyModel } from '../types';
import { compactIri } from './materialize';
import type { GraphTriple } from './sparqlResult';
import { BUILTIN_NAMESPACES, OWL, RDF, RDFS } from './vocab';

/**
 * The model as a directed graph (plain data, for any graph library), typed by OWL 2 construct:
 *
 *  entity ──relation──▶ entity             subClassOf, type, domain, range, inverse, assertions, …
 *  class ──"p some"───▶ filler             simple restrictions become one labelled link
 *  entity ──relation──▶ (expression) ──▶   other anonymous expressions are nodes of their own
 *
 * Every node and link carries its OWL 2 kind; the view gives each kind its own colour / shape.
 * Literals and vocabulary IRIs (owl:, rdfs:, xsd:) are not nodes.
 */
export type GraphNodeKind =
  | 'class'
  | 'objectProperty'
  | 'datatypeProperty'
  | 'annotationProperty'
  | 'individual'
  | 'datatype'
  | 'restriction'
  | 'booleanExpression'
  | 'enumeration'
  | 'dataRange'
  | 'inverseProperty'
  | 'anonymousIndividual'
  | 'expression'
  /** An IRI a graph preset draws that the ontology model does not classify (e.g. only referenced). */
  | 'resource';

/** A node kind: an OWL 2 one, or a view's own (the CURIE of its rdf:type, e.g. "skos:Concept"). */
export type NodeKind = GraphNodeKind | (string & {});

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Legend name and order of a view's own kind (the OWL 2 kinds have their own). */
  kindName?: string;
  kindOrder?: number;
  /** Referenced, but not declared in this file. */
  external: boolean;
  /** Its rdf:type IRIs outside the OWL / RDF vocabularies, space-separated (for style sheets: node[types *= '…']). */
  types: string;
  /** An anonymous (blank) node (for style sheets: node[?blank]). */
  blank?: boolean;
}

/** OWL 2 kind of a link; its label (the exact predicate / restriction) shows on demand. */
export type EdgeRelation =
  | 'subClassOf'
  | 'subPropertyOf'
  | 'type'
  | 'equivalent'
  | 'disjoint'
  | 'inverse'
  | 'sameAs'
  | 'differentFrom'
  | 'domain'
  | 'range'
  | 'some'
  | 'only'
  | 'value'
  | 'cardinality'
  | 'assertion'
  | 'annotation'
  | 'operand'
  | 'other';

/** A link kind: an OWL 2 one, or a view's own (the CURIE of its predicate). */
export type LinkKind = EdgeRelation | (string & {});

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  relation: LinkKind;
  /** Legend name and order of a view's own link kind. */
  relationName?: string;
  relationOrder?: number;
  /** Points up a hierarchy (views.json "hierarchy"): the layout stacks along it. */
  up?: boolean;
  /** The IRI that names the link: its predicate, or the quantifier of a flattened restriction (owl:someValuesFrom, …). */
  predicate: string;
  line: number;
}

export interface OntologyGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

const QUANTIFIERS: Array<[string, string, EdgeRelation]> = [
  [OWL.someValuesFrom, 'some', 'some'],
  [OWL.allValuesFrom, 'only', 'only'],
  [OWL.hasValue, 'value', 'value'],
  [OWL.qualifiedCardinality, 'exactly', 'cardinality'],
  [OWL.minQualifiedCardinality, 'min', 'cardinality'],
  [OWL.maxQualifiedCardinality, 'max', 'cardinality'],
];

const RELATION: Record<string, EdgeRelation> = {
  [RDFS.subClassOf]: 'subClassOf',
  [RDFS.subPropertyOf]: 'subPropertyOf',
  [RDF.type]: 'type',
  [OWL.equivalentClass]: 'equivalent',
  [OWL.equivalentProperty]: 'equivalent',
  [OWL.disjointWith]: 'disjoint',
  [OWL.propertyDisjointWith]: 'disjoint',
  [OWL.disjointUnionOf]: 'disjoint',
  [OWL.inverseOf]: 'inverse',
  [OWL.sameAs]: 'sameAs',
  [OWL.differentFrom]: 'differentFrom',
  [RDFS.domain]: 'domain',
  [RDFS.range]: 'range',
  // Inside anonymous expressions
  [OWL.someValuesFrom]: 'some',
  [OWL.allValuesFrom]: 'only',
  [OWL.hasValue]: 'value',
  [OWL.onClass]: 'cardinality',
  [OWL.onDataRange]: 'cardinality',
  [OWL.onProperty]: 'operand',
  [OWL.unionOf]: 'operand',
  [OWL.intersectionOf]: 'operand',
  [OWL.complementOf]: 'operand',
  [OWL.datatypeComplementOf]: 'operand',
  [OWL.oneOf]: 'operand',
  [OWL.onDatatype]: 'operand',
  // Quantifiers named by a preset's labelled link (see graphFromTriples)
  [OWL.qualifiedCardinality]: 'cardinality',
  [OWL.minQualifiedCardinality]: 'cardinality',
  [OWL.maxQualifiedCardinality]: 'cardinality',
};

const EXPRESSION_NODE: Record<ExpressionKind, GraphNodeKind> = {
  restriction: 'restriction',
  union: 'booleanExpression',
  intersection: 'booleanExpression',
  complement: 'booleanExpression',
  oneOf: 'enumeration',
  dataRange: 'dataRange',
  inverse: 'inverseProperty',
  anonymousIndividual: 'anonymousIndividual',
  other: 'expression',
};

const MAX_LABEL = 40;

const nameOf = (model: OntologyModel, iri: string) => model.entities[iri]?.label ?? compactIri(iri, model.prefixes);

const predicateLabel = (model: OntologyModel, p: string) =>
  p === RDF.type ? 'type' : model.entities[p] ? nameOf(model, p) : compactIri(p, model.prefixes).replace(/^[^:]*:/, '');

function relationOf(model: OntologyModel, predicate: string): EdgeRelation {
  const known = RELATION[predicate];
  if (known) return known;
  const kinds = model.entities[predicate]?.kinds ?? [];
  if (kinds.includes('annotationProperty')) return 'annotation';
  if (kinds.includes('objectProperty') || kinds.includes('datatypeProperty')) return 'assertion';
  return 'other';
}

/** One node per typed entity of the model (label and OWL 2 kind). */
function entityNodes(model: OntologyModel): Map<string, GraphNode> {
  const nodes = new Map<string, GraphNode>();
  for (const e of Object.values(model.entities)) {
    if (!e.kinds.length) continue;
    nodes.set(e.iri, { id: e.iri, label: e.label, kind: e.kinds[0]!, external: !e.declared, types: e.types.join(' ') });
  }
  return nodes;
}

/** The node of an anonymous expression (blank-node id), labelled with its Manchester text; null if unknown. */
function expressionNode(model: OntologyModel, id: string): GraphNode | null {
  const expression = model.expressions[id];
  if (!expression && !model.blankNodes[id]) return null;
  const text = expression?.text ?? '[ ]';
  return {
    id,
    label: text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text,
    kind: EXPRESSION_NODE[expression?.kind ?? 'other'],
    external: false,
    types: '',
  };
}

export function buildOntologyGraph(model: OntologyModel): OntologyGraph {
  const nodes = entityNodes(model);
  const edges = new Map<string, GraphEdge>();
  const isEntity = (iri: string) => !!model.entities[iri];

  const addEdge = (source: string, target: string, label: string, predicate: string, line: number, relation = relationOf(model, predicate)) => {
    const id = `${source}|${label}|${target}`;
    if (!edges.has(id)) edges.set(id, { id, source, target, label, relation, predicate, line });
  };

  /** "p some C" for a restriction with a named property and a named filler; null otherwise. */
  const flatRestriction = (statements: NodeStatement[]): { label: string; target: string; relation: EdgeRelation; quantifier: string } | null => {
    const property = statements.find((s) => s.predicate === OWL.onProperty)?.value;
    if (property?.type !== 'iri') return null;
    for (const [p, word, relation] of QUANTIFIERS) {
      const filler = statements.find((s) => s.predicate === p)?.value;
      if (!filler) continue;
      // "some C" / "only C" / "value x" name the target directly; qualified cardinalities carry it in owl:onClass.
      const onClass = statements.find((s) => s.predicate === OWL.onClass)?.value;
      const target = filler.type === 'iri' ? filler.iri : filler.type === 'literal' && onClass?.type === 'iri' ? onClass.iri : null;
      const count = filler.type === 'literal' ? ` ${filler.value}` : '';
      return target && isEntity(target) ? { label: `${nameOf(model, property.iri)} ${word}${count}`, target, relation, quantifier: p } : null;
    }
    return null;
  };

  /** Named entities mentioned anywhere inside an anonymous expression (nested blanks / lists flattened). */
  const mentions = (value: NodeValue, via: string, out: Array<{ iri: string; predicate: string }>, seen: Set<string>) => {
    if (value.type === 'iri' && isEntity(value.iri)) out.push({ iri: value.iri, predicate: via });
    else if (value.type === 'list') value.items.forEach((v) => mentions(v, via, out, seen));
    else if (value.type === 'expression' && !seen.has(value.id)) {
      seen.add(value.id);
      for (const s of model.blankNodes[value.id] ?? []) if (s.predicate !== RDF.type) mentions(s.value, s.predicate, out, seen);
    }
  };

  for (const e of Object.values(model.entities)) {
    if (!nodes.has(e.iri)) continue;
    for (const s of e.statements) {
      const v = s.value;
      if (v.type === 'iri' && isEntity(v.iri) && v.iri !== e.iri) addEdge(e.iri, v.iri, predicateLabel(model, s.predicate), s.predicate, s.line);
      else if (v.type === 'list') {
        for (const item of v.items) if (item.type === 'iri' && isEntity(item.iri)) addEdge(e.iri, item.iri, predicateLabel(model, s.predicate), s.predicate, s.line);
      } else if (v.type === 'expression') {
        const statements = model.blankNodes[v.id] ?? [];
        const flat = flatRestriction(statements);
        if (flat) {
          addEdge(e.iri, flat.target, flat.label, flat.quantifier, s.line, flat.relation);
          continue;
        }
        nodes.set(v.id, expressionNode(model, v.id) ?? { id: v.id, label: '[ ]', kind: 'expression', external: false, types: '' });
        addEdge(e.iri, v.id, predicateLabel(model, s.predicate), s.predicate, s.line);
        const found: Array<{ iri: string; predicate: string }> = [];
        mentions(v, s.predicate, found, new Set());
        for (const m of found) if (m.iri !== e.iri) addEdge(v.id, m.iri, predicateLabel(model, m.predicate), m.predicate, s.line);
      }
    }
  }

  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

const isVocabulary = (iri: string) => BUILTIN_NAMESPACES.some((ns) => iri.startsWith(ns));

/** How a view's output becomes a graph (views.json): kind names in legend order, and the links that point up. */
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
 * - names are the output's rdfs:label literals (see labels.rq), else the end of the IRI;
 * - "x rdf:type T" draws x; T and the "type" link only when T is a node of the view anyway (typed or linked);
 * - vocabulary IRIs (rdf:, rdfs:, owl:, xsd:) and literals are not nodes.
 *
 * `model` is the file's OWL 2 reading, used only for an anonymous expression's text and whether an IRI is
 * defined in this file.
 */
export function graphFromTriples(model: OntologyModel, triples: GraphTriple[], look: GraphLook = {}): OntologyGraph {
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
    const label = blank ? (model.expressions[id]?.text ?? labels.get(id) ?? '[ ]') : labelOf(id);
    const base = {
      id,
      label: label.length > MAX_LABEL && blank ? `${label.slice(0, MAX_LABEL - 1)}…` : label,
      external: !blank && !model.entities[id]?.declared,
      types: own.filter((t) => !isVocabulary(t)).join(' '),
      ...(blank ? { blank: true } : {}),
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
 * The graph without deprecated entities and their links (except `keep`, e.g. the node being viewed).
 * Anonymous expressions that only a hidden entity pointed at go too.
 */
export function withoutDeprecated(model: OntologyModel, graph: OntologyGraph, keep: string | null = null): OntologyGraph {
  const isDeprecated = (id: string) => !!model.entities[id]?.deprecated;
  const isThing = (id: string) => !!model.entities[id];
  const hidden = new Set(graph.nodes.filter((n) => n.id !== keep && isDeprecated(n.id)).map((n) => n.id));
  if (!hidden.size) return graph;
  const visible = graph.edges.filter((e) => !hidden.has(e.source) && !hidden.has(e.target));
  const targets = new Set(visible.map((e) => e.target));
  for (const n of graph.nodes) if (!isThing(n.id) && !targets.has(n.id)) hidden.add(n.id);
  return { nodes: graph.nodes.filter((n) => !hidden.has(n.id)), edges: visible.filter((e) => !hidden.has(e.source)) };
}

/** Graph node to centre on for a selected node id (a flattened restriction centres on its owner). */
export function graphRootFor(model: OntologyModel, graph: OntologyGraph, id: string): string | null {
  if (graph.nodes.some((n) => n.id === id)) return id;
  const owner = model.expressions[id]?.owners.find((o) => !!model.entities[o]);
  return owner ?? null;
}
