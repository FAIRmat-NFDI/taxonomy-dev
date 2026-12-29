import { describe, expect, it } from 'vitest';
import type { ViewPanel } from '@/api';
import { sectionsOf } from './panelProps';

const panel = (title: string, group?: string): ViewPanel => ({ title, as: 'rows', query: 'q', style: { rules: [], legend: { nodes: {}, edges: {} } }, layout: 'force', ...(group ? { group } : {}) });

describe('panel sections', () => {
  it('a lone panel is its own section; the panels of a group are one section at the place of its first, in config order', () => {
    const sections = sectionsOf([panel('Relations', 'Axioms'), panel('Graph'), panel('UML', 'Axioms'), panel('Notes', 'Other'), panel('Graphol', 'Axioms')]);
    expect(sections.map((s) => s.map((p) => p.title))).toEqual([['Relations', 'UML', 'Graphol'], ['Graph'], ['Notes']]);
  });
});
