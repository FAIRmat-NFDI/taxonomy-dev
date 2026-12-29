import { describe, expect, it } from 'vitest';
import { expandedSize, fittedLabel, nodeSize, textBox, wholeBox, withFittedLabels } from './nodeLabel';

const ellipse = { shape: 'ellipse' };
const diamond = { shape: 'diamond' };
const triangle = { shape: 'round-triangle' };

describe('whole names (labels "whole", Graphol)', () => {
  it('a named node is a one-line box as wide as its whole name; a diamond wider; an unnamed construct keeps its shape', () => {
    const short = wholeBox('rectangle', 'Scalar');
    const long = wholeBox('rectangle', 'HasRepresentation');
    expect(long).toMatchObject({ boxText: 'HasRepresentation', boxHeight: 20 });
    expect(long.boxWidth).toBeGreaterThan(short.boxWidth);
    expect(wholeBox('diamond', 'HasRepresentation').boxWidth).toBeGreaterThan(long.boxWidth);
    const nodes = withFittedLabels(
      [
        { group: 'nodes', data: { id: 'urn:x:HasRepresentation', label: 'HasRepresentation', kind: 'k' } },
        { group: 'nodes', data: { id: 'b1', label: 'exists', kind: 'k', blank: true } },
      ],
      {},
      true,
    );
    expect(nodes[0]?.data).toMatchObject({ boxText: 'HasRepresentation' });
    expect(nodes[1]?.data.boxWidth).toBeUndefined();
    expect(withFittedLabels([{ group: 'nodes', data: { id: 'a', label: 'HasRepresentation', kind: 'k' } }])[0]?.data.boxWidth).toBeUndefined();
  });
});

describe('labels inside nodes', () => {
  it('shortens long labels more in narrow shapes', () => {
    const long = 'hasComponentQuantityKind';
    const inClass = fittedLabel(ellipse, long);
    const inProperty = fittedLabel(diamond, long);
    const inIndividual = fittedLabel(triangle, long);
    expect(inClass.endsWith('…')).toBe(true);
    expect(inProperty.length).toBeLessThan(inClass.length);
    expect(inIndividual.length).toBeLessThanOrEqual(inProperty.length);
    expect(fittedLabel(ellipse, 'Vector')).toBe('Vector');
  });

  it('gives triangles a lower text box and larger nodes', () => {
    expect(nodeSize(triangle)).toBeGreaterThan(nodeSize(ellipse));
    expect(textBox(triangle, 46).marginY).toBeGreaterThan(0);
    expect(textBox(triangle, 46).maxWidth).toBeLessThan(textBox(ellipse, 46).maxWidth);
  });

  it('grows a selected node more for long labels and narrow shapes', () => {
    expect(expandedSize(ellipse, 'ThermalExpansionCoefficient')).toBeGreaterThan(expandedSize(ellipse, 'Time'));
    expect(expandedSize(triangle, 'ThermalExpansionCoefficient')).toBeGreaterThan(expandedSize(ellipse, 'ThermalExpansionCoefficient'));
  });

  it('blank nodes are drawn smaller', () => {
    expect(nodeSize({ shape: 'ellipse', blank: true })).toBeLessThan(nodeSize(ellipse));
  });

  // The canvas labels read `data(fitted)` (a function label is re-measured on every move of the live forces).
  it("stores each node's look (style/*.css's rule for its kind) and shortened label as data, leaves edges and the full label alone", () => {
    const long = 'hasComponentQuantityKind';
    const [node, edge, other] = withFittedLabels(
      [
        { group: 'nodes', data: { id: 'n', kind: 'owl:ObjectProperty', label: long } },
        { group: 'edges', data: { id: 'e', source: 'n', target: 'n', label: 'x' } },
        { group: 'nodes', data: { id: 'm', kind: 'skos:Concept', kindOrder: 0, label: 'm' } },
      ],
      { 'owl:ObjectProperty': { shape: 'diamond', color: '#2A4CDF' } },
    );
    expect(node!.data).toMatchObject({ shape: 'diamond', color: '#2A4CDF' });
    expect(other!.data.shape).toBe('round-rectangle'); // no rule: a neutral look
    expect(node!.data.fitted).toBe(fittedLabel(diamond, long));
    expect(node!.data.label).toBe(long);
    expect(edge!.data.fitted).toBeUndefined();
  });
});
