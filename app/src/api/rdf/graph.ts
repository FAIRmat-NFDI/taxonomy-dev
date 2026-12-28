import type { ExpressionKind, NodeStatement, NodeValue, OntologyModel } from '../types';
import { compactIri } from './materialize';
import type { Triple } from './sparqlResult';
import { OWL, RDF, RDFS } from './vocab';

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
  | 'expression';

export interface GraphNode {
  id: string;
  label: string;
  kind: GraphNodeKind;
  /** Referenced, but not declared in this file. */
  external: boolean;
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

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  relation: EdgeRelation;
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
    nodes.set(e.iri, { id: e.iri, label: e.label, kind: e.kinds[0]!, external: !e.declared });
  }
  return nodes;
}

export function buildOntologyGraph(model: OntologyModel): OntologyGraph {
  const nodes = entityNodes(model);
  const edges = new Map<string, GraphEdge>();
  const isEntity = (iri: string) => !!model.entities[iri];

  const addEdge = (source: string, target: string, label: string, predicate: string, line: number, relation = relationOf(model, predicate)) => {
    const id = `${source}|${label}|${target}`;
    if (!edges.has(id)) edges.set(id, { id, source, target, label, relation, line });
  };

  /** "p some C" for a restriction with a named property and a named filler; null otherwise. */
  const flatRestriction = (statements: NodeStatement[]): { label: string; target: string; relation: EdgeRelation } | null => {
    const property = statements.find((s) => s.predicate === OWL.onProperty)?.value;
    if (property?.type !== 'iri') return null;
    for (const [p, word, relation] of QUANTIFIERS) {
      const filler = statements.find((s) => s.predicate === p)?.value;
      if (!filler) continue;
      // "some C" / "only C" / "value x" name the target directly; qualified cardinalities carry it in owl:onClass.
      const onClass = statements.find((s) => s.predicate === OWL.onClass)?.value;
      const target = filler.type === 'iri' ? filler.iri : filler.type === 'literal' && onClass?.type === 'iri' ? onClass.iri : null;
      const count = filler.type === 'literal' ? ` ${filler.value}` : '';
      return target && isEntity(target) ? { label: `${nameOf(model, property.iri)} ${word}${count}`, target, relation } : null;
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
          addEdge(e.iri, flat.target, flat.label, s.predicate, s.line, flat.relation);
          continue;
        }
        const expression = model.expressions[v.id];
        const text = expression?.text ?? '[ ]';
        nodes.set(v.id, {
          id: v.id,
          label: text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text,
          kind: EXPRESSION_NODE[expression?.kind ?? 'other'],
          external: false,
        });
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
 * The graph a preset's CONSTRUCT triples describe (h r t): each triple becomes a link between two typed
 * entities of the model, which give label and kind. Other IRIs (vocabulary, unknown) are not nodes.
 */
export function graphFromTriples(model: OntologyModel, triples: Triple[]): OntologyGraph {
  const entities = entityNodes(model);
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  for (const { subject, predicate, object } of triples) {
    const source = entities.get(subject);
    const target = entities.get(object);
    if (!source || !target || subject === object) continue;
    nodes.set(subject, source);
    nodes.set(object, target);
    const label = predicateLabel(model, predicate);
    const id = `${subject}|${label}|${object}`;
    if (!edges.has(id)) edges.set(id, { id, source: subject, target: object, label, relation: relationOf(model, predicate), line: 0 });
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/**
 * The graph without deprecated entities and their links (except `keep`, e.g. the node being viewed).
 * Anonymous expressions that only a hidden entity pointed at go too.
 */
export function withoutDeprecated(model: OntologyModel, graph: OntologyGraph, keep: string | null = null): OntologyGraph {
  const hidden = new Set(graph.nodes.filter((n) => n.id !== keep && model.entities[n.id]?.deprecated).map((n) => n.id));
  if (!hidden.size) return graph;
  const visible = graph.edges.filter((e) => !hidden.has(e.source) && !hidden.has(e.target));
  const targets = new Set(visible.map((e) => e.target));
  for (const n of graph.nodes) if (!model.entities[n.id] && !targets.has(n.id)) hidden.add(n.id);
  return { nodes: graph.nodes.filter((n) => !hidden.has(n.id)), edges: visible.filter((e) => !hidden.has(e.source)) };
}

/** Graph node to centre on for a selected node id (a flattened restriction centres on its owner). */
export function graphRootFor(model: OntologyModel, graph: OntologyGraph, id: string): string | null {
  if (graph.nodes.some((n) => n.id === id)) return id;
  const owner = model.expressions[id]?.owners.find((o) => !!model.entities[o]);
  return owner ?? null;
}
