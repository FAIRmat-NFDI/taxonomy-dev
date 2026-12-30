import type { OntologyGraph, SelectRow } from '@/api';

export interface EntityChip {
  /** Entity IRI. */
  id: string;
  label: string;
  /** Tooltip (default: the id). */
  hint?: string;
  /** Shown, but cannot be clicked (e.g. a filter the base does not take). */
  disabled?: boolean;
}

/** A titled group of chips (one per ?group of the chip rows). */
export interface ChipGroupData {
  title: string;
  items: EntityChip[];
}

const byLabel = (a: EntityChip, b: EntityChip) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);

/**
 * The chip rows (?item ?group ?label, derive.ts chipRows) as chip groups, in row order, each sorted by label. Names
 * come from ?label, else the view's graph. Things the file only references (external) are left out (the filters'
 * hidden ones are not in the rows).
 */
export function chipGroups(rows: SelectRow[], graph: OntologyGraph): ChipGroupData[] {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const groups = new Map<string, Map<string, EntityChip>>();
  for (const { item, group = '', label } of rows) {
    if (!item || nodes.get(item)?.external) continue;
    const chips = groups.get(group) ?? new Map<string, EntityChip>();
    groups.set(group, chips);
    if (!chips.has(item)) chips.set(item, { id: item, label: label ?? nodes.get(item)?.label ?? item });
  }
  return [...groups].map(([title, chips]) => ({ title, items: [...chips.values()].sort(byLabel) }));
}

/** Case-insensitive match on label, CURIE or IRI in every group; an empty query keeps everything. */
export function filterChipGroups(groups: ChipGroupData[], query: string): ChipGroupData[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  const hit = (c: EntityChip) => c.label.toLowerCase().includes(q) || c.id.toLowerCase().includes(q);
  return groups.map((g) => ({ ...g, items: g.items.filter(hit) }));
}

export const chipCount = (groups: ChipGroupData[]) => groups.reduce((n, g) => n + g.items.length, 0);
