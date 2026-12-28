import { blankNode, defaultGraph, literal, namedNode, parse, quad, Store } from 'oxigraph';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OntologyModel } from '../types';
import { loadPresets } from '../presets';
import { graphFromTriples, withoutDeprecated } from './graph';
import { materialize } from './materialize';
import { parseTurtle } from './parser';
import { parseRdf, toTriples } from './adaptor';
import { parsePresets, PRESET_BASE_IRI, type GraphPreset } from './presets';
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
  model = materialize(parsed);
  store = new Store(storeQuads(parsed.triples, { namedNode, blankNode, literal, quad })); // as the SPARQL worker does
  presets = (await loadPresets(null, null, async (text, format, base_iri) => toTriples(parse(text, { format, base_iri })))).presets;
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

const turtle = (text: string) => parseRdf(text, 'turtle', PRESET_BASE_IRI);

describe('parsePresets (SHACL-AF)', () => {
  it('reads title, description and the CONSTRUCT rules in sh:order', async () => {
    const [preset, ...rest] = parsePresets(await turtle(`
      @prefix sh: <http://www.w3.org/ns/shacl#> . @prefix dcterms: <http://purl.org/dc/terms/> .
      <#p> a sh:NodeShape ; dcterms:title "P" ; dcterms:description "D" ;
        sh:rule [ a sh:SPARQLRule ; sh:order 2 ; sh:construct "B" ] , [ a sh:SPARQLRule ; sh:order 1 ; sh:construct "A" ] .
      <#plus> a sh:NodeShape ; dcterms:requires <base.ttl#owl> ; sh:rule [ a sh:SPARQLRule ; sh:construct "D" ] .
      <#empty> a sh:NodeShape ; dcterms:title "No rules" .
      <#off> a sh:NodeShape ; sh:deactivated true ; sh:rule [ a sh:SPARQLRule ; sh:construct "C" ] .`));
    expect(rest.map((p) => [p.id, p.shown, p.requires])).toEqual([
      ['plus', true, ['owl']],
      ['off', false, []],
    ]);
    expect(preset).toEqual({ id: 'p', title: 'P', description: 'D', shown: true, rules: ['A', 'B'], requires: [] });
  });

  it('throws on invalid Turtle', async () => {
    await expect(turtle('<#p> a')).rejects.toThrow();
  });
});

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
    expect(withBase.nodes.some((n) => n.kind === 'restriction')).toBe(true); // the base's expression nodes
  });

  it('hide deprecated entities like the OWL graph does', () => {
    const graph = withoutDeprecated(model, graphFromTriples(model, triplesOf(presets[0]!)));
    expect(graph.nodes.map((n) => n.label)).toEqual(['Current', 'Property']);
    expect(graph.edges).toHaveLength(1);
  });
});

describe('graphFromTriples', () => {
  it('keeps triples between typed entities, with their label, kind and relation', () => {
    const graph = graphFromTriples(model, [
      { subject: `${TAX}Current`, predicate: `${REP}HasSignal`, object: `${QK}ElectricCurrent` },
      { subject: `${TAX}Current`, predicate: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', object: 'http://www.w3.org/2002/07/owl#Class' },
      { subject: `${TAX}Current`, predicate: `${REP}HasSignal`, object: `${QK}ElectricCurrent` },
    ]);
    expect(graph.nodes.map((n) => [n.label, n.kind])).toEqual([
      ['Current', 'class'],
      ['ElectricCurrent', 'individual'],
    ]);
    expect(graph.edges).toEqual([
      { id: `${TAX}Current|HasSignal|${QK}ElectricCurrent`, source: `${TAX}Current`, target: `${QK}ElectricCurrent`, label: 'HasSignal', relation: 'assertion', predicate: `${REP}HasSignal`, line: 0 },
    ]);
  });
});

describe('graphFromTriples: IRIs the model does not know', () => {
  it('are "Other resource" nodes; vocabulary IRIs and literals are not nodes', () => {
    const graph = graphFromTriples(model, [
      { subject: `${TAX}Current`, predicate: 'http://www.w3.org/2000/01/rdf-schema#seeAlso', object: 'https://example.org/wiki/Current' },
      { subject: `${TAX}Current`, predicate: 'http://www.w3.org/2000/01/rdf-schema#subClassOf', object: 'http://www.w3.org/2002/07/owl#Thing' },
      { subject: `${TAX}Current`, predicate: 'http://www.w3.org/2000/01/rdf-schema#label', object: 'Current', literal: true },
    ]);
    expect(graph.nodes.map((n) => [n.id, n.kind, n.external])).toEqual([
      [`${TAX}Current`, 'class', false],
      ['https://example.org/wiki/Current', 'resource', true],
    ]);
    expect(graph.edges.map((e) => e.label)).toEqual(['seeAlso']);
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
    expect(blanks.every((id) => !!model.blankNodes[id])).toBe(true);
    expect(r.triples.find((t) => t.predicate.endsWith('#deprecated'))).toMatchObject({ object: 'true', literal: true });
  });

  it('blank nodes stay blank in queries (isBlank / isIRI unchanged)', () => {
    expect(store.query('ASK { ?s ?p ?o FILTER(isBlank(?o)) }')).toBe(true);
    expect(store.query('ASK { ?s ?p ?o FILTER(isIRI(?o) && STRSTARTS(STR(?o), "b")) }')).toBe(false);
  });
});


describe('rule chaining (SHACL-AF)', () => {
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
