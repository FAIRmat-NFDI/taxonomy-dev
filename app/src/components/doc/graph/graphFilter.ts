import { useCallback, useMemo, useState } from 'react';
import type { ElementDefinition } from 'cytoscape';
import type { LinkKind, NodeKind } from '@/api';

/** Node kinds shown when a graph first loads. */
export const DEFAULT_KINDS: readonly NodeKind[] = ['class'];

export interface GraphFilter {
  /** Node kinds shown (at least one). */
  kinds: ReadonlySet<NodeKind>;
  /** Link kinds hidden (empty = all links shown). */
  hiddenRelations: ReadonlySet<LinkKind>;
}

/**
 * Keeps nodes of the shown kinds (plus `alwaysShow`, e.g. the centre or the selected node) and the
 * links of shown kinds whose both ends are kept.
 */
export function filterElements(elements: ElementDefinition[], filter: GraphFilter, alwaysShow: Array<string | null | undefined> = []): ElementDefinition[] {
  const forced = new Set(alwaysShow.filter((id): id is string => !!id));
  const kept = new Set<string>();
  for (const el of elements) {
    if (el.group === 'nodes' && (filter.kinds.has(el.data.kind as NodeKind) || forced.has(el.data.id as string))) kept.add(el.data.id as string);
  }
  return elements.filter((el) =>
    el.group === 'nodes'
      ? kept.has(el.data.id as string)
      : !filter.hiddenRelations.has(el.data.relation as LinkKind) && kept.has(el.data.source as string) && kept.has(el.data.target as string),
  );
}

/** Counts per node kind and link kind (for the legend chips). */
export function countKinds(elements: ElementDefinition[]) {
  const kinds = new Map<NodeKind, number>();
  const relations = new Map<LinkKind, number>();
  /** Legend name and order of a profile's kinds (carried by the elements; the OWL 2 kinds have their own). */
  const names = new Map<string, { name: string; order: number }>();
  let external = false;
  for (const el of elements) {
    if (el.group === 'nodes') {
      const kind = el.data.kind as NodeKind;
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      if (el.data.kindName) names.set(`node:${kind}`, { name: el.data.kindName as string, order: (el.data.kindOrder as number) ?? Infinity });
      external ||= !!el.data.external;
    } else {
      const relation = el.data.relation as LinkKind;
      relations.set(relation, (relations.get(relation) ?? 0) + 1);
      if (el.data.relationName) names.set(`edge:${relation}`, { name: el.data.relationName as string, order: (el.data.relationOrder as number) ?? Infinity });
    }
  }
  return { kinds, relations, external, names };
}

/** Legend order: the OWL 2 kinds in their fixed order, then a profile's kinds in its sh:order. */
export function legendOrder<K extends string>(present: K[], builtIn: string[], orderOf: (kind: K) => number | undefined): K[] {
  const own = present.filter((k) => !builtIn.includes(k)).sort((a, b) => (orderOf(a) ?? Infinity) - (orderOf(b) ?? Infinity));
  return [...(builtIn.filter((k) => present.includes(k as K)) as K[]), ...own];
}

/**
 * Legend filter state. Node kinds start as "classes only"; all links start shown. Toggling never
 * leaves nothing selected: the last shown node kind (or link kind, among `presentRelations`) stays on.
 */
export function useGraphFilter() {
  const [kinds, setKinds] = useState<ReadonlySet<NodeKind>>(() => new Set(DEFAULT_KINDS));
  const [hiddenRelations, setHiddenRelations] = useState<ReadonlySet<LinkKind>>(() => new Set());

  const toggleKind = useCallback((kind: NodeKind) => {
    setKinds((current) => {
      const next = new Set(current);
      if (next.has(kind)) {
        if (next.size === 1) return current;
        next.delete(kind);
      } else next.add(kind);
      return next;
    });
  }, []);

  const toggleRelation = useCallback((relation: LinkKind, presentRelations: Iterable<LinkKind>) => {
    setHiddenRelations((current) => {
      const next = new Set(current);
      if (next.has(relation)) next.delete(relation);
      else {
        const shown = [...presentRelations].filter((r) => !current.has(r));
        if (shown.length <= 1) return current;
        next.add(relation);
      }
      return next;
    });
  }, []);

  /** Starts over with these node kinds shown (at least one) and all links shown, e.g. for a new preset. */
  const showKinds = useCallback((shown: Iterable<NodeKind>) => {
    const next = new Set(shown);
    setKinds(next.size ? next : new Set(DEFAULT_KINDS));
    setHiddenRelations(new Set());
  }, []);

  // Stable object: a new one on every render would rebuild (and re-lay out) the graph each time.
  const filter = useMemo<GraphFilter>(() => ({ kinds, hiddenRelations }), [kinds, hiddenRelations]);
  return useMemo(() => ({ filter, toggleKind, toggleRelation, showKinds }), [filter, toggleKind, toggleRelation, showKinds]);
}

export type GraphFilterControls = ReturnType<typeof useGraphFilter>;
