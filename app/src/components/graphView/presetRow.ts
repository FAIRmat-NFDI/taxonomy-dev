/** A chip of the preset row: the built-in OWL graph or a preset. */
export interface PresetChip {
  id: string;
  title: string;
  description: string;
  shown: boolean;
}

/** Chip id of the built-in OWL 2 graph (drawn by code, not by a preset); always first and the default. */
export const OWL_PRESET = 'owl';
export const OWL_CHIP: PresetChip = { id: OWL_PRESET, title: 'OWL', description: 'Every OWL 2 construct of the ontology (built in).', shown: true };

/**
 * Chips in the row: those in the default view, plus the selected one; the rest only when expanded
 * (`more` = how many the "+" chip holds). `toggle`: show the "+N" / "Fewer" chip.
 */
export function visibleChips(chips: PresetChip[], selected: string, expanded: boolean): { visible: PresetChip[]; more: number; toggle: boolean } {
  const visible = chips.filter((c) => expanded || c.shown || c.id === selected);
  const more = chips.length - chips.filter((c) => c.shown || c.id === selected).length;
  return { visible, more, toggle: expanded || more > 0 };
}
