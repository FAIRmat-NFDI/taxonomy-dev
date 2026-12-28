import { describe, expect, it } from 'vitest';
import type { ElementDefinition } from 'cytoscape';
import type { EdgeRelation, GraphNodeKind } from '@/api';
import { countKinds, filterElements, legendOrder } from './graphFilter';

const node = (id: string, kind: GraphNodeKind): ElementDefinition => ({ group: 'nodes', data: { id, kind } });
const edge = (source: string, target: string, relation: EdgeRelation): ElementDefinition => ({ group: 'edges', data: { id: `${source}-${target}`, source, target, relation } });

const elements = [
  node('A', 'class'),
  node('B', 'class'),
  node('p', 'objectProperty'),
  node('i', 'individual'),
  edge('A', 'B', 'subClassOf'),
  edge('p', 'A', 'domain'),
  edge('i', 'A', 'type'),
];
const ids = (els: ElementDefinition[]) => els.map((e) => e.data.id);

describe('graph legend filter', () => {
  it('classes only: class nodes and the links between them', () => {
    expect(ids(filterElements(elements, { kinds: new Set(['class']), hiddenRelations: new Set() }))).toEqual(['A', 'B', 'A-B']);
  });

  it('classes + object properties: adds those nodes and their links to classes', () => {
    expect(ids(filterElements(elements, { kinds: new Set(['class', 'objectProperty']), hiddenRelations: new Set() }))).toEqual(['A', 'B', 'p', 'A-B', 'p-A']);
  });

  it('hidden link kinds are dropped; forced nodes stay', () => {
    const f = { kinds: new Set<GraphNodeKind>(['class']), hiddenRelations: new Set<EdgeRelation>(['subClassOf']) };
    expect(ids(filterElements(elements, f, ['i']))).toEqual(['A', 'B', 'i', 'i-A']);
  });

  it('counts kinds and links', () => {
    const c = countKinds(elements);
    expect(c.kinds.get('class')).toBe(2);
    expect(c.relations.get('domain')).toBe(1);
  });
});

describe('legendOrder', () => {
  it('OWL 2 kinds in their fixed order (all of them, not only profile kinds), then profile kinds by sh:order', () => {
    const builtIn = ['class', 'objectProperty', 'resource'];
    const order: Record<string, number> = { concept: 2, scheme: 1 };
    expect(legendOrder(['resource', 'class'], builtIn, () => undefined)).toEqual(['class', 'resource']);
    expect(legendOrder(['concept', 'resource', 'scheme'], builtIn, (k) => order[k])).toEqual(['resource', 'scheme', 'concept']);
  });

  it('counts carry a profile kind its name and order', () => {
    const { names } = countKinds([{ group: 'nodes', data: { id: 'x', kind: 'concept', kindName: 'Concept', kindOrder: 2 } }]);
    expect(names.get('node:concept')).toEqual({ name: 'Concept', order: 2 });
  });
});
