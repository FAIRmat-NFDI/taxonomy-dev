import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseGraphStyle } from './presetStyle';

/** The default looks follow their notation's specification (not an older prototype). */
const rule = (file: string, selector: string) =>
  parseGraphStyle(readFileSync(`src/api/presets/style/${file}`, 'utf8')).style.rules.find((r) => r.selector === selector)?.style ?? {};

describe('the default looks follow their specification', () => {
  it('UML: an association ends in an open arrowhead; a generalization in a hollow triangle, with no text', () => {
    expect(rule('uml.css', 'edge')['target-arrow-shape']).toBe('vee');
    expect(rule('uml.css', 'edge[?up]')).toMatchObject({ 'target-arrow-shape': 'triangle', 'target-arrow-fill': 'hollow', 'target-label': '' });
  });

  it('Graphol: a union ("or") is a blank hexagon (a solid one is a disjoint union)', () => {
    expect(rule('graphol.css', 'node[kind = "graphol:Union"]')).toMatchObject({ shape: 'hexagon', 'background-color': '#FFFFFF' });
  });

  it('Graphol: an attribute is a small circle with its name above it, also selected; no disjointness link style', () => {
    const sheet = readFileSync('src/api/presets/style/graphol.css', 'utf8');
    const circle = parseGraphStyle(sheet).style.rules.find((r) => r.selector.includes('graphol:Attribute"]:selected'))?.style;
    expect(circle).toMatchObject({ width: '18', height: '18', 'text-valign': 'top' });
    expect(sheet).not.toContain('graphol:Disjoint');
  });
});
