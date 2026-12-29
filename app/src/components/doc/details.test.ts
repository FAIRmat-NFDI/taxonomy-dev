import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runView } from '@/api/rdf/runView.testing';
import { detailGroups } from './details';

const NS = 'https://example.org/fairmat/playground#';

describe('detailGroups from the default details query (owl/annotations.rq, $this = the selected IRI)', () => {
  it('collects labels, definitions and other annotations, labels first; no logical statements', async () => {
    const { model, details } = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
    const groups = detailGroups(model, `${NS}Sample`, details(`${NS}Sample`));
    expect(groups[0]!.label).toBe('rdfs:label');
    expect(groups.map((g) => g.label)).toEqual(expect.arrayContaining(['skos:altLabel', 'skos:definition', 'rdfs:comment']));
    expect(groups.some((g) => g.predicate.endsWith('subClassOf'))).toBe(false);
    expect(groups[0]!.values[0]).toMatchObject({ type: 'literal' });
  });

  it('names a predicate by its rdfs:label in the output; a blank value is an expression', async () => {
    const { model, details } = await runView(`@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
      :note a owl:AnnotationProperty ; rdfs:label "editorial note" . :A a owl:Class ; :note "check"@en ; :note [ a owl:Class ] .`);
    const [note] = detailGroups(model, `${NS}A`, details(`${NS}A`));
    expect(note!.label).toBe('editorial note');
    expect(note!.values).toEqual(expect.arrayContaining([{ type: 'literal', value: 'check', language: 'en' }, { type: 'expression', id: expect.any(String) }]));
  });
});
