import { describe, expect, it } from 'vitest';
import type { OntologyGraph } from '@/api';
import { legendStartKinds, visibleChips, type PresetChip } from './presetRow';

const chip = (id: string, shown: boolean): PresetChip => ({ id, title: id, description: '', shown });
const chips = [chip('taxonomy', true), chip('nomad', true), chip('representation', false), chip('other', false)];
const ids = (r: { visible: PresetChip[] }) => r.visible.map((c) => c.id);

describe('visibleChips', () => {
  it('shows the default-view presets; the others sit behind "+"', () => {
    const r = visibleChips(chips, null, false);
    expect(ids(r)).toEqual(['taxonomy', 'nomad']);
    expect(r.more).toBe(2);
  });

  it('expanded: every preset, the "+" chip still counts the hidden ones (to collapse again)', () => {
    expect(ids(visibleChips(chips, null, true))).toEqual(['taxonomy', 'nomad', 'representation', 'other']);
  });

  it('a selected on-demand preset stays visible when collapsed', () => {
    const r = visibleChips(chips, 'representation', false);
    expect(ids(r)).toEqual(['taxonomy', 'nomad', 'representation']);
    expect(r.more).toBe(1);
  });

  it('expanded: the "Fewer" chip stays even when the selected preset was the last hidden one', () => {
    const only = [chip('taxonomy', true), chip('representation', false)];
    expect(visibleChips(only, 'representation', true).toggle).toBe(true);
    expect(visibleChips(only, 'representation', false)).toMatchObject({ more: 0, toggle: false });
  });
});

describe('legendStartKinds', () => {
  const g = (...kinds: string[]): OntologyGraph => ({ nodes: kinds.map((kind, i) => ({ id: `n${i}`, label: '', kind, external: false, types: '' })), edges: [] });
  const owl = g('owl:Class', 'owl:NamedIndividual', 'owl:Restriction');
  const nomad = g('owl:Class', 'owl:NamedIndividual', 'owl:Restriction');
  const skos = g('skos:Concept', 'skos:Concept');
  const show = ['owl:Class'];

  it('the base: its "show" kinds', () => {
    expect(legendStartKinds({ graph: owl, base: owl, baseShow: show, show: [], addsToBase: false, ownKinds: [] })).toEqual(['owl:Class']);
  });
  it('no "show", or none of its kinds drawn (e.g. a SKOS file): every kind it draws', () => {
    expect(legendStartKinds({ graph: skos, base: skos, baseShow: [], show: [], addsToBase: false, ownKinds: [] })).toEqual(['skos:Concept']);
    expect(legendStartKinds({ graph: skos, base: skos, baseShow: show, show: [], addsToBase: false, ownKinds: [] })).toEqual(['skos:Concept']);
  });
  it('a preset adding to the base: the base\'s plus its own kinds (not every kind of the merged graph)', () => {
    expect(legendStartKinds({ graph: nomad, base: owl, baseShow: show, show: [], addsToBase: true, ownKinds: ['owl:NamedIndividual'] })).toEqual(['owl:Class', 'owl:NamedIndividual']);
  });
  it('a preset replacing the base: its own "show", else every kind it draws', () => {
    expect(legendStartKinds({ graph: nomad, base: owl, baseShow: show, show: [], addsToBase: false, ownKinds: [] })).toEqual(['owl:Class', 'owl:NamedIndividual', 'owl:Restriction']);
    expect(legendStartKinds({ graph: nomad, base: owl, baseShow: show, show: ['owl:Restriction'], addsToBase: false, ownKinds: [] })).toEqual(['owl:Restriction']);
  });
});
