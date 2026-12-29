import { describe, expect, it } from 'vitest';
import { parseTurtle } from './parser';

const TTL = `
@prefix : <https://example.org/onto#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

:Sample a owl:Class ; rdfs:label "Sample"@en .
:Specimen a owl:Class ; rdfs:subClassOf :Sample .
`;

describe('parseTurtle (the RDF adaptor\'s reading half)', () => {
  it('reads every triple as an N3 quad', async () => {
    const quads = (await parseTurtle(TTL)).map((q) => q.quad);
    expect(quads).toHaveLength(4);
    expect(quads.some((q) => q.subject.value === 'https://example.org/onto#Specimen' && q.predicate.value === 'http://www.w3.org/2000/01/rdf-schema#subClassOf')).toBe(true);
    expect(quads.find((q) => q.object.termType === 'Literal')?.object).toMatchObject({ value: 'Sample', language: 'en' });
  });

  it('records the line of every triple and its statement block', async () => {
    const ttl = [
      '@prefix : <https://example.org/onto#> .', // 1
      ':A a :C ;', // 2
      '   :p [ a :R ;', // 3
      '        :q :B ] ,', // 4
      '      :D .', // 5
      '', // 6
      ':E :p ( :x', // 7
      '  :y ) .', // 8
    ].join('\n');
    const located = await parseTurtle(ttl);
    const at = (s: string, p: string) => located.find(({ quad }) => quad.subject.value.endsWith(s) && quad.predicate.value.endsWith(p));
    expect(at('#A', 'type')).toMatchObject({ line: 2, block: { start: 2, end: 5 } });
    expect(at('#A', '#p')?.line).toBe(4); // completed at the closing "]"
    expect(located.find(({ quad }) => quad.object.value.endsWith('#D'))).toMatchObject({ line: 5, block: { start: 2, end: 5 } });
    expect(at('#E', '#p')).toMatchObject({ line: 8, block: { start: 7, end: 8 } });
  });

  it('numbers blank nodes per parse, so ids are stable for the same text', async () => {
    const ttl = '[] a <https://example.org/onto#Z> .';
    const [a, b] = await Promise.all([parseTurtle(ttl), parseTurtle(ttl)]);
    expect(a[0]!.quad.subject.value).toBe(b[0]!.quad.subject.value);
  });

  it('wraps syntax errors in AppError', async () => {
    await expect(parseTurtle(':a :b')).rejects.toMatchObject({ code: 'PARSE_ERROR' });
  });
});
