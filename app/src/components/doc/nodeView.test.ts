import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NodeFacts } from '@/api';
import { describeNode } from './nodeView';

const facts = (over: Partial<NodeFacts> = {}): NodeFacts => ({
  id: 'http://x.org/#A',
  label: 'A',
  kind: 'Class',
  blank: false,
  external: false,
  marks: [],
  spans: [{ start: 3, end: 5 }],
  incoming: [],
  ...over,
});

describe('no file line numbers on node pages (fix/hide-line-numbers, lost once in the core rewrite)', () => {
  it('the Overview of a named thing and of an anonymous one has no "Defined at" row, though the file has its lines', () => {
    for (const f of [facts(), facts({ id: '_:b1', blank: true, incoming: ['http://x.org/#A'] })]) {
      const labels = describeNode(f, (id) => id, null)!.sections.flatMap((s) => s.rows.map((r) => r.label));
      expect(labels).toContain('Kind');
      expect(labels).not.toContain('Defined at');
    }
  });

  it('only the Turtle view links to file lines (no line links in the Overview or the panels)', () => {
    const dir = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
    const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]));
    const users = files(dir)
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('LineLink.tsx') && readFileSync(f, 'utf8').includes('LineLink'))
      .map((f) => f.slice(dir.length).replace(/\\/g, '/'));
    expect(users).toEqual(['SourceView.tsx']);
  });
});
