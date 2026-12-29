import { defaultGraph, namedNode, quad, type Store } from 'oxigraph';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OntologyModel } from '../types';
import { loadPresets, selectView } from '../presets';
import { DEFAULT_MAP, drawnBy, graphFromRows } from './graph';
import { isWritten } from './lines';
import { loadFile, runView } from './runView.testing';
import type { GraphPreset } from './presets';
import { toSparqlResult, type GraphTriple } from './sparqlResult';
import { endChain, queryInChain } from './sparqlStore';

// The taxonomy's pattern: a property class with a representation restriction (intersection of a
// representation class and a signal restriction pointing at a quantity kind).
const FIXTURE = `
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix rep: <https://taxonomy.fairmat-nfdi.eu/vocab/representation#> .
@prefix qk: <http://qudt.org/vocab/quantitykind/> .
@prefix tax: <https://taxonomy.fairmat-nfdi.eu/vocab/> .

rep:HasRepresentation a owl:ObjectProperty .
rep:HasSignal a owl:ObjectProperty .
rep:HasComponentQuantityKind a owl:ObjectProperty .
rep:Scalar a owl:Class .
qk:ElectricCurrent a owl:NamedIndividual .
tax:Property a owl:Class .
tax:Old a owl:Class ; owl:deprecated true ; rdfs:subClassOf tax:Property .
tax:Current a owl:Class ;
  rdfs:subClassOf tax:Property ;
  rdfs:subClassOf [ a owl:Restriction ; owl:onProperty rep:HasRepresentation ;
    owl:someValuesFrom [ a owl:Class ; owl:intersectionOf ( rep:Scalar
      [ a owl:Restriction ; owl:onProperty rep:HasSignal ; owl:someValuesFrom
        [ a owl:Restriction ; owl:onProperty rep:HasComponentQuantityKind ; owl:hasValue qk:ElectricCurrent ] ] ) ] ] .
`;
const TAX = 'https://taxonomy.fairmat-nfdi.eu/vocab/';
const REP = 'https://taxonomy.fairmat-nfdi.eu/vocab/representation#';
const QK = 'http://qudt.org/vocab/quantitykind/';

let model: OntologyModel;
let store: Store;
let presets: GraphPreset[];

beforeAll(async () => {
  ({ model, store } = await loadFile(FIXTURE)); // as the SPARQL worker does
  // As the Filters dialog picks them: the Taxonomy base, and the OWL base with both FAIRmat filters on (formerly "NOMAD").
  const set = await loadPresets();
  presets = [set.bases[1]!, selectView(set, 'owl', ['representation', 'signal']).view];
});

/** Rules as the app runs them: one chain (each rule also sees the triples of the rules before it). */
let chainRuns = 0;
const runChain = (rules: string[]): GraphTriple[] => {
  const chain = `test-${chainRuns++}`;
  const triples = rules.flatMap((rule) => {
    const r = toSparqlResult(queryInChain(store, rule, chain, { namedNode, defaultGraph, quad }) as ReturnType<Store['query']>);
    return r.kind === 'construct' ? r.triples : [];
  });
  endChain(store, chain, { namedNode });
  return triples;
};
/** A view's graph as the app draws it: its chain (with its base's), then its draw query. */
const graphOf = async (preset: GraphPreset) => (await runView(FIXTURE, preset)).graph;
const linksOf = async (preset: GraphPreset) => (await graphOf(preset)).edges.map((e) => `${e.source.replace(/^.*[#/]/, '')} ${e.label} ${e.target.replace(/^.*[#/]/, '')}`).sort();

describe('default presets', () => {
  it('ship the Taxonomy base, and OWL with HasRepresentation and HasSignal as filters', () => {
    expect(presets.map((p) => [p.id, p.title, p.shown])).toEqual([
      ['taxonomy', 'Taxonomy', true],
      ['owl+representation+signal', 'OWL + HasRepresentation + HasSignal', true],
    ]);
  });

  it('Taxonomy: subClassOf between named classes only', async () => {
    expect(await linksOf(presets[0]!)).toEqual(['Current subClassOf Property', 'Old subClassOf Property']);
  });

  it('NOMAD: the representation and signal quantity kind through the intersection, each derived from its restriction', () => {
    const triples = runChain(presets[1]!.rules);
    const local = (s: string) => s.replace(/^.*[#/]/, '');
    expect(triples.filter((t) => t.subject.includes(':')).map((t) => `${local(t.subject)} ${local(t.predicate)} ${local(t.object)}`)).toEqual([
      'Current HasRepresentation Scalar',
      'Current HasSignal ElectricCurrent',
    ]);
    // prov:wasDerivedFrom: the anonymous restriction each link was read from, so the reverse lookup finds its lines.
    const sources = triples.filter((t) => t.predicate === 'http://www.w3.org/ns/prov#wasDerivedFrom').map((t) => t.object);
    expect(sources).toHaveLength(2);
    expect(sources.every((id) => !id.includes(':') && isWritten(model, id))).toBe(true);
  });

  it('NOMAD\'s own triples draw its link ends only, not the restrictions its provenance points at (the legend starts with their kinds)', async () => {
    const graph = await graphOf(presets[1]!);
    const own = drawnBy(graph, runChain(presets[1]!.rules));
    expect([...own].map((id) => id.replace(/^.*[#/]/, '')).sort()).toEqual(['Current', 'ElectricCurrent', 'Scalar']);
  });

  it('the filters add to the OWL base; Taxonomy is a base of its own', async () => {
    expect(presets[1]!.base?.id).toBe('owl');
    expect(presets[0]!.base).toBeUndefined();
    const withBase = await graphOf(presets[1]!);
    const links = withBase.edges.map((e) => e.label);
    expect(links).toContain('subClassOf'); // from the base
    expect(links).toContain('HasSignal'); // its own shortcut
    expect(withBase.nodes.some((n) => n.kind === 'owl:Restriction' && n.blank)).toBe(true); // the base's expression nodes
  });

  it('hides deprecated things at first: the "Hide deprecated" filter (filters/owl/deprecated.rq, on by default) marks and hides them', async () => {
    expect(presets[0]!.hides.map((h) => [h.id, h.default])).toEqual([['no-deprecated', true]]);
    const rows = toSparqlResult(store.query(presets[0]!.hides[0]!.query) as ReturnType<Store['query']>);
    expect(rows.kind === 'select' && rows.table.map((r) => [r.item!.replace(/^.*[#/]/, ''), r.group, r.label])).toEqual([['Old', 'Status', 'Deprecated']]);
    const graph = (await runView(FIXTURE, presets[0]!)).narrowed.graph;
    expect(graph.nodes.map((n) => n.label).sort()).toEqual(['Current', 'Property']);
    expect(graph.edges).toHaveLength(1);
  });
});


describe('graphFromRows: the graph from the draw query\'s raw rows (?h ?r ?t, the rest through the view\'s map)', () => {
  const H = `${TAX}Current`;
  const T = `${QK}ElectricCurrent`;
  it('a node row names and styles a node; a link row draws a link (its ?label, ?kind, ?kindName, ?order, ?up)', () => {
    const graph = graphFromRows(model, [
      { h: H, label: 'Electric current', kind: 'Class', kindName: 'Class', order: '0', flags: 'core  extra' },
      { h: H, r: `${REP}HasSignal`, t: T, label: 'has signal', kind: 'signal', kindName: 'Signal', order: '3', up: 'true' },
    ]);
    expect(graph.nodes.map((n) => [n.id, n.label, n.kind, n.kindName, n.kindOrder])).toEqual([
      [H, 'Electric current', 'Class', 'Class', 0],
      [T, T, 'resource', undefined, undefined],
    ]);
    expect(graph.nodes[0]).toMatchObject({ core: true, extra: true });
    expect(graph.edges).toEqual([{ id: `${H}|${REP}HasSignal|${T}|has signal`, source: H, target: T, label: 'has signal', relation: 'signal', relationName: 'Signal', relationOrder: 3, predicate: `${REP}HasSignal`, up: true }]);
  });

  it('a view\'s "map" names the columns: ?h ?r ?t stay, the rest is the view\'s to name', () => {
    const map = { ...DEFAULT_MAP, label: 'name', kind: 'type', legend: 'legendName', stack: 'broader' };
    const graph = graphFromRows(model, [
      { h: H, name: 'Current', type: 'Concept', legendName: 'Concepts', label: 'ignored' },
      { h: H, r: 'x:broader', t: T, name: 'broader', broader: 'true' },
    ], map);
    expect(graph.nodes[0]).toMatchObject({ label: 'Current', kind: 'Concept', kindName: 'Concepts' });
    expect(graph.edges[0]).toMatchObject({ label: 'broader', up: true, predicate: 'x:broader' });
  });

  it('two links of one triple with different names stay two; the same row twice is one link', () => {
    const graph = graphFromRows(model, [
      { h: H, r: 'x:q', t: T, label: 'exactly 1' },
      { h: H, r: 'x:q', t: T, label: 'exactly 2' },
      { h: H, r: 'x:q', t: T, label: 'exactly 2' },
      { h: H, r: 'x:p', t: T, label: 'exactly 1', from: 'b3' },
    ]);
    expect(graph.edges.map((e) => [e.predicate, e.label, e.from])).toEqual([['x:q', 'exactly 1', undefined], ['x:q', 'exactly 2', undefined], ['x:p', 'exactly 1', 'b3']]);
  });

  it('without ?label / ?kind: the ids; several node rows: the lowest ?order wins (rows without one last)', () => {
    const graph = graphFromRows(model, [
      { h: H, kind: 'Collection' },
      { h: H, kind: 'Concept', order: '2' },
      { h: H, kind: 'Scheme', order: '5' },
      { h: H, r: 'x:p', t: T },
    ]);
    expect(graph.nodes.map((n) => [n.kind, n.kindOrder])).toEqual([['Concept', 2], ['resource', undefined]]);
    expect(graph.edges.map((e) => [e.label, e.relation, e.relationName])).toEqual([['x:p', 'x:p', 'x:p']]);
  });

  it('self links are not drawn; an IRI the file says nothing about is external; ids without ":" are blank', () => {
    const graph = graphFromRows(model, [
      { h: H, r: 'x:p', t: H },
      { h: H, r: 'x:p', t: 'https://example.org/wiki/Current' },
      { h: 'b7', label: 'a very long anonymous class expression name, cut' },
    ]);
    expect(graph.nodes.map((n) => [n.id, n.external, !!n.blank])).toEqual([
      [H, false, false],
      ['https://example.org/wiki/Current', true, false],
      ['b7', false, true],
    ]);
    expect(graph.nodes[2]!.label).toBe('a very long anonymous class expression …');
    expect(graph.edges).toHaveLength(1);
  });
});

describe('CONSTRUCT result', () => {
  it('keeps every triple of the file (the default graph), blank nodes by the model\'s ids', () => {
    const r = toSparqlResult(store.query('CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }'));
    expect(r.kind).toBe('construct');
    if (r.kind !== 'construct') return;
    expect(r.triples).toHaveLength(r.rows);
    const list = /#(first|rest)$/;
    const blanks = r.triples.filter((t) => !t.subject.includes(':') && !list.test(t.predicate)).map((t) => t.subject); // list nodes are list values
    expect(blanks.length).toBeGreaterThan(0);
    expect(blanks.every((id) => isWritten(model, id))).toBe(true);
    expect(r.triples.find((t) => t.predicate.endsWith('#deprecated'))).toMatchObject({ object: 'true' });
  });

  it('blank nodes stay blank in queries (isBlank / isIRI unchanged)', () => {
    expect(store.query('ASK { ?s ?p ?o FILTER(isBlank(?o)) }')).toBe(true);
    expect(store.query('ASK { ?s ?p ?o FILTER(isIRI(?o) && STRSTARTS(STR(?o), "b")) }')).toBe(false);
  });
});


describe('rule chaining', () => {
  it('a later rule sees what an earlier rule produced; the file itself is not changed', () => {
    const before = store.size;
    const triples = runChain([
      'PREFIX ex: <https://example.org/> CONSTRUCT { ?c ex:mark ex:Marked } WHERE { ?c a <http://www.w3.org/2002/07/owl#Class> }',
      'PREFIX ex: <https://example.org/> CONSTRUCT { ?c ex:shown ex:Yes } WHERE { ?c ex:mark ex:Marked }',
    ]);
    expect(triples.filter((t) => t.predicate === 'https://example.org/shown').length).toBeGreaterThan(0);
    expect(store.size).toBe(before); // the chain's triples are dropped afterwards
    expect(store.query('ASK { ?c <https://example.org/mark> ?m }')).toBe(false);
  });

  it('chains are separate: one run does not see another run', () => {
    runChain(['PREFIX ex: <https://example.org/> CONSTRUCT { ?c ex:mark ex:Marked } WHERE { ?c a <http://www.w3.org/2002/07/owl#Class> }']);
    expect(runChain(['PREFIX ex: <https://example.org/> CONSTRUCT { ?c ex:shown ex:Yes } WHERE { ?c ex:mark ex:Marked }'])).toEqual([]);
  });
});
