import { isBlankId, type NodeValue, type SelectRow } from '@/api';

export interface DetailGroup {
  /** ?r of its rows. */
  predicate: string;
  /** The rows' ?label, else ?r. */
  label: string;
  values: NodeValue[];
}

/** A row's value: ?value is a literal (with ?lang), else ?t is a node (anonymous or an IRI); null = neither. */
export const valueOf = (row: SelectRow): NodeValue | null =>
  row.value !== undefined
    ? { type: 'literal', value: row.value, ...(row.lang ? { language: row.lang } : {}) }
    : row.t === undefined
      ? null
      : isBlankId(row.t)
        ? { type: 'expression', id: row.t }
        : { type: 'iri', iri: row.t };

/** The details query's rows about one thing (h = the thing) as Overview rows: grouped by ?r, in row order. */
export function detailGroups(id: string, rows: SelectRow[]): DetailGroup[] {
  const groups = new Map<string, DetailGroup>();
  for (const row of rows) {
    const value = valueOf(row);
    if (row.h !== id || row.r === undefined || !value) continue;
    const group = groups.get(row.r);
    if (group) group.values.push(value);
    else groups.set(row.r, { predicate: row.r, label: row.label ?? row.r, values: [value] });
  }
  return [...groups.values()];
}
