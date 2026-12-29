import type { NodeKind, OntologyGraph } from '@/api';
import { DEFAULT_KINDS } from './graphFilter';

/** A chip of the preset row (a preset; none selected = the OWL graph). */
export interface PresetChip {
  id: string;
  title: string;
  description: string;
  shown: boolean;
}

/**
 * Chips in the row: those in the default view, plus the selected one; the rest only when expanded
 * (`more` = how many the "+" chip holds). `toggle`: show the "+N" / "Fewer" chip.
 */
export function visibleChips(chips: PresetChip[], selected: string | null, expanded: boolean): { visible: PresetChip[]; more: number; toggle: boolean } {
  const visible = chips.filter((c) => expanded || c.shown || c.id === selected);
  const more = chips.length - chips.filter((c) => c.shown || c.id === selected).length;
  return { visible, more, toggle: expanded || more > 0 };
}

/**
 * Node kinds the legend starts with for a drawn graph: a base that draws classes → classes (the rest on demand);
 * any other base → every kind it draws; a preset adding to the base → the base's start kinds plus the kinds of its
 * own queries; a preset replacing the base → every kind it draws.
 */
export function legendStartKinds(o: { graph: OntologyGraph; base: OntologyGraph; addsToBase: boolean; ownKinds: NodeKind[] }): readonly NodeKind[] {
  const kinds = (g: OntologyGraph) => g.nodes.map((n) => n.kind);
  const baseKinds = kinds(o.base).some((k) => DEFAULT_KINDS.includes(k)) ? DEFAULT_KINDS : kinds(o.base);
  if (o.graph === o.base) return baseKinds;
  return o.addsToBase ? [...baseKinds, ...o.ownKinds] : kinds(o.graph);
}
