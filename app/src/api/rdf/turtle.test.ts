import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OntologyModel } from '../types';
import { ontologyModel } from './document';
import { parseTurtle } from './parser';
import { highlightTurtle, sourceSpans } from './turtle';

const NS = 'https://example.org/fairmat/playground#';
let model: OntologyModel;
let source: string;

/** The anonymous node with these (predicate, object) triples (e.g. the restriction "has component some layer"). */
const blankWith = (m: OntologyModel, ...pairs: Array<[string, string]>) =>
  Object.entries(m.document.nodes).find(([id, n]) => !id.includes(':') && pairs.every(([p, o]) => n.triples.some((t) => t.predicate === p && t.object === o)))![0];
const OWL = 'http://www.w3.org/2002/07/owl#';
const restriction = () => blankWith(model, [`${OWL}onProperty`, `${NS}hasComponent`], [`${OWL}someValuesFrom`, `${NS}Layer`]);

beforeAll(async () => {
  source = readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8');
  model = ontologyModel(await parseTurtle(source));
});

describe('sourceSpans', () => {
  it('points an expression at its statement block and focuses its own line', () => {
    expect(sourceSpans(model, restriction())).toEqual({ blocks: [{ start: 193, end: 194 }], focus: { start: 194, end: 194 } });
  });
});

describe('highlightTurtle', () => {
  it('keeps the text intact and classifies tokens, across multi-line literals', () => {
    const text = ':A a owl:Class ; # note\n  rdfs:label """two\nlines"""@en .';
    const lines = highlightTurtle(text);
    expect(lines.map((l) => l.map((s) => s.text).join(''))).toEqual(text.split('\n'));
    expect(lines[0]!.find((s) => s.text === 'a')!.type).toBe('keyword');
    expect(lines[0]!.find((s) => s.text === '# note')!.type).toBe('comment');
    expect(lines[2]![0]).toEqual({ text: 'lines"""', type: 'literal' });
  });
});
