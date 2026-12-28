import { parse } from 'oxigraph';
import { describe, expect, it } from 'vitest';
import { formatOf, parseRdf, toTriples, type RdfEngine } from './adaptor';
import { parsePresets, PRESET_BASE_IRI } from './presets';

/** The browser engine runs Oxigraph in the SPARQL worker; here Oxigraph for node does the same. */
const oxigraph: RdfEngine = async (text, mediaType, baseIRI) => toTriples(parse(text, { format: mediaType, base_iri: baseIRI }));

const TURTLE = `
@prefix sh: <http://www.w3.org/ns/shacl#> . @prefix dcterms: <http://purl.org/dc/terms/> .
<#nomad> a sh:NodeShape ; dcterms:title "NOMAD"@en ; dcterms:requires <base.ttl#owl> ;
  sh:rule [ a sh:SPARQLRule ; sh:order 1 ; sh:construct "CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }" ] .`;

const JSONLD = JSON.stringify({
  '@context': { sh: 'http://www.w3.org/ns/shacl#', dcterms: 'http://purl.org/dc/terms/', 'dcterms:requires': { '@type': '@id' } },
  '@id': '#nomad',
  '@type': 'sh:NodeShape',
  'dcterms:title': { '@value': 'NOMAD', '@language': 'en' },
  'dcterms:requires': 'base.ttl#owl',
  'sh:rule': { '@type': 'sh:SPARQLRule', 'sh:order': 1, 'sh:construct': 'CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }' },
});

describe('adaptor: RDF file → triples', () => {
  it('knows the syntax from the file name', () => {
    expect([formatOf('graph-presets/base.ttl'), formatOf('view.JSONLD'), formatOf('style.json')]).toEqual(['turtle', 'jsonld', null]);
  });

  it('Turtle and JSON-LD give the same preset', async () => {
    const fromTurtle = parsePresets(await parseRdf(TURTLE, 'turtle', PRESET_BASE_IRI));
    const fromJsonLd = parsePresets(await parseRdf(JSONLD, 'jsonld', PRESET_BASE_IRI, oxigraph));
    expect(fromJsonLd).toEqual(fromTurtle);
    expect(fromJsonLd[0]).toMatchObject({ id: 'nomad', title: 'NOMAD', requires: ['owl'] });
  });

  it('keeps literal language and datatype, blank nodes stay blank', async () => {
    const triples = await parseRdf(JSONLD, 'jsonld', PRESET_BASE_IRI, oxigraph);
    expect(triples.find((t) => t.predicate.value.endsWith('title'))!.object).toMatchObject({ termType: 'Literal', value: 'NOMAD', language: 'en' });
    expect(triples.find((t) => t.predicate.value.endsWith('#rule'))!.object.termType).toBe('BlankNode');
  });

  it('refuses remote JSON-LD contexts (no network) and needs an engine for JSON-LD', async () => {
    await expect(parseRdf(JSON.stringify({ '@context': 'https://schema.org/', name: 'x' }), 'jsonld', PRESET_BASE_IRI, oxigraph)).rejects.toThrow(/remote context/i);
    await expect(parseRdf(JSONLD, 'jsonld', PRESET_BASE_IRI)).rejects.toThrow(/No parser/);
  });
});
