import { readFileSync } from 'node:fs';
import { blankNode, defaultGraph, literal, namedNode, quad, Store } from 'oxigraph';
import { describe, expect, it } from 'vitest';
import type { OntologyGraph } from './graph';
import { buildOntologyGraph, graphFromTriples } from './graph';
import { materialize } from './materialize';
import { parseTurtle } from './parser';
import { loadPresets } from '../presets';
import { toSparqlResult } from './sparqlResult';
import { endChain, queryInChain, storeQuads } from './sparqlStore';

const { base } = await loadPresets();

/** The base preset's graph for a Turtle text: the store is filled from the app's parse (same blank ids). */
async function bothGraphs(text: string): Promise<{ code: OntologyGraph; rules: OntologyGraph }> {
  const parsed = await parseTurtle(text);
  const model = materialize(parsed);
  const store = new Store(storeQuads(parsed.triples, { namedNode, blankNode, literal, quad }));
  // As the app runs them: one chain, each rule also sees the triples of the rules before it.
  const triples = base.rules.flatMap((rule) => {
    const r = toSparqlResult(queryInChain(store, rule, 'parity', { namedNode, defaultGraph, quad }) as ReturnType<Store['query']>);
    return r.kind === 'construct' ? r.triples : [];
  });
  endChain(store, 'parity', { namedNode });
  return { code: buildOntologyGraph(model), rules: graphFromTriples(model, triples) };
}

const nodeKeys = (g: OntologyGraph) => g.nodes.map((n) => `${n.id} ${n.kind} ${n.label}`).sort();
// A predicate the OWL 2 code calls "other" is a link kind of its own in the view (its CURIE, e.g. owl:hasKey).
const edgeKeys = (g: OntologyGraph) => g.edges.map((e) => `${e.id} ${e.relation.includes(':') ? 'other' : e.relation} ${e.predicate}`).sort();

describe('the default view (OWL queries, read by the generic graph) = the built-in OWL graph', () => {
  it('samples/example-main.ttl: same nodes (kind, label) and links', async () => {
    const { code, rules } = await bothGraphs(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
    expect(nodeKeys(rules)).toEqual(nodeKeys(code));
    expect(edgeKeys(rules)).toEqual(edgeKeys(code));
    expect([...new Set(rules.edges.filter((e) => e.relation.includes(':')).map((e) => `${e.relation} ${e.relationName}`))].sort()).toEqual([
      'owl:hasKey hasKey',
      'owl:propertyChainAxiom propertyChainAxiom',
    ]);
  });
});
