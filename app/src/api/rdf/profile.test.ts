import { blankNode, literal, namedNode, parse, quad, Store } from 'oxigraph';
import { describe, expect, it } from 'vitest';
import { toTriples } from './adaptor';
import { graphFromTriples, withoutDeprecated } from './graph';
import { materialize } from './materialize';
import { parseTurtle } from './parser';
import { kindQuery, parseProfile, profileData, type Profile } from './profile';
import { toSparqlResult } from './sparqlResult';
import { storeQuads } from './sparqlStore';

// A SKOS vocabulary: nothing OWL 2 about it, so the OWL 2 code would only see "other resources".
const SKOS_FILE = `
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix ex:   <https://example.org/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:scheme a skos:ConceptScheme ; skos:prefLabel "Materials"@en .
ex:Metal  a skos:Concept ; skos:prefLabel "Metal"@en ; skos:prefLabel "Metall"@de ; skos:inScheme ex:scheme .
ex:Iron   a ex:Element ; skos:prefLabel "Iron"@en ; skos:broader ex:Metal ; skos:inScheme ex:scheme .
ex:Steel  a skos:Concept ; skos:prefLabel "Steel"@en ; skos:broader ex:Iron , ex:Alloy ; owl:deprecated true .
ex:Element rdfs:subClassOf skos:Concept .
`;

// The organisation's base file: kinds and link kinds as standard SHACL shapes (JSON-LD).
const BASE = JSON.stringify({
  '@context': {
    sh: 'http://www.w3.org/ns/shacl#',
    skos: 'http://www.w3.org/2004/02/skos/core#',
    'sh:targetClass': { '@type': '@id' },
    'sh:targetObjectsOf': { '@type': '@id' },
    'sh:path': { '@type': '@id' },
  },
  '@graph': [
    { '@id': '#scheme', '@type': 'sh:NodeShape', 'sh:name': 'Scheme', 'sh:order': 1, 'sh:targetClass': 'skos:ConceptScheme' },
    { '@id': '#concept', '@type': 'sh:NodeShape', 'sh:name': 'Concept', 'sh:order': 2, 'sh:targetClass': 'skos:Concept', 'sh:targetObjectsOf': 'skos:broader' },
    { '@id': '#broader', '@type': 'sh:PropertyShape', 'sh:name': 'Broader', 'sh:order': 1, 'sh:path': 'skos:broader' },
    { '@id': '#inScheme', '@type': 'sh:PropertyShape', 'sh:name': 'In scheme', 'sh:order': 2, 'sh:path': 'skos:inScheme' },
    { '@id': '#view', '@type': 'sh:NodeShape', 'sh:rule': { '@type': 'sh:SPARQLRule', 'sh:construct': 'CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }' } },
  ],
});
const EX = 'https://example.org/';
const SKOS = 'http://www.w3.org/2004/02/skos/core#';

async function setUp() {
  const parsed = await parseTurtle(SKOS_FILE);
  const store = new Store(storeQuads(parsed.triples, { namedNode, blankNode, literal, quad }));
  const run = async (q: string) => {
    const r = toSparqlResult(store.query(q));
    return r.kind === 'construct' ? r.triples : [];
  };
  const profile = parseProfile(toTriples(parse(BASE, { format: 'application/ld+json', base_iri: 'preset:' })))!;
  return { model: materialize(parsed), profile, data: await profileData(profile, run), run };
}

describe('profile: kinds and link kinds as SHACL shapes', () => {
  it('reads node shapes with targets (not the views) and property shapes, in sh:order', async () => {
    const { profile } = await setUp();
    expect(profile.kinds.map((k) => [k.id, k.name, k.order])).toEqual([
      ['scheme', 'Scheme', 1],
      ['concept', 'Concept', 2],
    ]);
    expect(profile.relations.map((r) => [r.id, r.path])).toEqual([
      ['broader', `${SKOS}broader`],
      ['inScheme', `${SKOS}inScheme`],
    ]);
  });

  it('no kind shapes: no profile (the OWL 2 code decides)', () => {
    expect(parseProfile([])).toBeNull();
  });

  it('kinds follow SHACL targets: sh:targetClass includes subclasses, sh:targetObjectsOf, first match wins', async () => {
    const { data } = await setUp();
    expect(data.kindOf[`${EX}scheme`]).toBe('scheme');
    expect(data.kindOf[`${EX}Metal`]).toBe('concept');
    expect(data.kindOf[`${EX}Iron`]).toBe('concept'); // a ex:Element, and ex:Element rdfs:subClassOf skos:Concept
    expect(data.kindOf[`${EX}Alloy`]).toBe('concept'); // only the object of skos:broader
  });

  it('names: English (or no language) skos:prefLabel before rdfs:label; deprecated and defined things', async () => {
    const { data } = await setUp();
    expect(data.labelOf[`${EX}Metal`]).toBe('Metal');
    expect(data.deprecated).toEqual([`${EX}Steel`]);
    expect(data.defined).toContain(`${EX}Iron`);
    expect(data.defined).not.toContain(`${EX}Alloy`);
  });

  it('refuses a target that is not an IRI (no query injection)', () => {
    const bad: Profile['kinds'][number] = { id: 'x', name: 'X', order: 1, targetClass: ['http://x/> } INSERT DATA { <a> <b> <c> } #'], targetSubjectsOf: [], targetObjectsOf: [], targetNode: [] };
    expect(() => kindQuery(bad)).toThrow(/Not an IRI/);
  });
});

describe('graphFromTriples with a profile', () => {
  it('draws profile kinds, names and link kinds instead of the OWL 2 ones', async () => {
    const { model, profile, data, run } = await setUp();
    const graph = graphFromTriples(model, await run('CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o FILTER(isIRI(?o)) }'), { profile, data });
    const node = (id: string) => graph.nodes.find((n) => n.id === `${EX}${id}`);
    expect(node('Metal')).toMatchObject({ kind: 'concept', kindName: 'Concept', kindOrder: 2, label: 'Metal', external: false });
    expect(node('Alloy')).toMatchObject({ kind: 'concept', label: 'Alloy', external: true });
    expect(node('scheme')).toMatchObject({ kind: 'scheme', label: 'Materials' });
    const broader = graph.edges.find((e) => e.source === `${EX}Iron` && e.target === `${EX}Metal`);
    expect(broader).toMatchObject({ relation: 'broader', relationName: 'Broader', relationOrder: 1 });
    // What matches no kind is an "Other resource" (here skos:Concept, the object of rdf:type); the RDF / RDFS /
    // OWL / XSD vocabulary itself is never drawn.
    expect(graph.nodes.find((n) => n.id === `${SKOS}Concept`)).toMatchObject({ kind: 'resource', external: true });
    expect(graph.nodes.some((n) => n.id.startsWith('http://www.w3.org/2000/01/rdf-schema#'))).toBe(false);
  });

  it('hides what owl:deprecated marks, as the profile found it', async () => {
    const { model, profile, data, run } = await setUp();
    const graph = graphFromTriples(model, await run('CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o FILTER(isIRI(?o)) }'), { profile, data });
    const shown = withoutDeprecated(model, graph, null, data);
    expect(shown.nodes.map((n) => n.id)).not.toContain(`${EX}Steel`);
    expect(shown.nodes.map((n) => n.id)).toContain(`${EX}Metal`);
  });
});
