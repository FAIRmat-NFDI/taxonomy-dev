import { describe, expect, it } from 'vitest';
import { expandedSize, fittedLabel, nodeSize, textBox, withFittedLabels } from './nodeLabel';

describe('labels inside nodes', () => {
  it('shortens long labels more in narrow shapes', () => {
    const long = 'hasComponentQuantityKind';
    const inClass = fittedLabel('class', long);
    const inProperty = fittedLabel('objectProperty', long);
    const inIndividual = fittedLabel('individual', long);
    expect(inClass.endsWith('…')).toBe(true);
    expect(inProperty.length).toBeLessThan(inClass.length);
    expect(inIndividual.length).toBeLessThanOrEqual(inProperty.length);
    expect(fittedLabel('class', 'Vector')).toBe('Vector');
  });

  it('gives triangles a lower text box and larger nodes', () => {
    expect(nodeSize('individual')).toBeGreaterThan(nodeSize('class'));
    expect(textBox('individual', 46).marginY).toBeGreaterThan(0);
    expect(textBox('individual', 46).maxWidth).toBeLessThan(textBox('class', 46).maxWidth);
  });

  it('grows a selected node more for long labels and narrow shapes', () => {
    expect(expandedSize('class', 'ThermalExpansionCoefficient')).toBeGreaterThan(expandedSize('class', 'Time'));
    expect(expandedSize('individual', 'ThermalExpansionCoefficient')).toBeGreaterThan(expandedSize('class', 'ThermalExpansionCoefficient'));
  });

  // The canvas labels read `data(fitted)` (a function label is re-measured on every move of the live forces).
  it('stores each node’s shortened label as data, leaves edges and the full label alone', () => {
    const long = 'hasComponentQuantityKind';
    const [node, edge] = withFittedLabels([
      { group: 'nodes', data: { id: 'n', kind: 'objectProperty', label: long } },
      { group: 'edges', data: { id: 'e', source: 'n', target: 'n', label: 'x' } },
    ]);
    expect(node!.data.fitted).toBe(fittedLabel('objectProperty', long));
    expect(node!.data.label).toBe(long);
    expect(edge!.data.fitted).toBeUndefined();
  });
});
