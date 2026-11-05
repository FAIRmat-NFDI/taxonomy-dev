import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { Parser, Store } from 'n3';
import { RdfXmlParser } from 'rdfxml-streaming-parser';
import { buildVocabulary, createVocabService } from '../src/services/vocab.js';

const SAMPLE = readFileSync(new URL('../../../samples/example-main.ttl', import.meta.url), 'utf8');
const OWL = 'http://www.w3.org/2002/07/owl#';
const vocab = await buildVocabulary(SAMPLE);
const NS = vocab.baseIri;

/** Does the term's description contain this triple (blank nodes: any)? */
function has(local, s, p, o) {
  const quads = vocab.describe(vocab.iriOf(local));
  const match = (term, want) => want === undefined || term.value === want;
  return quads.some((q) => match(q.subject, s) && match(q.predicate, p) && match(q.object, o));
}

/** Canonical form of a quad set with blank nodes erased — enough to compare round trips. */
const shape = (quads) => quads.map((q) => [q.subject, q.predicate, q.object].map((t) => (t.termType === 'BlankNode' ? '_' : `${t.termType}:${t.value}:${t.language ?? ''}:${t.datatype?.value ?? ''}`)).join(' ')).sort();

describe('a term\'s description = its axioms (OWL API rule)', () => {
  it('own statements with the anonymous structures they use', () => {
    assert.ok(has('CoatedSubstrate', `${NS}CoatedSubstrate`, 'http://www.w3.org/2000/01/rdf-schema#subClassOf', `${NS}Substrate`));
    assert.ok(has('CoatedSubstrate', undefined, `${OWL}someValuesFrom`, `${NS}Layer`), 'restriction "hasComponent some Layer"');
  });

  it('symmetric axioms written on the other side', () => {
    assert.ok(has('Person', `${NS}Instrument`, `${OWL}disjointWith`, `${NS}Person`), 'Instrument disjointWith Person, for Person');
    assert.ok(has('bob', `${NS}alice`, `${OWL}differentFrom`, `${NS}bob`), 'alice differentFrom bob, for bob');
    assert.ok(has('sample_001', `${NS}S-001-legacy`, `${OWL}sameAs`, `${NS}sample_001`), 'sameAs, for the target');
  });

  it('n-ary axioms listing the term, with the whole list', () => {
    assert.ok(has('Person', undefined, 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', `${OWL}AllDisjointClasses`));
    assert.ok(has('Person', undefined, 'http://www.w3.org/1999/02/22-rdf-syntax-ns#first', `${NS}Measurement`), 'other members too');
    assert.ok(has('sample_001', undefined, 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', `${OWL}AllDifferent`));
  });

  it('annotations on its axioms and negative assertions about it', () => {
    assert.ok(has('CoatedSubstrate', undefined, `${OWL}annotatedSource`, `${NS}CoatedSubstrate`));
    assert.ok(has('sample_002', undefined, `${OWL}sourceIndividual`, `${NS}sample_002`));
  });

  it('usage by other entities stays out (sub classes)', () => {
    assert.ok(!has('Sample', undefined, 'http://www.w3.org/2000/01/rdf-schema#subClassOf', `${NS}Sample`));
    assert.ok(!has('Person', `${NS}alice`, undefined, undefined), 'individuals of Person are not part of Person');
  });
});

describe('serializations', () => {
  it('Turtle nests anonymous structures and round-trips', async () => {
    const iri = vocab.iriOf('CoatedSubstrate');
    const ttl = await vocab.term(iri, 'ttl');
    assert.match(ttl, /rdfs:subClassOf[\s\S]*\[\s*a owl:Restriction/);
    assert.deepEqual(shape(new Parser().parse(ttl)), shape(vocab.describe(iri)));
  });

  it('JSON-LD embeds blank nodes used once', async () => {
    const doc = JSON.parse(await vocab.term(vocab.iriOf('CoatedSubstrate'), 'jsonld'));
    const nodes = doc['@graph'] ?? [doc];
    const main = nodes.find((n) => n['@id'] === `${NS}CoatedSubstrate`);
    const parents = [main['rdfs:subClassOf']].flat();
    assert.ok(parents.some((p) => p['@type'] === 'owl:Restriction' && !p['@id']), 'restriction inline');
  });

  it('RDF/XML parses back to the same triples', async () => {
    for (const local of ['CoatedSubstrate', 'Person', 'sample_001']) {
      const iri = vocab.iriOf(local);
      const xml = await vocab.term(iri, 'owl');
      const quads = await new Promise((resolve, reject) => {
        const out = [];
        new RdfXmlParser().on('data', (q) => out.push(q)).on('error', reject).on('end', () => resolve(out)).end(xml);
      });
      assert.deepEqual(shape(quads), shape(vocab.describe(iri)), local);
    }
    const whole = await vocab.whole('owl');
    assert.match(whole, /^<\?xml version="1.0"/);
    const store = new Store();
    await new Promise((resolve, reject) => new RdfXmlParser().on('data', (q) => store.addQuad(q)).on('error', reject).on('end', resolve).end(whole));
    assert.equal(store.size, vocab.tripleCount);
  });
});

describe('reloads', () => {
  it('conditional checks: an unchanged file is neither downloaded nor parsed again', async () => {
    const seen = [];
    let text = SAMPLE;
    const fetchImpl = async (_url, init = {}) => {
      seen.push(init.headers?.['If-None-Match'] ?? null);
      if (init.headers?.['If-None-Match'] === `"${text.length}"`) return new Response(null, { status: 304 });
      return new Response(text, { status: 200, headers: { etag: `"${text.length}"` } });
    };
    const service = createVocabService({ repo: 'FAIRmat-NFDI/ontology', ref: 'main', path: 'main.ttl', refreshSeconds: 0 }, { fetchImpl });
    const first = await service.reload();
    const second = await service.reload();
    assert.equal(second, first, 'same version object: not rebuilt');
    assert.deepEqual(seen, [null, `"${SAMPLE.length}"`]);
    text = `${SAMPLE}\n# changed\n`;
    const third = await service.reload();
    assert.notEqual(third.etag, first.etag);
  });
});
