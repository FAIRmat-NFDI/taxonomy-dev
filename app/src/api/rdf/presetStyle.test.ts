import { describe, expect, it } from 'vitest';
import { legendOverrides, MAX_STYLE_RULES, parseGraphStyle, withExtraStyle, type GraphStyleRule } from './presetStyle';

describe('parseGraphStyle: a style sheet (CSS syntax), filtered', () => {
  it('keeps allowed visual properties, data() mappers and node / edge selectors; comments and quotes are fine', () => {
    const { style, warnings } = parseGraphStyle(`
      /* links named by their predicate IRI */
      edge[predicate = "https://example.org/hasPart"] { line-color: #f00; line-style: dashed; width: 3 }
      node[types *= 'Instrument'], node[kind = 'individual'] { label: data(label); shape: "star"; }`);
    expect(warnings).toEqual([]);
    expect(style.rules).toEqual([
      { selector: 'edge[predicate = "https://example.org/hasPart"]', style: { 'line-color': '#f00', 'line-style': 'dashed', width: '3' } },
      { selector: "node[types *= 'Instrument'], node[kind = 'individual']", style: { label: 'data(label)', shape: 'star' } },
    ]);
  });

  it('drops images, URLs, unknown properties, non-graph selectors and at-rules', () => {
    const { style, warnings } = parseGraphStyle(`
      @import url("https://evil.example/x.css");
      @media screen { node { color: blue } }
      node { background-image: x.png; background-color: url(https://evil.example/a); color: red; events: no }
      core { selection-box-color: red }
      node, core { color: red }
      edge { label: "javascript:alert(1)" }
      trailing garbage`);
    expect(style.rules).toEqual([{ selector: 'node', style: { color: 'red' } }]);
    // Right-angled lines (a tree panel) are a look, so allowed.
    expect(parseGraphStyle('edge { curve-style: taxi; taxi-direction: horizontal; taxi-turn: 50%; target-label: data(label); target-text-offset: 60; text-rotation: none }').warnings).toEqual([]);
    expect(warnings.filter((w) => w.startsWith('at-rules'))).toHaveLength(2);
    expect(warnings).toContain('node: background-image not allowed');
    expect(warnings.some((w) => w.includes('trailing garbage'))).toBe(true);
  });

  it('a ";" or "}" inside quotes or data(…) does not end the rule; !important is ignored', () => {
    const { style } = parseGraphStyle(`node { label: "a; b } c"; color: red !important }`);
    expect(style.rules).toEqual([{ selector: 'node', style: { label: 'a; b } c', color: 'red' } }]);
  });

  it('is capped', () => {
    const { style, warnings } = parseGraphStyle(Array.from({ length: MAX_STYLE_RULES + 5 }, () => 'node { color: red }').join('\n'));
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
  it('puts the style/*.css rules on top and repeats the state rules after them', () => {
    const sheet = [{ selector: 'node' }, { selector: 'node:selected' }, { selector: 'node.focus' }, { selector: 'edge' }];
    const extra = [{ selector: 'node', style: { 'border-color': 'red' } }];
    expect(withExtraStyle(sheet, []).map((r) => r.selector)).toEqual(['node', 'node:selected', 'node.focus', 'edge']);
    expect(withExtraStyle(sheet, extra).map((r) => r.selector)).toEqual(['node', 'node:selected', 'node.focus', 'edge', 'node', 'node:selected', 'node.focus']);
  });

  it("a style sheet's own state rules come last, so it can restyle them (e.g. node.root in uml.css)", () => {
    const sheet = [{ selector: 'node' }, { selector: 'node.root' }];
    const extra: GraphStyleRule[] = [{ selector: 'node.root', style: { 'border-width': 1 } }, { selector: 'node', style: { 'border-color': 'red' } }];
    expect(withExtraStyle(sheet, extra).map((r) => r.selector)).toEqual(['node', 'node.root', 'node', 'node.root', 'node.root']);
    expect(withExtraStyle(sheet, extra).at(-1)).toBe(extra[0]);
  });

  it('keeps the gradient and text-wrap properties (a UML compartment line, two-line link text)', () => {
    const { style, warnings } = parseGraphStyle('node[boxSplit] { background-fill: linear-gradient; background-gradient-direction: to-bottom; background-gradient-stop-colors: #FFF #FFF #000 #000 #FFF #FFF; } edge { text-wrap: wrap; }');
    expect(warnings).toEqual([]);
    expect(style.rules.map((r) => Object.keys(r.style).length)).toEqual([3, 1]);
  });
});
