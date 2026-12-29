import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { graphRootFor } from './graph';
import { incomingOf, isWritten, linesOf, linkSpans, nodeAtLine, nodeFacts, sourceSpans, spansOf } from './lines';
import { runView } from './runView.testing';

const NS = 'https://example.org/t#';
const RDFS = 'http://www.w3.org/2000/01/rdf-schema#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
:A a owl:Class ;
  rdfs:label "A"@en .
:B a owl:Class ; rdfs:subClassOf :A ,
  [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :Ext ] .
:A rdfs:comment "again" .
:C rdfs:subClassOf :Ext .
:C rdfs:subClassOf :Ext .`;

describe('the reverse lookup: the store\'s line graphs, read back by the line query', () => {
  it('every written triple, by exact term, with the line that completed it and its statement block', async () => {
    const { model } = await runView(TTL);
    expect(model.triples.filter((t) => t.h === `${NS}A`).map((t) => [t.r.replace(/^.*[#/]/, ''), t.t ?? 'literal', t.line, t.block])).toEqual([
      ['type', 'http://www.w3.org/2002/07/owl#Class', 2, { start: 2, end: 3 }],
      ['label', 'literal', 3, { start: 2, end: 3 }],
      ['comment', 'literal', 6, { start: 6, end: 6 }],
    ]);
    expect(model.lineCount).toBe(8);
    expect(spansOf(model, `${NS}A`)).toEqual([{ start: 2, end: 3 }, { start: 6, end: 6 }]);
    expect(incomingOf(model, `${NS}A`)).toEqual([`${NS}B`]);
    const restriction = model.triples.find((t) => !t.h.includes(':'))!.h;
    expect(incomingOf(model, restriction)).toEqual([`${NS}B`]);
    expect(spansOf(model, restriction)).toEqual([{ start: 5, end: 5 }]);
    expect(sourceSpans(model, restriction)).toEqual({ blocks: [{ start: 4, end: 5 }], focus: { start: 5, end: 5 } });
    // Only pointed at: no triples about it (not defined in this file), but who points at it is known.
    expect(isWritten(model, `${NS}Ext`)).toBe(false);
    expect(incomingOf(model, `${NS}Ext`)).toEqual([restriction, `${NS}C`]);
  });

  it('a triple written twice is found in both places; a triple not written is found nowhere (never a guess)', async () => {
    const { model } = await runView(TTL);
    expect(linesOf(model, `${NS}C`, `${RDFS}subClassOf`, `${NS}Ext`)).toEqual([7, 8]);
    expect(linesOf(model, `${NS}C`, `${RDFS}subClassOf`, `${NS}A`)).toEqual([]);
    expect(nodeAtLine(model, 8)).toBe(`${NS}C`);
    expect(nodeAtLine(model, 5)).toBe(model.triples.find((t) => !t.h.includes(':'))!.h);
  });

  it('linkSpans: a drawn link is the file\'s own triple, else the node the view derived it from (?from), else nowhere', async () => {
    const { model } = await runView(TTL);
    const restriction = model.triples.find((t) => !t.h.includes(':'))!.h;
    const link = { source: `${NS}B`, predicate: `${RDFS}subClassOf`, target: `${NS}A` };
    expect(linkSpans(model, link)).toEqual([{ start: 4, end: 4 }]);
    const derived = { source: `${NS}B`, predicate: 'http://www.w3.org/2002/07/owl#someValuesFrom', target: `${NS}Ext` };
    expect(linkSpans(model, derived)).toEqual([]);
    expect(linkSpans(model, { ...derived, from: restriction })).toEqual([{ start: 5, end: 5 }]);
  });

  it('the graph: external = no triples about it in the file (:C is not declared, but defined here)', async () => {
    const { graph } = await runView(TTL);
    expect(graph.nodes.filter((n) => n.external).map((n) => n.id)).toEqual([`${NS}Ext`]);
    expect(graph.nodes.find((n) => n.id === `${NS}C`)?.external).toBe(false);
  });

  it('nodeFacts: names, kinds and deprecated from the view, lines from the file', async () => {
    const { facts, model } = await runView(TTL);
    expect(facts(`${NS}A`)).toMatchObject({ label: 'A', kind: 'Class', blank: false, external: false, deprecated: false, spans: [{ start: 2, end: 3 }, { start: 6, end: 6 }] });
    expect(facts(`${NS}Ext`)).toMatchObject({ label: 'Ext', kind: 'Class', external: true, // owl/kinds.rq: it has a sub class
      incoming: [expect.any(String), `${NS}C`] });
    const restriction = model.triples.find((t) => !t.h.includes(':'))!.h;
    expect(facts(restriction)).toMatchObject({ label: 'p some Ext', kind: 'Restriction', blank: true, spans: [{ start: 5, end: 5 }], incoming: [`${NS}B`] });
    expect(facts(`${NS}Nowhere`)).toBeNull();
    // Without the view: the IRI, no kind (names and kinds come only from SPARQL).
    expect(nodeFacts(model, `${NS}A`, null)).toMatchObject({ label: `${NS}A`, kind: null });
  });

  it('graphRootFor: a node not drawn (a flattened restriction) centres on the nearest drawn node pointing at it', async () => {
    const { model, graph } = await runView(TTL);
    const restriction = model.triples.find((t) => !t.h.includes(':'))!.h;
    expect(graph.nodes.some((n) => n.id === restriction)).toBe(false);
    expect(graphRootFor(model, graph, restriction)).toBe(`${NS}B`);
    expect(graphRootFor(model, graph, `${NS}A`)).toBe(`${NS}A`);
    expect(graphRootFor(model, graph, `${NS}Nowhere`)).toBeNull();
    // A thing that is not drawn has no stand-in: :p is only pointed at by the restriction of the drawn :B.
    expect(graph.nodes.some((n) => n.id === `${NS}p`)).toBe(false);
    expect(graphRootFor(model, graph, `${NS}p`)).toBeNull();
  });
});

describe('sourceSpans on the sample file', () => {
  it('points an expression at its statement block and focuses its own line', async () => {
    const { model } = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
    const OWL = 'http://www.w3.org/2002/07/owl#';
    const P = 'https://example.org/fairmat/playground#';
    const has = (h: string, r: string, t: string) => model.triples.some((x) => x.h === h && x.r === r && x.t === t);
    const restriction = model.triples.find((x) => !x.h.includes(':') && has(x.h, `${OWL}onProperty`, `${P}hasComponent`) && has(x.h, `${OWL}someValuesFrom`, `${P}Layer`))!.h;
    expect(sourceSpans(model, restriction)).toEqual({ blocks: [{ start: 193, end: 194 }], focus: { start: 194, end: 194 } });
  });
});
