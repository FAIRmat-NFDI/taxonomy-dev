import type { NodeKind, OntologyGraph } from '@/api';

/**
 * Node kinds the legend starts with for a drawn graph: a view's "show" kinds it draws (none of them drawn, or no
 * "show": every kind it draws). The base → its own; a preset adding to the base → the base's plus the kinds of its
 * own queries; a preset replacing the base → its own.
 */
export function legendStartKinds(o: { graph: OntologyGraph; base: OntologyGraph; baseShow: readonly string[]; show: readonly string[]; addsToBase: boolean; ownKinds: NodeKind[] }): readonly NodeKind[] {
  const start = (g: OntologyGraph, show: readonly string[]) => {
    const drawn = [...new Set(g.nodes.map((n) => n.kind))];
    const shown = drawn.filter((k) => show.includes(k));
    return shown.length ? shown : drawn;
  };
  const baseKinds = start(o.base, o.baseShow);
  if (o.graph === o.base) return baseKinds;
  return o.addsToBase ? [...new Set([...baseKinds, ...o.ownKinds])] : start(o.graph, o.show);
}
