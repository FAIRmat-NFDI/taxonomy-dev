import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OntologyModel } from '../types';
import { ontologyModel } from './document';
import { parseTurtle } from './parser';
import { formatNodeTurtle, highlightTurtle, sourceSpans } from './turtle';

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

/** Triples reachable from a subject through blank nodes and lists (= what a node's snippet must contain). */
async function closureSize(text: string, subject: string) {
  const { triples } = await parseTurtle(text);
  const seen = new Set<string>([subject]);
  let size = 0;
  for (let changed = true; changed; ) {
    changed = false;
    for (const t of triples) {
      const s = t.subject.value;
      if (seen.has(s) && t.object.termType === 'BlankNode' && !seen.has(t.object.value)) {
        seen.add(t.object.value);
        changed = true;
      }
    }
  }
  for (const t of triples) if (seen.has(t.subject.value)) size++;
  return size;
}

describe('formatNodeTurtle', () => {
  it('produces valid Turtle with exactly the statements of the node', async () => {
    for (const name of ['Sample', 'NegativeTemperatureCelsius', 'derivedFrom', 'sample_001']) {
      const formatted = formatNodeTurtle(model, `${NS}${name}`)!;
      expect(await closureSize(formatted, `${NS}${name}`)).toBe(await closureSize(source, `${NS}${name}`));
    }
  });

  it('shows an expression inside the statement of its owner', () => {
    const formatted = formatNodeTurtle(model, restriction())!;
    expect(formatted).toContain(':CoatedSubstrate rdfs:subClassOf [\n  a owl:Restriction;\n  owl:onProperty :hasComponent;');
    expect(formatted).not.toContain('@prefix rdf:'); // `a` needs no prefix
    expect(formatted).not.toContain(':SolidSample'); // only the statement that holds the expression
  });

  it('declares only the prefixes it uses: the longest namespace, none for `a` or a language tag', async () => {
    const m = ontologyModel(await parseTurtle(`@prefix t: <http://x.org/> . @prefix r: <http://x.org/r#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
      @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . r:A a owl:Class ; rdfs:label "a"@en .`));
    const out = formatNodeTurtle(m, 'http://x.org/r#A')!;
    expect(out.match(/@prefix \w+:/g)).toEqual(['@prefix r:', '@prefix owl:', '@prefix rdfs:']);
  });

  it('keeps a literal\'s datatype (none for plain strings) and writes lists inline, from the document', async () => {
    const m = ontologyModel(await parseTurtle(`@prefix : <http://x.org/> . @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
      :A :n "2024-01-01"^^xsd:date ; :s "plain" ; :l ( :B [ :p :C ] ) .`));
    const out = formatNodeTurtle(m, 'http://x.org/A')!;
    expect(out).toContain('"2024-01-01"^^xsd:date');
    expect(out).toContain('"plain"');
    expect(out).not.toContain('xsd:string');
    expect(out).toMatch(/:l \(:B \[\s*:p :C\s*\]\)/);
    expect(formatNodeTurtle(m, 'http://x.org/C')).toBeNull(); // only pointed at
  });

  it('writes standalone axioms with an anonymous subject', () => {
    const disjoint = blankWith(model, ['http://www.w3.org/1999/02/22-rdf-syntax-ns#type', `${OWL}AllDisjointClasses`]);
    expect(formatNodeTurtle(model, disjoint)).toMatch(/\[\] a owl:AllDisjointClasses;\n {4}owl:members \(:Sample :Instrument :Person :Measurement\)\.$/);
  });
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
