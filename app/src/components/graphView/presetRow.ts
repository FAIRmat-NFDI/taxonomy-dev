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
