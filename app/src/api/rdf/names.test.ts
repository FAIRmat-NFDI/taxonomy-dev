import { describe, expect, it } from 'vitest';
import { compactWith, prefixesOf, technicalRows } from './names';
import { narrowRows } from './narrow';
import { runView } from './runView.testing';

const NS = 'http://x.org/rep#';
const TTL = `@prefix rep: <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
  rep:Vector a owl:Class ; skos:prefLabel "Vector"@en ; rdfs:subClassOf rep:Representation ;
    rdfs:subClassOf [ a owl:Restriction ; owl:onProperty rep:HasSignal ; owl:someValuesFrom rep:Signal ] .
  rep:Representation a owl:Class ; rdfs:label "Representation"@en .
  rep:Signal a owl:Class . rep:HasSignal a owl:ObjectProperty ; rdfs:label "has signal"@en .`;

describe('technical names (Filters dialog: Names)', () => {
  it("reads the file's own prefixes (@prefix and PREFIX); the longest namespace wins", () => {
    const prefixes = prefixesOf(TTL);
    expect(prefixes.map(([p]) => p)).toEqual(['rep', 'owl', 'rdfs', 'skos']);
    const compact = compactWith([...prefixes, ['repx', `${NS}x/`]]);
    expect(compact('http://www.w3.org/2004/02/skos/core#prefLabel')).toBe('skos:prefLabel');
    expect(compact(`${NS}x/Deep`)).toBe('repx:Deep');
    expect(compact('https://elsewhere.org/a')).toBeNull();
  });

  it('a row names its ?r, else its ?item, else its ?h; unnamed things and unknown namespaces keep their label', () => {
    const compact = compactWith(prefixesOf(TTL));
    const rows = technicalRows(
      [
        { h: `${NS}Vector`, r: 'http://www.w3.org/2000/01/rdf-schema#subClassOf', t: `${NS}Representation`, label: 'Sub class of' },
        { item: `${NS}Signal`, label: 'Signal' },
        { h: `${NS}HasSignal`, label: 'has signal' },
        { h: 'b3', label: 'exists' },
        { h: 'urn:graphol:value:1', label: '1' },
        { h: `${NS}Vector`, r: `${NS}HasSignal`, t: `${NS}Signal`, label: 'has signal {some}', name: 'has signal', note: '{some}' },
        { h: `${NS}Vector`, r: `${NS}HasSignal`, t: 'b4', label: '' },
      ],
      compact,
    );
    expect(rows.map((r) => r.label)).toEqual(['rdfs:subClassOf', 'rep:Signal', 'rep:HasSignal', 'exists', '1', 'rep:HasSignal', '']);
    expect(rows[5]).toMatchObject({ name: 'rep:HasSignal', note: '{some}' });
  });

  it('every widget of the default view: graph nodes and links, names, tree, chips and a node page panel', async () => {
    const annotated = await runView(TTL);
    const run = await runView(TTL, undefined, { hiding: null, lang: null, technical: true });
    const node = (r: typeof run, id: string) => r.narrowed.full.nodes.find((n) => n.id === id)?.label;
    expect([node(annotated, `${NS}Representation`), node(run, `${NS}Representation`)]).toEqual(['Representation', 'rep:Representation']);
    expect(run.narrowed.labels[`${NS}HasSignal`]).toBe('rep:HasSignal');
    // The tree's rows carry no names here: the tree names its items by the graph (technical as well).
    expect(run.narrowed.tree?.some((r) => r.item === `${NS}Vector`)).toBe(true);
    expect(node(run, `${NS}Vector`)).toBe('rep:Vector');
    // Chips rows carry no names either: chips are named by the names map, technical for a named entity.
    expect(run.narrowed.chips?.some((r) => r.item === `${NS}Vector`)).toBe(true);
    expect(run.narrowed.labels[`${NS}Vector`]).toBe('rep:Vector');
    expect(run.narrowed.full.edges.find((e) => e.target === `${NS}Representation`)?.label).toBe('rdfs:subClassOf');
    // Node page rows (Relations, the Overview's details) narrowed as useViewPanel / useViewDetails do.
    const narrow = (rows: ReturnType<typeof run.relations>) => narrowRows(rows, new Set(), 'en', undefined, run.narrowed.compact).map((r) => r.label);
    expect(narrow(run.relations(`${NS}Vector`))).toContain('rdfs:subClassOf');
    expect(narrow(run.details(`${NS}Vector`))).toContain('skos:prefLabel');
  });
});
