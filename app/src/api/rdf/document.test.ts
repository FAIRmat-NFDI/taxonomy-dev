import { describe, expect, it } from 'vitest';
import { nodeFacts, rdfDocument } from './document';
import { parseTurtle } from './parser';
import { graphRootFor } from './graph';
import { runView } from './runView.testing';

const NS = 'https://example.org/t#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
:A a owl:Class ;
  rdfs:label "A"@en .
:B a owl:Class ; rdfs:subClassOf :A ,
  [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :Ext ] .
:A rdfs:comment "again" .
:C rdfs:subClassOf :Ext .`;

describe('rdfDocument: the file as plain RDF', () => {
  it('per node: its triples with lines, its statement blocks, and who points at it', async () => {
    const { nodes } = rdfDocument(await parseTurtle(TTL));
    const a = nodes[`${NS}A`]!;
    expect(a.triples.map((t) => [t.predicate.replace(/^.*[#/]/, ''), t.object, t.line, t.language ?? null])).toEqual([
      ['type', 'http://www.w3.org/2002/07/owl#Class', 2, null],
      ['label', 'A', 3, 'en'],
      ['comment', 'again', 6, null],
    ]);
    expect(a.spans).toEqual([{ start: 2, end: 3 }, { start: 6, end: 6 }]);
    expect(a.incoming).toEqual([`${NS}B`]);
    const restriction = Object.keys(nodes).find((id) => !id.includes(':'))!;
    expect(nodes[restriction]!.incoming).toEqual([`${NS}B`]);
    expect(nodes[restriction]!.spans).toEqual([{ start: 4, end: 5 }]);
    // Only pointed at: a node without triples (not defined in this file).
    expect(nodes[`${NS}Ext`]).toEqual({ triples: [], spans: [], incoming: [restriction, `${NS}C`] });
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
    const restriction = Object.keys(model.document.nodes).find((id) => !id.includes(':'))!;
    expect(facts(restriction)).toMatchObject({ label: 'p some Ext', kind: 'Restriction', blank: true, spans: [{ start: 5, end: 5 }], incoming: [`${NS}B`] });
    expect(facts(`${NS}Nowhere`)).toBeNull();
    // Without the view: the IRI, no kind (names and kinds come only from SPARQL).
    expect(nodeFacts(model, `${NS}A`, null)).toMatchObject({ label: `${NS}A`, kind: null });
  });

  it('graphRootFor: a node not drawn (a flattened restriction) centres on the nearest drawn node pointing at it', async () => {
    const { model, graph } = await runView(TTL);
    const restriction = Object.keys(model.document.nodes).find((id) => !id.includes(':'))!;
    expect(graph.nodes.some((n) => n.id === restriction)).toBe(false);
    expect(graphRootFor(model, graph, restriction)).toBe(`${NS}B`);
    expect(graphRootFor(model, graph, `${NS}A`)).toBe(`${NS}A`);
    expect(graphRootFor(model, graph, `${NS}Nowhere`)).toBeNull();
    // A thing that is not drawn has no stand-in: :p is only pointed at by the restriction of the drawn :B.
    expect(graph.nodes.some((n) => n.id === `${NS}p`)).toBe(false);
    expect(graphRootFor(model, graph, `${NS}p`)).toBeNull();
  });
});
