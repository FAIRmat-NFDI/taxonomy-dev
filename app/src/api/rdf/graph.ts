import type { ExpressionKind, NodeStatement, NodeValue, OntologyModel } from '../types';
import { compactIri } from './materialize';
import type { Profile, ProfileData } from './profile';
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

/** A node kind: an OWL 2 one, or one an organisation's profile defines (its shape's id, e.g. "concept"). */
export type NodeKind = GraphNodeKind | (string & {});

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Legend name and order of a profile kind (the OWL 2 kinds have their own). */
  kindName?: string;
  kindOrder?: number;
  /** Referenced, but not declared in this file. */
  external: boolean;
  /** Its rdf:type IRIs outside the OWL / RDF vocabularies, space-separated (for style sheets: node[types *= '…']). */
  types: string;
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

/** A link kind: an OWL 2 one, or one an organisation's profile defines (its property shape's id). */
export type LinkKind = EdgeRelation | (string & {});

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  relation: LinkKind;
  /** Legend name and order of a profile link kind. */
  relationName?: string;
  relationOrder?: number;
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

/**
 * The graph a preset's CONSTRUCT triples describe (h r t). A triple is a link labelled with its predicate's
 * name. A labelled link is an rdf:Statement (rdf:subject, rdf:predicate, rdf:object, optional rdfs:label);
 * its predicate gives the link kind. Ends are typed entities (IRIs) or anonymous expressions (blank-node
 * ids of the model); the model gives label and kind. Any other IRI is an "Other resource" node; vocabulary
 * IRIs (rdf:, rdfs:, owl:, xsd:) and literals are not nodes. "x rdf:type T" still draws x when T is not one.
 */
/** An organisation's profile with what it says about one file version (see profile.ts). */
export interface ProfiledView {
  profile: Profile;
  data: ProfileData;
}

/** Nodes and link kinds from a profile instead of the OWL 2 model. */
function profiled({ profile, data }: ProfiledView, model: OntologyModel) {
  const kinds = new Map(profile.kinds.map((k) => [k.id, k]));
  const relations = new Map(profile.relations.map((r) => [r.path, r]));
  const defined = new Set(data.defined);
  const shortName = (id: string) => data.labelOf[id] ?? (id.includes(':') ? compactIri(id, model.prefixes).replace(/^[^:]*:/, '') : '[ ]');
  return {
    node(id: string): GraphNode | null {
      const kind = kinds.get(data.kindOf[id] ?? '');
      if (!kind && (BUILTIN_NAMESPACES.some((ns) => id.startsWith(ns)) || !id.includes(':'))) return null; // vocabulary, unmatched blank
      const isIri = id.includes(':');
      return {
        id,
        label: shortName(id),
        kind: kind?.id ?? 'resource',
        ...(kind ? { kindName: kind.name, kindOrder: kind.order } : {}),
        external: isIri && !defined.has(id),
        types: '',
      };
    },
    link(p: string) {
      const r = relations.get(p);
      return r ? { relation: r.id, relationName: r.name, relationOrder: r.order } : { relation: 'other' };
    },
    predicateLabel: (p: string) => (p === RDF.type ? 'type' : shortName(p)),
  };
}

export function graphFromTriples(model: OntologyModel, triples: GraphTriple[], profile?: ProfiledView): OntologyGraph {
  const entities = entityNodes(model);
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  // An IRI the model does not know (e.g. only referenced) is still a node; vocabulary IRIs (owl:Class, …) are not.
  const resourceNode = (id: string): GraphNode | null =>
    id.includes(':') && !BUILTIN_NAMESPACES.some((ns) => id.startsWith(ns)) ? { id, label: nameOf(model, id), kind: 'resource', external: true, types: '' } : null;
  const own = profile ? profiled(profile, model) : null;
  const nodeOf = (id: string) => (own ? own.node(id) : (entities.get(id) ?? expressionNode(model, id) ?? resourceNode(id)));
  const linkOf = (p: string) => (own ? own.link(p) : { relation: relationOf(model, p) });
  const labelOf = (p: string) => (own ? own.predicateLabel(p) : predicateLabel(model, p));

  const reifiers = new Set(triples.filter((t) => t.predicate === RDF.type && t.object === RDF.Statement).map((t) => t.subject));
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

  for (const { s, p, o, label = labelOf(p) } of links) {
    const source = nodeOf(s);
    const target = nodeOf(o);
    // "x a T" draws x even when T is not drawn (e.g. owl:Class)
    if (source && p === RDF.type) nodes.set(s, source);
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
export function withoutDeprecated(model: OntologyModel, graph: OntologyGraph, keep: string | null = null, profile?: ProfileData): OntologyGraph {
  // With a profile, owl:deprecated as it found it; otherwise the OWL model's.
  const deprecated = profile ? new Set(profile.deprecated) : null;
  const isDeprecated = (id: string) => (deprecated ? deprecated.has(id) : !!model.entities[id]?.deprecated);
  const isThing = (id: string) => (profile ? id in profile.kindOf : !!model.entities[id]);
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
