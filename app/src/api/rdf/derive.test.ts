import { describe, expect, it } from 'vitest';
import { chipRows, namesOf, splitOutput, treeRows } from './derive';
import { DEFAULT_MAP, graphFromRows } from './graph';
import { loadFile } from './runView.testing';
import type { SelectRow } from './sparqlResult';

const TTL = `@prefix : <urn:x:> . :A :q 1 . :B :q 1 . :p :q 1 . :M :q 1 . :X :q 1 .`;
const ROWS: SelectRow[] = [
  { h: 'urn:x:M', label: 'Meta', group: 'Metadata', drawn: 'false' },
  { h: 'urn:x:A', label: 'A', kind: 'k:Class', kindName: 'Class' },
  { h: 'urn:x:B', label: 'B', kind: 'k:Class', kindName: 'Class' },
  { h: 'urn:x:B', r: 'urn:x:sub', t: 'urn:x:A', up: 'true' },
  { h: 'urn:x:B', r: 'urn:x:has', t: '_:b1' },
  { h: 'urn:x:B', r: 'urn:x:ref', t: 'urn:x:Ext' },
  { h: '_:b1', label: 'has some A', group: 'Expressions' },
  { h: 'urn:x:p', label: 'p', kind: 'k:Prop', kindName: 'Property' },
  { h: 'urn:x:p', drawn: 'false', group: 'Properties' },
  { h: 'urn:x:X', label: 'X', kind: 'k:Class', kindName: 'Class' },
  { h: 'urn:x:X', drawn: 'false' },
  { h: 'urn:x:X', drawn: 'false', group: 'Individuals' },
];

const derive = async () => {
  const { model } = await loadFile(TTL);
  const { drawn, listed } = splitOutput(ROWS, DEFAULT_MAP);
  const graph = graphFromRows(model, drawn, DEFAULT_MAP);
  const only = graphFromRows(model, listed, DEFAULT_MAP);
  return { graph, only, tree: treeRows(ROWS, DEFAULT_MAP, graph, only) };
};

describe('every global widget from one output (derive.ts)', () => {
  it('a thing whose rows all say ?drawn false is listed, not drawn', async () => {
    const { graph, only } = await derive();
    expect(only.nodes.map((n) => [n.id, n.label])).toEqual([['urn:x:M', 'Meta']]);
    expect(graph.nodes.map((n) => n.id)).not.toContain('urn:x:M');
    expect(graph.nodes.map((n) => n.id)).toContain('urn:x:p');
  });

  it('the tree: folders in the order of their first row, parents by up links, listing rows say where a thing goes', async () => {
    const { tree } = await derive();
    expect(tree.map((r) => [r.item, r.group ?? null, r.parent ?? null])).toEqual([
      ['urn:x:M', 'Metadata', null],
      ['urn:x:A', null, null],
      ['urn:x:B', null, 'urn:x:A'],
      ['_:b1', 'Expressions', null],
      ['urn:x:p', 'Properties', null],
      // Both a class (top level) and an individual: its listing rows place it twice.
      ['urn:x:X', null, null],
      ['urn:x:X', 'Individuals', null],
    ]);
    // Only linked to (no node row of its own): drawn, not listed.
    expect(tree.some((r) => r.item === 'urn:x:Ext')).toBe(false);
  });

  it('the chips: the named things drawn, by their first folder, else their kind; the names of drawn and listed things', async () => {
    const { graph, only, tree } = await derive();
    expect(chipRows(tree, graph)).toEqual([
      { item: 'urn:x:A', group: 'Class' },
      { item: 'urn:x:B', group: 'Class' },
      { item: 'urn:x:p', group: 'Properties' },
      { item: 'urn:x:X', group: 'Class' },
    ]);
    const { labels, kinds } = namesOf([graph, only]);
    expect([labels['urn:x:M'], labels['_:b1'], kinds['urn:x:p']]).toEqual(['Meta', 'has some A', 'Property']);
  });
});
