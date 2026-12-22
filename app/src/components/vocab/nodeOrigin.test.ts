import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { materialize, parseTurtle, type OntologyModel } from '@/api';
import { isWebIri, nodeOrigin } from './nodeOrigin';

const ttl = readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8');
const NS = 'https://example.org/fairmat/playground#';

let model: OntologyModel;
beforeAll(async () => {
  model = materialize(await parseTurtle(ttl));
});

describe('nodeOrigin', () => {
  it('own terms and the ontology itself', () => {
    expect(nodeOrigin(model, `${NS}Sample`, NS).kind).toBe('own');
    expect(nodeOrigin(model, model.header!.iri, NS).kind).toBe('own');
  });

  it('IRIs of other vocabularies are external, with their label', () => {
    const external = Object.values(model.entities).find((e) => !e.iri.startsWith(NS) && !e.iri.startsWith('http://www.w3.org/'))!;
    const origin = nodeOrigin(model, external.iri, NS);
    expect(origin).toMatchObject({ kind: 'external', iri: external.iri });
    expect(nodeOrigin(model, 'http://qudt.org/vocab/quantitykind/Temperature', NS)).toMatchObject({ kind: 'external', label: 'http://qudt.org/vocab/quantitykind/Temperature' });
  });

  it('blank nodes are anonymous: expressions with their owner, axioms', () => {
    const [id, expression] = Object.entries(model.expressions).find(([, e]) => e.owners.length > 0)!;
    expect(nodeOrigin(model, id, NS)).toMatchObject({ kind: 'anonymous', isAxiom: false, owner: expression.owners[0], text: expression.text });
    const axiom = Object.keys(model.axioms)[0]!;
    expect(nodeOrigin(model, axiom, NS)).toMatchObject({ kind: 'anonymous', isAxiom: true });
  });

  it('only web IRIs can be opened', () => {
    expect(isWebIri('http://qudt.org/x')).toBe(true);
    expect(isWebIri('urn:isbn:1')).toBe(false);
  });
});
