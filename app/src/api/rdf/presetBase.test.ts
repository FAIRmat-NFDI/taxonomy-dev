import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPresets } from '../presets';
import { runView } from './runView.testing';

const count = (list: string[]) => Object.fromEntries([...new Set(list)].sort().map((k) => [k, list.filter((x) => x === k).length]));

// The default view's queries drew the same graph as the former OWL 2 code (a parity test kept them equal while
// both existed); these numbers keep that graph from changing unnoticed.
describe('the default view (OWL queries, read by the generic graph)', () => {
  it('samples/example-main.ttl: the same nodes and links by kind', async () => {
    const { graph } = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
    expect({ nodes: graph.nodes.length, links: graph.edges.length }).toEqual({ nodes: 122, links: 152 });
    expect(count(graph.nodes.map((n) => n.kind))).toEqual({
      'owl:AnnotationProperty': 6,
      'owl:Class': 51,
      'owl:DatatypeProperty': 13,
      'owl:NamedIndividual': 12,
      'owl:ObjectProperty': 23,
      'owl:Restriction': 9,
      'rdfs:Datatype': 7,
      resource: 1,
    });
    // A link's kind and legend name are the draw query's (its table, else the predicate IRI and its name).
    expect(graph.edges.find((e) => e.predicate.endsWith('#usesTechnique'))).toMatchObject({ relation: 'https://example.org/fairmat/playground#usesTechnique', relationName: 'uses technique' });
    expect(graph.edges.find((e) => e.relation === 'rdfs:subClassOf')).toMatchObject({ relationName: 'Sub class of', up: true });
    expect(graph.nodes.find((n) => n.kind === 'owl:Class')).toMatchObject({ kindName: 'Class', kindOrder: 0 });
  });

  // The core draws every IRI it is given: leaving out the vocabulary is the queries' job (formerly the core's).
  it('no built-in view draws the RDF / OWL / XSD vocabulary', async () => {
    const VOCAB = /^http:\/\/www\.w3\.org\/(1999\/02\/22-rdf-syntax-ns|2000\/01\/rdf-schema|2002\/07\/owl|2001\/XMLSchema)#/;
    const text = `${readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8')}
      <https://example.org/fairmat/playground#Top> rdfs:subClassOf owl:Thing .`;
    const { base, presets } = await loadPresets();
    for (const view of [base, ...presets]) {
      const { graph } = await runView(text, view);
      expect(graph.nodes.filter((n) => VOCAB.test(n.id)).map((n) => `${view.id}: ${n.id}`)).toEqual([]);
    }
  });

  // The same counts and header the former OWL 2 code gave, now SPARQL over the file.
  it('the summary and the ontology itself (owl/summary.rq, owl/ontology.rq)', async () => {
    const { summary, ontology, model } = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
    expect(summary.map((r) => [r.label, Number(r.count)])).toEqual([
      ['Classes', 35],
      ['Object properties', 21],
      ['Data properties', 13],
      ['Annotation properties', 6],
      ['Individuals', 13],
      ['Datatypes', 5],
      ['Class expressions', 29],
      ['Axioms', 9],
    ]);
    expect(ontology).toEqual({ id: 'https://example.org/fairmat/playground', label: 'Taxonomy Playground showcase' });
    expect([model.document.lineCount, model.document.tripleCount]).toEqual([445, 582]);
  });
});
