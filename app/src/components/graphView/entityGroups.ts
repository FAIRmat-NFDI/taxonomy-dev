import { compactIri, type OntologyGraph, type OntologyModel, type SelectRow } from '@/api';

export interface EntityChip {
  /** Entity IRI. */
  id: string;
  label: string;
  curie: string;
}

/** A titled group of chips (one per ?group of the chips query). */
export interface ChipGroupData {
  title: string;
  items: EntityChip[];
}

const byLabel = (a: EntityChip, b: EntityChip) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);

/**
 * The chips query's rows (SELECT ?item ?group ?label) as chip groups, in row order, each sorted by label. Names
 * come from ?label, else the view's graph. Things the file only references (external) are left out, and deprecated
 * ones when `hideDeprecated`.
 */
export function chipGroups(model: OntologyModel, rows: SelectRow[], graph: OntologyGraph, hideDeprecated = false): ChipGroupData[] {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const groups = new Map<string, Map<string, EntityChip>>();
  for (const { item, group = '', label } of rows) {
    if (!item || nodes.get(item)?.external || (hideDeprecated && model.entities[item]?.deprecated)) continue;
    const chips = groups.get(group) ?? new Map<string, EntityChip>();
    groups.set(group, chips);
    if (!chips.has(item)) chips.set(item, { id: item, label: label ?? nodes.get(item)?.label ?? compactIri(item, model.prefixes), curie: compactIri(item, model.prefixes) });
  }
  return [...groups].map(([title, chips]) => ({ title, items: [...chips.values()].sort(byLabel) }));
}

/** Case-insensitive match on label, CURIE or IRI in every group; an empty query keeps everything. */
export function filterChipGroups(groups: ChipGroupData[], query: string): ChipGroupData[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  const hit = (c: EntityChip) => c.label.toLowerCase().includes(q) || c.curie.toLowerCase().includes(q) || c.id.toLowerCase().includes(q);
  return groups.map((g) => ({ ...g, items: g.items.filter(hit) }));
}

export const chipCount = (groups: ChipGroupData[]) => groups.reduce((n, g) => n + g.items.length, 0);
