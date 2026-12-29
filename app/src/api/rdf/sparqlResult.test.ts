import { readFileSync } from 'node:fs';
import { Store } from 'oxigraph';
import { beforeAll, describe, expect, it } from 'vitest';
import { queryErrorMessage, toSparqlResult, withPrefixes } from './sparqlResult';

const NS = 'https://example.org/fairmat/playground#';
const prefixes = { owl: 'http://www.w3.org/2002/07/owl#', rdfs: 'http://www.w3.org/2000/01/rdf-schema#', '': NS };
let store: Store;

beforeAll(() => {
  store = new Store();
  store.load(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'), { format: 'text/turtle', lenient: true });
});

const run = (q: string) => {
  const query = withPrefixes(q, prefixes);
  return toSparqlResult(store.query(query), query);
};

describe('SPARQL (Oxigraph) → graph result', () => {
  it('a CONSTRUCT that matches nothing is an empty graph, not a SELECT (a preset rule must not fail)', () => {
    expect(run('CONSTRUCT { ?c rdfs:subClassOf ?p } WHERE { ?c rdfs:subClassOf :NoSuchClass }')).toEqual({ kind: 'construct', rows: 0, iris: [], triples: [] });
    expect(run('# CONSTRUCT in a comment\nSELECT ?c WHERE { ?c rdfs:subClassOf :NoSuchClass }')).toMatchObject({ kind: 'select', rows: 0 });
  });
  it('SELECT: collects the IRIs bound in any variable', () => {
    const r = run('SELECT ?c WHERE { ?c rdfs:subClassOf :MaterialEntity }');
    expect(r.kind).toBe('select');
    if (r.kind !== 'select') return;
    expect(r.variables).toEqual(['c']);
    expect(r.iris).toContain(`${NS}Layer`);
    expect(r.rows).toBe(r.iris.length);
  });

  it('SELECT: each row\'s values, unbound variables left out (the widgets read them)', () => {
    const r = run('SELECT ?c ?label WHERE { ?c rdfs:subClassOf :MaterialEntity OPTIONAL { ?c rdfs:label ?label FILTER(false) } } ORDER BY ?c');
    if (r.kind !== 'select') throw new Error(r.kind);
    expect(r.table).toHaveLength(r.rows);
    expect(r.table).toContainEqual({ c: `${NS}Layer` });
  });

  it('CONSTRUCT: a literal keeps its language tag', () => {
    const r = run('CONSTRUCT { ?s rdfs:label ?l } WHERE { ?s rdfs:label ?l FILTER(lang(?l) != "") } LIMIT 1');
    if (r.kind !== 'construct') throw new Error(r.kind);
    expect(r.triples[0]).toMatchObject({ literal: true, language: expect.stringMatching(/^[a-z]/) });
  });

  it('CONSTRUCT: subjects and objects of the quads', () => {
    const r = run('CONSTRUCT { ?c rdfs:subClassOf ?p } WHERE { ?c rdfs:subClassOf ?p . FILTER(isIRI(?p)) } LIMIT 5');
    expect(r.kind).toBe('construct');
    if (r.kind === 'construct') expect(r.iris.length).toBeGreaterThan(1);
  });

  it('ASK: a boolean', () => {
    expect(run(`ASK { :Sample a owl:Class }`)).toEqual({ kind: 'ask', value: true });
  });

  it('query declarations override the prepended prefixes; syntax errors throw', () => {
    expect(run('PREFIX : <http://other.org/> ASK { :Sample a owl:Class }')).toEqual({ kind: 'ask', value: false });
    let message = '';
    try {
      run('ASK {}\nSELEC ?x');
    } catch (e) {
      message = queryErrorMessage((e as Error).message, true);
    }
    expect(message).toMatch(/at 2:\d+/);
  });
});
