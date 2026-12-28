import { Store } from 'oxigraph';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OntologyModel } from '../types';
import { loadPresets } from '../presets';
import { graphFromTriples, withoutDeprecated } from './graph';
import { materialize } from './materialize';
import { parseTurtle } from './parser';
import { parsePresets, type GraphPreset } from './presets';
import { toSparqlResult, type Triple } from './sparqlResult';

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
  model = materialize(await parseTurtle(FIXTURE));
  store = new Store();
  store.load(FIXTURE, { format: 'text/turtle' });
  presets = await loadPresets();
});

const triplesOf = (preset: GraphPreset): Triple[] =>
  preset.rules.flatMap((rule) => {
    const r = toSparqlResult(store.query(rule));
    return r.kind === 'construct' ? r.triples : [];
  });
const linksOf = (preset: GraphPreset) =>
  graphFromTriples(model, triplesOf(preset)).edges.map((e) => `${e.source.replace(/^.*[#/]/, '')} ${e.label} ${e.target.replace(/^.*[#/]/, '')}`);

describe('parsePresets (SHACL-AF)', () => {
  it('reads title, description and the CONSTRUCT rules in sh:order', () => {
    const [preset, ...rest] = parsePresets(`
      @prefix sh: <http://www.w3.org/ns/shacl#> . @prefix dcterms: <http://purl.org/dc/terms/> .
      <#p> a sh:NodeShape ; dcterms:title "P" ; dcterms:description "D" ;
        sh:rule [ a sh:SPARQLRule ; sh:order 2 ; sh:construct "B" ] , [ a sh:SPARQLRule ; sh:order 1 ; sh:construct "A" ] .
      <#empty> a sh:NodeShape ; dcterms:title "No rules" .
      <#off> a sh:NodeShape ; sh:deactivated true ; sh:rule [ a sh:SPARQLRule ; sh:construct "C" ] .`);
    expect(rest.map((p) => [p.id, p.title, p.shown])).toEqual([['off', 'off', false]]);
    expect(preset).toEqual({ id: 'p', title: 'P', description: 'D', shown: true, rules: ['A', 'B'] });
  });

  it('throws on invalid Turtle', () => {
    expect(() => parsePresets('<#p> a')).toThrow();
  });
});

describe('default presets', () => {
  it('ship Taxonomy (in the default view) and Representation (on demand)', () => {
    expect(presets.map((p) => [p.id, p.title, p.shown])).toEqual([
      ['taxonomy', 'Taxonomy (simplified OWL)', true],
      ['representation', 'Representation', false],
    ]);
  });

  it('Taxonomy: subClassOf between named classes only', () => {
    expect(linksOf(presets[0]!)).toEqual(['Current subClassOf Property', 'Old subClassOf Property']);
  });

  it('Representation: the representation and signal quantity kind through the intersection', () => {
    expect(linksOf(presets[1]!)).toEqual(['Current subClassOf Property', 'Old subClassOf Property', 'Current HasRepresentation Scalar', 'Current HasSignal ElectricCurrent']);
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
      { id: `${TAX}Current|HasSignal|${QK}ElectricCurrent`, source: `${TAX}Current`, target: `${QK}ElectricCurrent`, label: 'HasSignal', relation: 'assertion', line: 0 },
    ]);
  });
});

describe('CONSTRUCT result', () => {
  it('keeps IRI-to-IRI triples only (blank-node labels are store-local)', () => {
    const r = toSparqlResult(store.query('CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }'));
    expect(r.kind).toBe('construct');
    if (r.kind !== 'construct') return;
    expect(r.triples.length).toBeGreaterThan(0);
    expect(r.triples.length).toBeLessThan(r.rows);
    expect(r.triples.every((t) => !t.subject.startsWith('_:') && !t.object.startsWith('_:'))).toBe(true);
  });
});

