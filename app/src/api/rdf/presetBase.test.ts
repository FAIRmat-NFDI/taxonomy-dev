import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPresets, type PresetSet, selectView } from '../presets';
import { linkSpans, spansOf } from './lines';
import { runView } from './runView.testing';

/** Every base, and each with every filter it takes switched on. */
const everyView = (set: PresetSet) => [...set.bases, ...set.bases.map((b) => selectView(set, b.id, set.filters.map((f) => f.id)).view).filter((v) => v.base)];

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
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
  it('no built-in view draws the RDF / OWL / XSD vocabulary (but the RDF base: every triple, nothing left out)', async () => {
    const VOCAB = /^http:\/\/www\.w3\.org\/(1999\/02\/22-rdf-syntax-ns|2000\/01\/rdf-schema|2002\/07\/owl|2001\/XMLSchema)#/;
    const text = `${readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8')}
      <https://example.org/fairmat/playground#Top> rdfs:subClassOf owl:Thing .`;
    for (const view of everyView(await loadPresets())) {
      const { graph } = await runView(text, view);
      if (view.id === 'rdf') {
        expect(graph.nodes.some((n) => VOCAB.test(n.id))).toBe(true);
        continue;
      }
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
    expect([model.lineCount, model.triples.length]).toEqual([445, 582]);
  });
});

describe('the reverse lookup: every drawn link back to where the file writes it', () => {
  it('in every built-in view, each link resolves to file lines that write it (never a guess, never nowhere)', async () => {
    const text = readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8');
    const lines = text.split('\n');
    for (const view of everyView(await loadPresets())) {
      const { graph, model } = await runView(text, view);
      const missing = graph.edges.filter((e) =>
        !linkSpans(model, e).some((span) =>
          e.target.includes(':')
            ? // A named target: its name is on those lines (its triple, or the restriction / list / expression it was
              // derived from); a list's end, rdf:nil, is written as ")".
              lines.slice(span.start - 1, span.end).join('\n').includes(e.target === `${RDF}nil` ? ')' : e.target.replace(/^.*[#/]/, ''))
            : // An anonymous target: those lines touch its own lines.
              spansOf(model, e.target).some((b) => span.start <= b.end + 1 && b.start <= span.end),
        ),
      );
      expect({ view: view.id, missing: missing.map((e) => e.id) }).toEqual({ view: view.id, missing: [] });
      // The OWL views derive links (restrictions, lists, nested expressions) and name their source (?from).
      if (!['taxonomy', 'rdf'].includes(view.id)) expect(graph.edges.filter((e) => e.from).length).toBeGreaterThan(0);
    }
  });
});
