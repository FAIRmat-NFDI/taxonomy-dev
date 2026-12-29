import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runView } from '@/api/rdf/runView.testing';
import { exampleNode, tourSteps, type TourView } from './steps';

const VIEWS = ['doc', 'graph'] as const;
const issuesText = (view: TourView, canWrite: boolean) => tourSteps(view, canWrite).find((s) => s.title === 'Issues')?.content;

describe('guided tour', () => {
  it.each(VIEWS)('%s: points every step at a different element', (view) => {
    const targets = tourSteps(view, false).map((s) => s.target);
    expect(new Set(targets).size).toBe(targets.length);
  });

  it.each(VIEWS)('%s: asks for a GitHub login only when the user cannot write issues', (view) => {
    expect(issuesText(view, false)).toContain('Login');
    expect(issuesText(view, true)).not.toContain('Login');
  });

  it('opens a tree row with a parent and children as the example (the view\'s tree query)', async () => {
    const { tree, facts } = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
    const id = exampleNode(tree)!;
    expect(facts(id)?.kind).toBe('Class');
    expect(tree.some((r) => r.item === id && r.parent && r.parent !== id)).toBe(true);
    expect(tree.some((r) => r.parent === id)).toBe(true);
    expect(exampleNode([])).toBeNull();
  });
});
