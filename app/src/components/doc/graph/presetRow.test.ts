import { describe, expect, it } from 'vitest';
import type { OntologyGraph } from '@/api';
import { legendStartKinds } from './presetRow';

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
