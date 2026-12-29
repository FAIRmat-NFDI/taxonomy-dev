import { describe, expect, it } from 'vitest';
import { withoutItems } from './graph';
import { runView } from './runView.testing';

const NS = 'https://example.org/t#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
:A a owl:Class . :B a owl:Class . :C a owl:Class . :p a owl:ObjectProperty . :q a owl:ObjectProperty .
:Old a owl:Class ; owl:deprecated true ; rdfs:subClassOf :A ,
  [ a owl:Class ; owl:unionOf ( :B :C ) ] .
:B rdfs:subClassOf [ a owl:Class ; owl:intersectionOf ( :A [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :C ] ) ] .`;

describe('withoutItems (the things filters hide)', () => {
  it('drops the hidden nodes (a hides filter on: Hide deprecated at first), their links and the anonymous nodes only they used', async () => {
    const { graph, narrowed } = await runView(TTL);
    // The chip is a node flag for style sheets (node[?Deprecated]).
    expect(graph.nodes.filter((n) => n.Deprecated).map((n) => n.id)).toEqual([`${NS}Old`]);
    const shown = narrowed.graph;
    expect(shown).toEqual(withoutItems(graph, new Set([`${NS}Old`])));
    const ids = shown.nodes.map((n) => n.id);
    expect(ids).not.toContain(`${NS}Old`);
    expect(shown.edges.some((e) => e.source === `${NS}Old` || e.target === `${NS}Old`)).toBe(false);
    // :Old's union goes with it, :B's intersection stays.
    expect(graph.nodes.length - shown.nodes.length).toBe(2);
    expect(ids).toEqual(expect.arrayContaining([`${NS}A`, `${NS}B`, `${NS}C`]));
    for (const e of shown.edges) expect(ids.includes(e.source) && ids.includes(e.target)).toBe(true);
  });

  it('the chip on shows them; nothing hidden returns the same graph', async () => {
    const { graph, narrowed } = await runView(TTL, undefined, { hiding: [], lang: null });
    expect(narrowed.graph).toBe(graph);
    const plain = await runView(`@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . :A a owl:Class .`);
    expect(withoutItems(plain.graph, new Set([`${NS}Z`]))).toBe(plain.graph);
  });
});
