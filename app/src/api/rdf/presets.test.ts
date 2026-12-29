import { blankNode, defaultGraph, literal, namedNode, quad, Store } from 'oxigraph';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OntologyModel } from '../types';
import { loadPresets } from '../presets';
import { graphFromTriples, withoutDeprecated } from './graph';
import { ontologyModel } from './document';
import { parseTurtle } from './parser';
import type { GraphPreset } from './presets';
import { toSparqlResult, type GraphTriple } from './sparqlResult';
import { endChain, queryInChain, storeQuads } from './sparqlStore';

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
  const parsed = await parseTurtle(FIXTURE);
  model = ontologyModel(parsed);
  store = new Store(storeQuads(parsed.triples, { namedNode, blankNode, literal, quad })); // as the SPARQL worker does
  presets = (await loadPresets()).presets;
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
const triplesOf = (preset: GraphPreset): GraphTriple[] => runChain(preset.rules);
const linksOf = (preset: GraphPreset) =>
  graphFromTriples(model, triplesOf(preset)).edges.map((e) => `${e.source.replace(/^.*[#/]/, '')} ${e.label} ${e.target.replace(/^.*[#/]/, '')}`);

describe('default presets', () => {
  it('ship Taxonomy and NOMAD, both in the default view', () => {
    expect(presets.map((p) => [p.id, p.title, p.shown])).toEqual([
      ['taxonomy', 'Taxonomy', true],
      ['nomad', 'NOMAD', true],
    ]);
  });

  it('Taxonomy: subClassOf between named classes only', () => {
    expect(linksOf(presets[0]!)).toEqual(['Current subClassOf Property', 'Old subClassOf Property']);
  });

  it('NOMAD: the representation and signal quantity kind through the intersection', () => {
    expect(linksOf(presets[1]!)).toEqual(['Current HasRepresentation Scalar', 'Current HasSignal ElectricCurrent']);
  });

  it('NOMAD adds to the OWL base; Taxonomy replaces it', () => {
    expect(presets[1]!.base?.id).toBe('owl');
    expect(presets[0]!.base).toBeUndefined();
    const withBase = graphFromTriples(model, runChain([...presets[1]!.base!.rules, ...presets[1]!.rules]));
    const links = withBase.edges.map((e) => e.label);
    expect(links).toContain('subClassOf'); // from the base
    expect(links).toContain('HasSignal'); // its own shortcut
    expect(withBase.nodes.some((n) => n.kind === 'owl:Restriction' && n.blank)).toBe(true); // the base's expression nodes
  });

  it('hide deprecated things: the view\'s deprecated query (owl/deprecated.rq) marks them', () => {
    const rows = toSparqlResult(store.query(presets[0]!.deprecated!) as ReturnType<Store['query']>);
    const deprecated = new Set(rows.kind === 'select' ? rows.table.map((r) => r.item!) : []);
    expect([...deprecated].map((iri) => iri.replace(/^.*[#/]/, ''))).toEqual(['Old']);
    const graph = withoutDeprecated(graphFromTriples(model, triplesOf(presets[0]!), {}, deprecated));
    expect(graph.nodes.map((n) => n.label).sort()).toEqual(['Current', 'Property']);
    expect(graph.edges).toHaveLength(1);
  });
});

const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const OWL = 'http://www.w3.org/2002/07/owl#';
const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

describe('graphFromTriples: the graph from the output alone', () => {
  it("kinds are the CURIEs of the output's rdf:types, names its rdfs:labels, link kinds their predicates' CURIEs", () => {
    const graph = graphFromTriples(model, [
      { subject: `${TAX}Current`, predicate: `${REP}HasSignal`, object: `${QK}ElectricCurrent` },
      { subject: `${TAX}Current`, predicate: TYPE, object: `${OWL}Class` },
      { subject: `${QK}ElectricCurrent`, predicate: TYPE, object: `${OWL}NamedIndividual` },
      { subject: `${REP}HasSignal`, predicate: TYPE, object: `${OWL}ObjectProperty` },
      { subject: `${TAX}Current`, predicate: LABEL, object: 'Electric current', literal: true },
      { subject: `${TAX}Current`, predicate: `${REP}HasSignal`, object: `${QK}ElectricCurrent` },
    ]);
    expect(graph.nodes.map((n) => [n.label, n.kind])).toEqual([
      ['Electric current', 'owl:Class'],
      ['ElectricCurrent', 'owl:NamedIndividual'],
      ['HasSignal', 'owl:ObjectProperty'],
    ]);
    expect(graph.edges).toMatchObject([
      { id: `${TAX}Current|HasSignal|${QK}ElectricCurrent`, source: `${TAX}Current`, target: `${QK}ElectricCurrent`, label: 'HasSignal', relation: 'rep:HasSignal', relationName: 'HasSignal', predicate: `${REP}HasSignal` },
    ]);
  });

  it("only the view's output decides: an untyped thing is an Other resource", () => {
    const graph = graphFromTriples(model, [{ subject: `${TAX}Current`, predicate: `${REP}HasSignal`, object: `${QK}ElectricCurrent` }]);
    expect(graph.nodes.map((n) => n.kind)).toEqual(['resource', 'resource']);
    expect(graph.edges.map((e) => [e.relation, e.relationName])).toEqual([['rep:HasSignal', 'HasSignal']]);
  });

  it('names: views/*.json "names" (in legend order, and it decides a thing\'s kind among its types), else the label', () => {
    const SKOS = 'http://www.w3.org/2004/02/skos/core#';
    const withSkos = { ...model, prefixes: { ...model.prefixes, skos: SKOS } };
    const triples = [
      { subject: `${TAX}Current`, predicate: TYPE, object: `${SKOS}Concept` },
      { subject: `${TAX}Property`, predicate: TYPE, object: `${SKOS}Collection` },
      { subject: `${TAX}Property`, predicate: TYPE, object: `${SKOS}Concept` }, // named: it wins
      { subject: `${TAX}Current`, predicate: `${SKOS}broader`, object: `${TAX}Property` },
    ];
    const graph = graphFromTriples(withSkos, triples, { names: { "skos:Concept": "Concept", [`${SKOS}broader`]: "Broader" } });
    expect(graph.nodes.map((n) => [n.label, n.kind, n.kindName, n.kindOrder])).toEqual([
      ['Current', 'skos:Concept', 'Concept', 0],
      ['Property', 'skos:Concept', 'Concept', 0],
    ]);
    expect(graph.edges.map((e) => [e.relation, e.relationName, e.relationOrder, e.label])).toEqual([['skos:broader', 'Broader', 1, 'broader']]);
  });

  it('literals are not nodes; every IRI in the output is (no vocabulary of its own); an IRI outside the file is external', () => {
    const graph = graphFromTriples(model, [
      { subject: `${TAX}Current`, predicate: 'http://www.w3.org/2000/01/rdf-schema#seeAlso', object: 'https://example.org/wiki/Current' },
      { subject: `${TAX}Current`, predicate: 'http://www.w3.org/2000/01/rdf-schema#subClassOf', object: `${OWL}Thing` },
      { subject: `${TAX}Current`, predicate: LABEL, object: 'Current', literal: true },
    ]);
    expect(graph.nodes.map((n) => [n.id, n.kind, n.external])).toEqual([
      [`${TAX}Current`, 'resource', false],
      ['https://example.org/wiki/Current', 'resource', true],
      [`${OWL}Thing`, 'resource', true],
    ]);
    expect(graph.edges.map((e) => e.label)).toEqual(['seeAlso', 'subClassOf']);
  });
});

describe('CONSTRUCT result', () => {
  it('keeps every triple: blank nodes by the model\'s ids, literals flagged', () => {
    const r = toSparqlResult(store.query('CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }'));
    expect(r.kind).toBe('construct');
    if (r.kind !== 'construct') return;
    expect(r.triples).toHaveLength(r.rows);
    const list = /#(first|rest)$/;
    const blanks = r.triples.filter((t) => !t.subject.includes(':') && !list.test(t.predicate)).map((t) => t.subject); // list nodes are list values
    expect(blanks.length).toBeGreaterThan(0);
    expect(blanks.every((id) => !!model.document.nodes[id]?.triples.length)).toBe(true);
    expect(r.triples.find((t) => t.predicate.endsWith('#deprecated'))).toMatchObject({ object: 'true', literal: true });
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
