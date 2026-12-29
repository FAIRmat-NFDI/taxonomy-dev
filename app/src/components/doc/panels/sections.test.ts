import { describe, expect, it } from 'vitest';
import type { ViewPanel } from '@/api';
import { opensPage, sectionsOf } from './panelProps';

const panel = (title: string, group?: string): ViewPanel => ({ title, as: 'rows', query: 'q', style: { rules: [], legend: { nodes: {}, edges: {} } }, layout: 'force', labels: 'short', ...(group ? { group } : {}) });

describe('panel sections', () => {
  it('a lone panel is its own section; the panels of a group are one section at the place of its first, in config order', () => {
    const sections = sectionsOf([panel('Relations', 'Axioms'), panel('Graph'), panel('UML', 'Axioms'), panel('Notes', 'Other'), panel('Graphol', 'Axioms')]);
    expect(sections.map((s) => s.map((p) => p.title))).toEqual([['Relations', 'UML', 'Graphol'], ['Graph'], ['Notes']]);
  });

  it("double-click in the view's graph opens the node's page; a diagram with its own draw query (Graphol) or UML centres itself", () => {
    const graph = { ...panel('Graph'), as: 'graph' as const, query: undefined };
    expect(opensPage(graph)).toBe(true);
    expect(opensPage({ ...graph, query: 'graphol.rq' })).toBe(false);
    expect(opensPage({ ...panel('UML'), as: 'uml' })).toBe(false);
  });
});
