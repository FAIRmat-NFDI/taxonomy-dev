import { describe, expect, it } from 'vitest';
import { withoutDeprecated } from './graph';
import { runView } from './runView.testing';

const NS = 'https://example.org/t#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
:A a owl:Class . :B a owl:Class . :C a owl:Class . :p a owl:ObjectProperty . :q a owl:ObjectProperty .
:Old a owl:Class ; owl:deprecated true ; rdfs:subClassOf :A ,
  [ a owl:Class ; owl:unionOf ( :B :C ) ] .
:B rdfs:subClassOf [ a owl:Class ; owl:intersectionOf ( :A [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :C ] ) ] .`;

describe('withoutDeprecated', () => {
  it('drops deprecated nodes (the deprecated query\'s rows), their links and the anonymous nodes only they used', async () => {
    const { graph } = await runView(TTL);
    expect(graph.nodes.filter((n) => n.deprecated).map((n) => n.id)).toEqual([`${NS}Old`]);
    const shown = withoutDeprecated(graph);
    const ids = shown.nodes.map((n) => n.id);
    expect(ids).not.toContain(`${NS}Old`);
    expect(shown.edges.some((e) => e.source === `${NS}Old` || e.target === `${NS}Old`)).toBe(false);
    // :Old's union goes with it, :B's intersection stays.
    expect(graph.nodes.length - shown.nodes.length).toBe(2);
    expect(ids).toEqual(expect.arrayContaining([`${NS}A`, `${NS}B`, `${NS}C`]));
    for (const e of shown.edges) expect(ids.includes(e.source) && ids.includes(e.target)).toBe(true);
  });

  it('keeps the node being viewed, and returns the same graph when nothing is deprecated', async () => {
    const { graph } = await runView(TTL);
    expect(withoutDeprecated(graph, `${NS}Old`)).toEqual(graph);
    const plain = await runView(`@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . :A a owl:Class .`);
    expect(withoutDeprecated(plain.graph)).toBe(plain.graph);
  });
});
