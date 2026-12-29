import { readFileSync } from 'node:fs';
import { blankNode, defaultGraph, literal, namedNode, quad, Store } from 'oxigraph';
import { describe, expect, it } from 'vitest';
import type { OntologyGraph } from './graph';
import { buildOntologyGraph, graphFromTriples } from './graph';
import { compactIri, materialize } from './materialize';
import { parseTurtle } from './parser';
import { loadPresets } from '../presets';
import { toSparqlResult } from './sparqlResult';
import { endChain, queryInChain, storeQuads } from './sparqlStore';

const { base, names, hierarchy } = await loadPresets();

/** The base preset's graph for a Turtle text: the store is filled from the app's parse (same blank ids). */
async function bothGraphs(text: string): Promise<{ code: OntologyGraph; rules: OntologyGraph; model: ReturnType<typeof materialize> }> {
  const parsed = await parseTurtle(text);
  const model = materialize(parsed);
  const store = new Store(storeQuads(parsed.triples, { namedNode, blankNode, literal, quad }));
  // As the app runs them: one chain, each rule also sees the triples of the rules before it.
  const triples = base.rules.flatMap((rule) => {
    const r = toSparqlResult(queryInChain(store, rule, 'parity', { namedNode, defaultGraph, quad }) as ReturnType<Store['query']>);
    return r.kind === 'construct' ? r.triples : [];
  });
  endChain(store, 'parity', { namedNode });
  return { code: buildOntologyGraph(model), rules: graphFromTriples(model, triples, { names, hierarchy }), model };
}

// The OWL 2 code's kinds and the W3C types the queries state (this table is the test's, not the app's).
const AS_TYPE: Record<string, string> = {
  class: 'owl:Class',
  objectProperty: 'owl:ObjectProperty',
  datatypeProperty: 'owl:DatatypeProperty',
  annotationProperty: 'owl:AnnotationProperty',
  individual: 'owl:NamedIndividual',
  datatype: 'rdfs:Datatype',
  restriction: 'owl:Restriction',
  booleanExpression: 'owl:Class',
  enumeration: 'owl:Class',
  dataRange: 'rdfs:Datatype',
  inverseProperty: 'owl:ObjectProperty',
  resource: 'resource',
  // OWL 2 has no W3C type for an anonymous individual (a blank node of some class): an untyped resource.
  anonymousIndividual: 'resource',
};
const nodeKeys = (g: OntologyGraph, kind: (k: string) => string = (k) => k) => g.nodes.map((n) => `${n.id} ${kind(n.kind)} ${n.label}`).sort();
const edgeKeys = (g: OntologyGraph) => g.edges.map((e) => `${e.id} ${e.predicate}`).sort();

describe('the default view (OWL queries, read by the generic graph) = the built-in OWL graph', () => {
  it('samples/example-main.ttl: same nodes (kind, label) and links', async () => {
    const { code, rules, model } = await bothGraphs(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
    expect(nodeKeys(rules)).toEqual(nodeKeys(code, (k) => AS_TYPE[k] ?? k));
    expect(edgeKeys(rules)).toEqual(edgeKeys(code));
    // A link's kind is its predicate's CURIE, named by views.json (else by the predicate's name).
    expect(rules.edges.every((e) => e.relation === compactIri(e.predicate, model.prefixes))).toBe(true);
    expect(rules.edges.find((e) => e.relation === 'rdfs:subClassOf')).toMatchObject({ relationName: 'Sub class of', up: true });
    expect(rules.nodes.find((n) => n.kind === 'owl:Class')).toMatchObject({ kindName: 'Class', kindOrder: 0 });
  });
});
