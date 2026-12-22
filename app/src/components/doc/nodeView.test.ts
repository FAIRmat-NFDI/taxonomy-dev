import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { materialize, parseTurtle } from '@/api';
import { describeNode } from './nodeView';

it('shows no file lines in the overview of any node', async () => {
  const model = materialize(await parseTurtle(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8')));
  const ids = [model.header!.iri, ...Object.keys({ ...model.entities, ...model.axioms, ...model.expressions })];
  const labels = new Set(ids.flatMap((id) => describeNode(model, id)!.sections.flatMap((s) => s.rows.map((r) => r.label))));
  expect(labels).toContain('Kind');
  expect(labels).not.toContain('Defined at');
});
