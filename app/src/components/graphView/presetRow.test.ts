import { describe, expect, it } from 'vitest';
import { OWL_CHIP, visibleChips, type PresetChip } from './presetRow';

const chip = (id: string, shown: boolean): PresetChip => ({ id, title: id, description: '', shown });
const chips = [OWL_CHIP, chip('taxonomy', true), chip('representation', false), chip('other', false)];
const ids = (r: { visible: PresetChip[] }) => r.visible.map((c) => c.id);

describe('visibleChips', () => {
  it('shows the default-view presets; the others sit behind "+"', () => {
    const r = visibleChips(chips, 'owl', false);
    expect(ids(r)).toEqual(['owl', 'taxonomy']);
    expect(r.more).toBe(2);
  });

  it('expanded: every preset, the "+" chip still counts the hidden ones (to collapse again)', () => {
    expect(ids(visibleChips(chips, 'owl', true))).toEqual(['owl', 'taxonomy', 'representation', 'other']);
  });

  it('a selected on-demand preset stays visible when collapsed', () => {
    const r = visibleChips(chips, 'representation', false);
    expect(ids(r)).toEqual(['owl', 'taxonomy', 'representation']);
    expect(r.more).toBe(1);
  });

  it('expanded: the "Fewer" chip stays even when the selected preset was the last hidden one', () => {
    const only = [OWL_CHIP, chip('representation', false)];
    expect(visibleChips(only, 'representation', true).toggle).toBe(true);
    expect(visibleChips(only, 'representation', false)).toMatchObject({ more: 0, toggle: false });
  });
});
