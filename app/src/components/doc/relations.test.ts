import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runView } from '@/api/rdf/runView.testing';
import { relationRows, type RelationValue } from './relations';

const NS = 'http://x.org/#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  @prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
  :p a owl:ObjectProperty . :B a owl:Class . :C a owl:Class .
  :A a owl:Class ; rdfs:label "a" ; rdfs:subClassOf :B , [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom [ a owl:Class ; owl:unionOf ( :B :C ) ] ] .
  :Sub a owl:Class ; rdfs:subClassOf :A . :x a :A .`;

const rowsOf = async (text: string, iri: string) => {
  const run = await runView(text);
  return relationRows(iri, run.relations(iri));
};

describe('relationRows from the default relations query (owl/relations.rq: h r t rows)', () => {
  it('own links by name (the query\'s order), then what points to it; no declarations or annotations', async () => {
    const rows = await rowsOf(TTL, `${NS}A`);
    expect(rows.map((r) => r.label)).toEqual(['Sub class of', '← Sub class of', '← Instance of']);
    expect(rows[1]!.values).toEqual([{ kind: 'value', value: { type: 'iri', iri: `${NS}Sub` } }]);
  });

  it('each own value has the exact line the file writes it on (the query\'s ?line, from the store\'s line graphs)', async () => {
    const text = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
:B a owl:Class . :C a owl:Class .
:A a owl:Class ;
  rdfs:subClassOf :B ;
  rdfs:subClassOf :C .
:A rdfs:subClassOf :B .`;
    const [sub] = await rowsOf(text, `${NS}A`);
    // :A subClassOf :B is written twice (lines 4 and 6): one value, at its first line.
    expect(sub!.values).toEqual([
      { kind: 'value', value: { type: 'iri', iri: `${NS}B` }, line: 4 },
      { kind: 'value', value: { type: 'iri', iri: `${NS}C` }, line: 5 },
    ]);
  });

  it('an anonymous value opens with its own rows, nested; an RDF list as its items, in order', async () => {
    const [sub] = await rowsOf(TTL, `${NS}A`);
    expect(sub!.values.find((v) => v.kind === 'value')).toMatchObject({ kind: 'value', value: { type: 'iri', iri: `${NS}B` }, line: expect.any(Number) });
    const restriction = sub!.values.find((v) => v.kind === 'blank') as Extract<RelationValue, { kind: 'blank' }>;
    expect(restriction.rows.map((r) => r.label)).toEqual(['Instance of', 'Restriction · some', 'On property']);
    const some = restriction.rows[1]!.values[0] as Extract<RelationValue, { kind: 'blank' }>;
    const union = some.rows.find((r) => r.label === 'Union of')!.values;
    expect(union).toEqual([`${NS}B`, `${NS}C`].map((iri) => ({ kind: 'value', value: { type: 'iri', iri } })));
  });

  it('the sample ontology: every class has rows, nothing throws', async () => {
    const run = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
    const iris = [...new Set(run.model.triples.map((t) => t.h))].filter((id) => id.includes(':'));
    expect(iris.length).toBeGreaterThan(90);
    for (const iri of iris.slice(0, 200)) {
      expect(() => relationRows(iri, run.relations(iri))).not.toThrow();
    }
  });
});
