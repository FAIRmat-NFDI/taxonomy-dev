import { describe, expect, it } from 'vitest';
import type { ElementDefinition } from 'cytoscape';
import { forcePositions, pin, positionsOf, rest, restingForces, wake } from './graphLayout';

const node = (id: string): ElementDefinition => ({ group: 'nodes', data: { id, kind: 'class' } });
const sub = (child: string, parent: string): ElementDefinition => ({ group: 'edges', data: { id: `${child}>${parent}`, source: child, target: parent, relation: 'rdfs:subClassOf', up: true } });
const dist = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y);

describe('WebVOWL-style force positions', () => {
  // Two hubs (A, B) under a root R, each with six leaves.
  const leaves = (hub: string) => Array.from({ length: 6 }, (_, i) => `${hub}${i}`);
  const elements = [
    node('R'),
    node('A'),
    node('B'),
    sub('A', 'R'),
    sub('B', 'R'),
    ...['A', 'B'].flatMap((h) => leaves(h).flatMap((l) => [node(l), sub(l, h)])),
    node('lonely'),
  ];
  const p = forcePositions(elements);

  it('places every node, deterministically', () => {
    expect(Object.keys(p)).toHaveLength(16);
    expect(forcePositions(elements)).toEqual(p);
  });

  it('rings leaves closely around their own parent, away from the other group', () => {
    for (const hub of ['A', 'B']) {
      const other = hub === 'A' ? 'B' : 'A';
      for (const l of leaves(hub)) {
        expect(dist(p[l]!, p[hub]!)).toBeLessThan(90);
        expect(dist(p[l]!, p[hub]!)).toBeLessThan(dist(p[l]!, p[other]!));
      }
    }
  });

  it('keeps unlinked nodes near the rest (centre pull)', () => {
    expect(dist(p.lonely!, p.R!)).toBeLessThan(600);
  });

  describe('live forces while a node is dragged', () => {
    const drag = () => {
      const forces = restingForces(elements);
      const to = { x: p.A!.x + 400, y: p.A!.y };
      pin(forces, 'A', to.x, to.y);
      wake(forces, false);
      forces.simulation.tick(120);
      return { forces, to, after: positionsOf(forces) };
    };

    it('starts from the same resting positions as the static layout', () => {
      expect(positionsOf(restingForces(elements))).toEqual(p);
    });

    it('keeps the dragged node under the pointer and pulls its own leaves along', () => {
      const { to, after } = drag();
      expect(after.A).toEqual(to);
      for (const l of leaves('A')) {
        expect(dist(after[l]!, to)).toBeLessThan(90);
        expect(dist(after[l]!, p[l]!)).toBeGreaterThan(200);
      }
    });

    it('moves the other group much less than the dragged one', () => {
      const { after } = drag();
      const moved = (ids: string[]) => ids.reduce((s, id) => s + dist(after[id]!, p[id]!), 0) / ids.length;
      expect(moved(leaves('B'))).toBeLessThan(moved(leaves('A')) / 2);
    });

    it('lets the node go on release, and the forces cool down to rest', () => {
      const { forces } = drag();
      rest(forces, 'A');
      const node = forces.nodes.get('A')!;
      expect(node.fx).toBeNull();
      expect(node.fy).toBeNull();
      expect(forces.simulation.alphaTarget()).toBe(0);
      forces.simulation.tick(400);
      expect(forces.simulation.alpha()).toBeLessThan(forces.simulation.alphaMin());
    });

    it('ignores ids that are not in the graph', () => {
      const forces = restingForces(elements);
      expect(() => {
        pin(forces, 'missing', 1, 2);
        rest(forces, 'missing');
      }).not.toThrow();
    });
  });
});
