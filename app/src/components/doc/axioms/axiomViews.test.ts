import { beforeAll, describe, expect, it } from 'vitest';
import { axiomsFor, materialize, parseTurtle, type OntologyModel, type Token } from '@/api';
import { buildDiagram, type DiagramNode, type DiagramStyle } from './diagram';
import { layoutDiagram, wrap } from './layout';
import { structureOf, type Line } from './structure';
import { axiomLink, AXIOM_VIEWS, drawnAxioms, isDiagram, type AxiomLink } from './views';

const NS = 'https://example.org/t#';
const TTL = `
@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
:A a owl:Class . :B a owl:Class . :Plain a owl:Class ; rdfs:subClassOf :A . :C a owl:Class . :D a owl:Class . :Energy a owl:NamedIndividual .
:hasPart a owl:ObjectProperty . :hasKind a owl:ObjectProperty . :index a owl:DatatypeProperty .
:Nested a owl:Class ; rdfs:subClassOf :A , [ a owl:Restriction ; owl:onProperty :hasPart ; owl:someValuesFrom [ a owl:Class ; owl:intersectionOf ( :B
  [ a owl:Restriction ; owl:onProperty :hasKind ; owl:hasValue :Energy ] [ a owl:Restriction ; owl:onProperty :index ; owl:hasValue 7 ]
  [ a owl:Restriction ; owl:onProperty :hasPart ; owl:allValuesFrom [ a owl:Class ; owl:unionOf ( :C [ a owl:Class ; owl:complementOf :D ] ) ] ] ) ] ] .
:Counted a owl:Class ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf ( :A
  [ a owl:Restriction ; owl:onProperty :hasPart ; owl:minQualifiedCardinality 2 ; owl:onClass :B ]
  [ a owl:Restriction ; owl:onProperty :hasPart ; owl:maxQualifiedCardinality 5 ; owl:onClass :C ]
  [ a owl:Restriction ; owl:onProperty [ owl:inverseOf :hasKind ] ; owl:someValuesFrom :D ]
  [ a owl:Restriction ; owl:onProperty :hasKind ; owl:hasSelf true ]
  [ a owl:Class ; owl:oneOf ( :Energy ) ]
  [ a owl:Restriction ; owl:onProperty :index ; owl:someValuesFrom [ a rdfs:Datatype ; owl:onDatatype xsd:integer ; owl:withRestrictions ( [ xsd:minInclusive 3 ] ) ] ] ) ] .
`;

let model: OntologyModel;
beforeAll(async () => {
  model = materialize(await parseTurtle(TTL));
});

const STYLES = AXIOM_VIEWS.map((v) => v.id).filter(isDiagram);
const text = (tokens: Token[] = []) => tokens.map((t) => t.text).join('');
const linksOf = (id: string) => axiomsFor(model, NS + id).filter((a) => !a.incoming).map((a) => axiomLink(a.axiom)).filter((l): l is AxiomLink => !!l);
const diagram = (id: string, style: DiagramStyle) => buildDiagram(model, linksOf(id), style);
const walk = (node: DiagramNode): DiagramNode[] => [node, ...node.links.flatMap((l) => walk(l.to))];
/** Everything readable in a diagram. */
const words = (root: DiagramNode) => walk(root).flatMap((n) => [text(n.title), ...n.rows.map(text), ...n.links.flatMap((l) => [text(l.label), l.note ?? ''])]).join(' | ');
/** Indented outline "node -label note-> node". */
const outline = (node: DiagramNode, depth = 0): string[] => [
  `${'  '.repeat(depth)}${[text(node.title), ...node.rows.map(text)].join(' / ')}`,
  ...node.links.flatMap((l) => [`${'  '.repeat(depth)} -${[text(l.label), l.note].filter(Boolean).join(' ')}`, ...outline(l.to, depth + 1)]),
];

describe('structured view', () => {
  const print = (lines: Line[], depth = 0): string[] => lines.flatMap((l) => [...(l.tokens ? [`${'  '.repeat(depth)}${text(l.tokens)}`] : []), ...print(l.children, depth + 1)]);

  it('puts every condition on its own indented line', () => {
    const target = linksOf('Nested').find((l) => l.target.t === 'some')!.target;
    expect(print(structureOf(model, target))).toEqual([
      'hasPart some',
      '  B',
      '  and hasKind value Energy',
      '  and index value 7',
      '  and hasPart only',
      '    C',
      '    or not D',
    ]);
  });

  it('keeps a list inside a list as its own group', () => {
    const named = (n: string) => ({ t: 'named' as const, iri: NS + n });
    const lines = structureOf(model, { t: 'or', ops: [{ t: 'and', ops: [named('A'), named('B')] }, named('C')] });
    expect(print(lines)).toEqual(['(A and B)', 'or C']);
  });
});

describe('diagram views', () => {
  it.each(STYLES)('%s: loses no name, restriction, or logical word', (style) => {
    const nested = words(diagram('Nested', style));
    // Whole words, so that e.g. "C" is not found in "SubClassOf".
    expect(nested.split(/[^A-Za-z\d]+/)).toEqual(expect.arrayContaining(['Nested', 'A', 'B', 'C', 'D', 'Energy', '7', 'hasPart', 'hasKind', 'index', 'or', 'not']));
    expect(nested).toMatch(/some|exists/);
    expect(nested).toMatch(/only|all\b|forall/);
    const counted = words(diagram('Counted', style));
    for (const part of ['2', '5', 'D', 'Energy', '≥ 3']) expect(counted).toContain(part);
    expect(counted).toMatch(/self/i);
    // The inverse is never shown as the plain property.
    if (style === 'graphol') expect(walk(diagram('Counted', style)).some((n) => n.shape === 'blackSquare')).toBe(true);
    else expect(counted).toContain('inverse (');
  });

  it('UML: values are attributes, restrictions hang on the class they belong to', () => {
    expect(outline(diagram('Nested', 'uml'))).toEqual([
      'Nested', ' -SubClassOf', '  A', ' -hasPart {some}', '  B / hasKind = Energy / index = 7', '   -hasPart {only}', '    «or»', '     -', '      C', '     -', '      «not»', '       -', '        D',
    ]);
  });

  it('keeps "equivalent" apart from "sub class of"', () => {
    for (const style of STYLES) {
      const [link, ...more] = diagram('Counted', style).links;
      expect(more).toEqual([]);
      expect(link).toMatchObject({ start: 'arrow', end: 'arrow' });
    }
  });

  it('concept diagrams: a dot only where something must exist', () => {
    const targets = walk(diagram('Counted', 'concept')).flatMap((n) => n.links).filter((l) => l.to.shape === 'curve');
    const dot = (note: string) => targets.find((l) => l.note === note)!.to.dot;
    expect(dot('min 2')).toBe(true);
    expect(dot('some')).toBe(true);
    expect(dot('max 5')).toBe(false);
  });
});

describe('drawnAxioms', () => {
  it('draws the own axioms of a class with only a named super class, not those of other classes', () => {
    const items = axiomsFor(model, NS + 'A');
    expect(drawnAxioms(items.filter((a) => a.group === 'Super class of'))).toBeNull();
    const own = axiomsFor(model, NS + 'Nested').filter((a) => a.group === 'Sub class of');
    expect(drawnAxioms(own)!.links.map((l) => l.target.t)).toEqual(['named', 'some']);
    expect(outline(buildDiagram(model, linksOf('Plain'), 'uml'))).toEqual(['Plain', ' -SubClassOf', '  A']);
  });
});

describe('layout', () => {
  it.each(STYLES)('%s: shapes never overlap and stay inside the drawing', (style) => {
    for (const id of ['Nested', 'Counted']) {
      const { nodes, width, height } = layoutDiagram(diagram(id, style));
      nodes.forEach((a, i) => {
        expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= width && a.y + a.h <= height).toBe(true);
        for (const b of nodes.slice(i + 1)) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      });
    }
  });

  it('wraps long names at word and CamelCase breaks, keeping the link', () => {
    const lines = wrap([{ text: 'ElectronicGreensFunction', iri: 'x' }], 12);
    expect(lines).toEqual([[{ text: 'Electronic', iri: 'x' }], [{ text: 'Greens', iri: 'x' }], [{ text: 'Function', iri: 'x' }]]);
  });
});
