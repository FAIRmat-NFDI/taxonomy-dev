import { parse } from 'oxigraph';
import { describe, expect, it } from 'vitest';
import { formatOf, parseRdf, toTriples, type RdfEngine } from './adaptor';

/** The browser engine runs Oxigraph in the SPARQL worker; here Oxigraph for node does the same. */
const BASE = 'https://example.org/views/';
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

  it('Turtle and JSON-LD give the same triples', async () => {
    const key = (ts: Awaited<ReturnType<typeof parseRdf>>) => ts.filter((t) => t.subject.termType !== 'BlankNode' && t.object.termType !== 'BlankNode').map((t) => `${t.subject.value} ${t.predicate.value} ${t.object.value}`).sort();
    const fromTurtle = await parseRdf(TURTLE, 'turtle', BASE);
    const fromJsonLd = await parseRdf(JSONLD, 'jsonld', BASE, oxigraph);
    expect(key(fromJsonLd)).toEqual(key(fromTurtle));
    expect(fromJsonLd).toHaveLength(fromTurtle.length);
    expect(key(fromJsonLd)).toContain(`${BASE}#nomad http://purl.org/dc/terms/requires ${BASE}base.ttl#owl`);
  });

  it('keeps literal language and datatype, blank nodes stay blank', async () => {
    const triples = await parseRdf(JSONLD, 'jsonld', BASE, oxigraph);
    expect(triples.find((t) => t.predicate.value.endsWith('title'))!.object).toMatchObject({ termType: 'Literal', value: 'NOMAD', language: 'en' });
    expect(triples.find((t) => t.predicate.value.endsWith('#rule'))!.object.termType).toBe('BlankNode');
  });

  it('refuses remote JSON-LD contexts (no network) and needs an engine for JSON-LD', async () => {
    await expect(parseRdf(JSON.stringify({ '@context': 'https://schema.org/', name: 'x' }), 'jsonld', BASE, oxigraph)).rejects.toThrow(/remote context/i);
    await expect(parseRdf(JSONLD, 'jsonld', BASE)).rejects.toThrow(/No parser/);
  });
});
