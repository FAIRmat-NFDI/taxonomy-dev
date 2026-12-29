import { isBlankId, type HrtRow, type NodeValue } from '@/api';

export interface DetailGroup {
  /** ?r of its rows. */
  predicate: string;
  /** The rows' ?label, else ?r. */
  label: string;
  values: NodeValue[];
}

/** A row's ?t as a value: a literal (with its language), an anonymous node, or an IRI. */
export const valueOf = (row: HrtRow): NodeValue =>
  row.literal ? { type: 'literal', value: row.t!, ...(row.language ? { language: row.language } : {}) } : isBlankId(row.t!) ? { type: 'expression', id: row.t! } : { type: 'iri', iri: row.t! };

/** The details query's rows about one thing (h = the thing) as Overview rows: grouped by ?r, in row order. */
export function detailGroups(id: string, rows: HrtRow[]): DetailGroup[] {
  const groups = new Map<string, DetailGroup>();
  for (const row of rows) {
    if (row.h !== id || row.r === undefined || row.t === undefined) continue;
    const group = groups.get(row.r);
    if (group) group.values.push(valueOf(row));
    else groups.set(row.r, { predicate: row.r, label: row.label ?? row.r, values: [valueOf(row)] });
  }
  return [...groups.values()];
}
