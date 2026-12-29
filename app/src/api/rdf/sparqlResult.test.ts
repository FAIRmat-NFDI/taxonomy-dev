import { readFileSync } from 'node:fs';
import { Store } from 'oxigraph';
import { beforeAll, describe, expect, it } from 'vitest';
import { toSparqlResult } from './sparqlResult';

const NS = 'https://example.org/fairmat/playground#';
const prefixes = { owl: 'http://www.w3.org/2002/07/owl#', rdfs: 'http://www.w3.org/2000/01/rdf-schema#', '': NS };
let store: Store;

beforeAll(() => {
  store = new Store();
  store.load(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'), { format: 'text/turtle', lenient: true });
});

// The test's own PREFIX lines (the app adds none: every query declares what it uses).
const head = Object.entries(prefixes).map(([p, iri]) => `PREFIX ${p}: <${iri}>`).join(' ');
const run = (q: string) => {
  const query = `${head}\n${q}`;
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

  it('CONSTRUCT: triples are plain h r t values (no term flags: queries say what they need in their own output)', () => {
    const r = run('CONSTRUCT { ?s rdfs:label ?l } WHERE { ?s rdfs:label ?l FILTER(lang(?l) != "") } LIMIT 1');
    if (r.kind !== 'construct') throw new Error(r.kind);
    expect(Object.keys(r.triples[0]!).sort()).toEqual(['object', 'predicate', 'subject']);
  });

  it('CONSTRUCT: subjects and objects of the quads', () => {
    const r = run('CONSTRUCT { ?c rdfs:subClassOf ?p } WHERE { ?c rdfs:subClassOf ?p . FILTER(isIRI(?p)) } LIMIT 5');
    expect(r.kind).toBe('construct');
    if (r.kind === 'construct') expect(r.iris.length).toBeGreaterThan(1);
  });

  it('ASK: a boolean', () => {
    expect(run(`ASK { :Sample a owl:Class }`)).toEqual({ kind: 'ask', value: true });
  });

  it('SELECT rows are values only: a query that tells a literal from a node says so in its own columns', () => {
    const r = toSparqlResult(store.query('SELECT ?s ?value ?lang WHERE { ?s <http://www.w3.org/2000/01/rdf-schema#label> ?value BIND(LANG(?value) AS ?lang) } LIMIT 3'));
    expect(r.kind === 'select' && r.table.length === 3 && r.table.every((row) => typeof row.value === 'string' && 'lang' in row)).toBe(true);
  });

  it('syntax errors throw', () => {
    expect(() => run('ASK {}\nSELEC ?x')).toThrow();
  });
});
