import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { materialize, parseTurtle } from '@/api';
import { exampleNode, tourSteps } from './steps';

const issuesText = (canWrite: boolean) => tourSteps(canWrite).find((s) => s.title === 'Issues')?.content;

describe('guided tour', () => {
  it('points every step at a different element', () => {
    const targets = tourSteps(false).map((s) => s.target);
    expect(new Set(targets).size).toBe(targets.length);
  });

  it('asks for a GitHub login only when the user cannot write issues', () => {
    expect(issuesText(false)).toContain('Login');
    expect(issuesText(true)).not.toContain('Login');
  });

  it('opens a class with parents and children as the example', async () => {
    const model = materialize(await parseTurtle(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8')));
    const entity = model.entities[exampleNode(model)!]!;
    expect(entity.kinds).toContain('class');
    expect(entity.parents.length).toBeGreaterThan(0);
    expect(entity.children.length).toBeGreaterThan(0);
  });
});
