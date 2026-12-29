import { describe, expect, it } from 'vitest';
import type { ElementDefinition } from 'cytoscape';
import { narrowRows } from '@/api';
import { runView } from '@/api/rdf/runView.testing';
import { restingForces } from '../graph/graphLayout';
import { MAX_BOXES, umlElements } from './uml';

const NS = 'http://x.org/#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
  :Thing a owl:Class . :A a owl:Class ; rdfs:subClassOf :Thing , [ a owl:Restriction ; owl:onProperty :part ; owl:someValuesFrom :C ] .
  :Sub a owl:Class ; rdfs:subClassOf :A . :B a owl:Class . :C a owl:Class .
  :has a owl:ObjectProperty ; rdfs:label "has"@en , "hat"@de ; rdfs:domain :A ; rdfs:range :B .
  :part a owl:ObjectProperty .
  :name a owl:DatatypeProperty ; rdfs:domain :A ; rdfs:range xsd:string .
  :mass a owl:DatatypeProperty ; rdfs:label "mass"@en .
  :A rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :mass ; owl:someValuesFrom xsd:double ] .
  :rep a owl:ObjectProperty . :sig a owl:ObjectProperty . :kind a owl:ObjectProperty . :Current a owl:NamedIndividual .
  :N a owl:Class ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :rep ; owl:someValuesFrom [ a owl:Class ; owl:intersectionOf ( :C
      [ a owl:Restriction ; owl:onProperty :sig ; owl:someValuesFrom [ a owl:Restriction ; owl:onProperty :kind ; owl:hasValue :Current ] ] ) ] ] ,
    [ a owl:Restriction ; owl:onProperty :part ; owl:minQualifiedCardinality "1"^^xsd:nonNegativeInteger ; owl:onClass :B ] .`;

/** A box's text without the blank characters that centre its name. */
const text = (box: ElementDefinition) => String(box.data.boxText).replaceAll('\u2800', '');

const diagram = async (iri: string, lang = 'en') => {
  const run = await runView(TTL);
  // As useViewPanel: one language per name.
  const rows = narrowRows(run.panel('UML style', iri), new Set(), lang);
  return { rows, elements: umlElements(run.model, iri, rows, (id) => id.replace(NS, '')) };
};

describe('the UML panel (owl/uml.rq rows → boxes and links)', () => {
  it('the class box with its attributes, its super and sub classes (generalization) and its associations', async () => {
    const { elements } = await diagram(`${NS}A`);
    const boxes = elements.filter((e) => e.group === 'nodes');
    expect(boxes[0]!.data.id).toBe(`${NS}A`);
    // The name (centred by blank characters), an empty line where the compartment line is drawn, the attributes.
    expect(text(boxes[0]!)).toBe(['A', '', 'mass: double', 'name: string'].join('\n'));
    expect(boxes[0]!.data.boxSplit).toBeGreaterThan(0);
    expect(boxes.find((b) => b.data.label === 'B')!.data.boxSplit).toBeUndefined();
    expect(boxes.map((b) => b.data.label).sort()).toEqual(['A', 'B', 'C', 'Sub', 'Thing']);
    const links = elements.filter((e) => e.group === 'edges').map((e) => [e.data.source.replace(NS, ''), e.data.label, e.data.target.replace(NS, ''), !!e.data.up]);
    expect(links.sort()).toEqual([
      ['A', 'has', 'B', false],
      ['A', 'part {some}', 'C', false],
      ['A', 'http://www.w3.org/2000/01/rdf-schema#subClassOf', 'Thing', true],
      ['Sub', 'http://www.w3.org/2000/01/rdf-schema#subClassOf', 'A', true],
    ].sort());
    // Drawn text: the name above the line, the constraint below; a generalization has none.
    expect(elements.filter((e) => e.group === 'edges').map((e) => e.data.text).sort()).toEqual(['', '', 'has', 'part\n\n{some}']);
    // A box's room in the layout is its size.
    expect(boxes[0]!.data.radius).toBeGreaterThan(24);
  });

  it('restrictions on unnamed classes, step by step: an "and" drawn as its named part, another as "Thing" with a fixed value', async () => {
    const { elements } = await diagram(`${NS}N`);
    const boxes = elements.filter((e) => e.group === 'nodes');
    const name = new Map(boxes.map((b) => [b.data.id, b.data.label]));
    expect(boxes.map(text).sort()).toEqual(['B', 'C', 'N', ['Thing', '', 'kind = Current'].join('\n')]);
    const links = elements.filter((e) => e.group === 'edges').map((e) => [name.get(e.data.source), e.data.label, name.get(e.data.target)]);
    expect(links.sort()).toEqual([
      ['C', 'sig {some}', 'Thing'],
      ['N', 'part 1..*', 'B'],
      ['N', 'rep {some}', 'C'],
    ]);
    expect(elements.filter((e) => e.group === 'edges').map((e) => e.data.text).sort()).toEqual(['part\n\n1..*', 'rep\n\n{some}', 'sig\n\n{some}']);
  });

  it('the language picks one name per link', async () => {
    const { elements } = await diagram(`${NS}A`, 'de');
    expect(elements.filter((e) => e.group === 'edges').map((e) => e.data.label)).toContain('hat');
    expect(elements.filter((e) => e.group === 'edges').map((e) => e.data.label)).not.toContain('has');
  });

  it('at most MAX_BOXES boxes, the thing itself first; links only between boxes kept', async () => {
    const { model } = await runView(TTL);
    const rows = Array.from({ length: MAX_BOXES + 10 }, (_, i) => ({ h: `${NS}S${i}`, r: 'urn:sub', t: `${NS}A`, up: 'true' }));
    const elements = umlElements(model, `${NS}A`, rows, (id) => id);
    expect(elements.filter((e) => e.group === 'nodes')).toHaveLength(MAX_BOXES);
    expect(elements.filter((e) => e.group === 'edges')).toHaveLength(MAX_BOXES - 1);
  });

  it('the layout keeps large boxes apart (their radius), small nodes as before', async () => {
    const { elements } = await diagram(`${NS}A`);
    const forces = restingForces(elements);
    const a = forces.nodes.get(`${NS}A`)!;
    const sub = forces.nodes.get(`${NS}Sub`)!;
    expect(Math.hypot(a.x! - sub.x!, a.y! - sub.y!)).toBeGreaterThanOrEqual(a.radius + sub.radius - 1);
  });
});
