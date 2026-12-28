import { describe, expect, it } from 'vitest';
import { legendOverrides, MAX_STYLE_RULES, parseGraphStyle, withExtraStyle } from './presetStyle';

const parse = (rules: unknown) => parseGraphStyle(JSON.stringify(rules));

describe('parseGraphStyle: an organisation style sheet, filtered', () => {
  it('keeps allowed visual properties, data() mappers and node / edge selectors', () => {
    const { style, warnings } = parse([
      { selector: "edge[predicate = 'https://example.org/hasPart']", style: { 'line-color': '#f00', 'line-style': 'dashed', width: 3 } },
      { selector: "node[types *= 'Instrument'], node[kind = 'individual']", style: { label: 'data(label)', shape: 'star' } },
    ]);
    expect(warnings).toEqual([]);
    expect(style.rules).toHaveLength(2);
    expect(style.rules[1]!.style).toEqual({ label: 'data(label)', shape: 'star' });
  });

  it('drops images, URLs, unknown properties and non-graph selectors', () => {
    const { style, warnings } = parse([
      { selector: 'node', style: { 'background-image': 'x.png', 'background-color': 'url(https://evil.example/a)', color: 'red', 'events': 'no' } },
      { selector: 'core', style: { 'selection-box-color': 'red' } },
      { selector: 'node, core', style: { color: 'red' } },
      { selector: 'edge', style: 'red' },
      { selector: 'edge', style: { label: 'javascript:alert(1)' } },
    ]);
    expect(style.rules).toEqual([{ selector: 'node', style: { color: 'red' } }]);
    expect(warnings).toHaveLength(7);
  });

  it('must be a JSON array, and is capped', () => {
    expect(() => parseGraphStyle('{"selector":"node"}')).toThrow(/JSON array/);
    expect(() => parseGraphStyle('nope')).toThrow();
    const many = Array.from({ length: MAX_STYLE_RULES + 5 }, () => ({ selector: 'node', style: { color: 'red' } }));
    const { style, warnings } = parse(many);
    expect(style.rules).toHaveLength(MAX_STYLE_RULES);
    expect(warnings[0]).toMatch(/first 200/);
  });
});

describe('legendOverrides', () => {
  it('only rules for exactly one kind or relation change a legend glyph; mappers do not', () => {
    const legend = legendOverrides([
      { selector: "node[kind = 'class']", style: { 'background-color': '#0a0', shape: 'diamond' } },
      { selector: 'node[kind="restriction"]', style: { 'background-color': 'mapData(x, 0, 1, red, blue)' } },
      { selector: "edge[relation = 'subClassOf']", style: { 'line-color': '#00f', 'line-style': 'dotted' } },
      { selector: "node[kind = 'class'][?external]", style: { 'background-color': '#fff' } },
    ]);
    expect(legend).toEqual({ nodes: { class: { color: '#0a0', shape: 'diamond' }, restriction: {} }, edges: { subClassOf: { color: '#00f', line: 'dotted' } } });
  });
});

describe('withExtraStyle', () => {
  it('puts the organisation rules on top and repeats the state rules after them', () => {
    const sheet = [{ selector: 'node' }, { selector: 'node:selected' }, { selector: 'node.focus' }, { selector: 'edge' }];
    const extra = [{ selector: 'node', style: { 'border-color': 'red' } }];
    expect(withExtraStyle(sheet, []).map((r) => r.selector)).toEqual(['node', 'node:selected', 'node.focus', 'edge']);
    expect(withExtraStyle(sheet, extra).map((r) => r.selector)).toEqual(['node', 'node:selected', 'node.focus', 'edge', 'node', 'node:selected', 'node.focus']);
  });
});
