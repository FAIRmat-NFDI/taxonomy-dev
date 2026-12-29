import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { incomingOf } from '@/api';
import { runView } from '@/api/rdf/runView.testing';
import { isWebIri, nodeOrigin } from './nodeOrigin';

const ttl = readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8');
const NS = 'https://example.org/fairmat/playground#';

let view: Awaited<ReturnType<typeof runView>>;
beforeAll(async () => {
  view = await runView(ttl);
});
const origin = (id: string) => nodeOrigin(id, NS, view.ontology?.id ?? null, view.facts);

describe('nodeOrigin', () => {
  it('own terms and the ontology itself', () => {
    expect(origin(`${NS}Sample`).kind).toBe('own');
    expect(origin(view.ontology!.id).kind).toBe('own');
  });

  it('IRIs of other vocabularies are external, with their label', () => {
    expect(origin('http://qudt.org/schema/qudt/Unit')).toMatchObject({ kind: 'external', iri: 'http://qudt.org/schema/qudt/Unit' });
    expect(origin('http://qudt.org/vocab/quantitykind/Temperature')).toMatchObject({ kind: 'external', label: 'http://qudt.org/vocab/quantitykind/Temperature' }); // not in the file
  });

  it('blank nodes are anonymous: an expression with the named thing it is written in, an axiom without one', () => {
    const ids = [...new Set(view.model.triples.map((t) => t.h))].filter((id) => !id.includes(':'));
    const owned = ids.find((id) => incomingOf(view.model, id).some((s) => s.startsWith(NS)))!;
    expect(origin(owned)).toMatchObject({ kind: 'anonymous', isAxiom: false, text: view.facts(owned)!.label });
    expect((origin(owned) as { owner: string }).owner.startsWith(NS)).toBe(true);
    const axiom = ids.find((id) => !incomingOf(view.model, id).length)!;
    expect(origin(axiom)).toMatchObject({ kind: 'anonymous', isAxiom: true, owner: null });
  });

  it('only web IRIs can be opened', () => {
    expect(isWebIri('http://qudt.org/x')).toBe(true);
    expect(isWebIri('urn:isbn:1')).toBe(false);
  });
});
