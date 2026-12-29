import { isBlankId, type NodeValue, type SelectRow } from '@/api';
import { valueOf } from './details';

/** One value of a row: a plain value (IRI or literal), or an anonymous thing with its own rows. */
export type RelationValue = { kind: 'value'; value: NodeValue; line?: number } | { kind: 'blank'; id: string; rows: RelationRow[]; line?: number };

export interface RelationRow {
  predicate: string;
  /** The rows' ?label, else ?r; "← …" for links that point to the thing. */
  label: string;
  incoming?: true;
  values: RelationValue[];
}

/** The same value of one row (a triple written twice comes as two rows, one per ?line). */
const sameValue = (a: SelectRow, b: SelectRow) => a.h === b.h && a.r === b.r && a.t === b.t && a.value === b.value && a.lang === b.lang;

/**
 * The relations query's rows for one thing as nested rows (h r t, in row order): its own rows (h = the thing) by
 * ?r, then the rows pointing to it (t = the thing) by ?r. An anonymous value opens with its own rows (h = it).
 * Each own value shows the first ?line the query found for it (where the file writes it).
 */
export function relationRows(id: string, rows: SelectRow[]): RelationRow[] {
  const unique: SelectRow[] = [];
  for (const row of rows) {
    if (!row.h || !row.r || (row.t === undefined && row.value === undefined)) continue;
    const seen = unique.find((u) => sameValue(u, row));
    if (!seen) unique.push({ ...row });
    else if (row.line && (!seen.line || Number(row.line) < Number(seen.line))) seen.line = row.line;
  }
  const byHead = new Map<string, SelectRow[]>();
  for (const row of unique) byHead.set(row.h!, [...(byHead.get(row.h!) ?? []), row]);

  const value = (row: SelectRow, seen: Set<string>): RelationValue => {
    const t = row.t;
    if (t === undefined || !isBlankId(t) || seen.has(t) || !byHead.has(t)) return { kind: 'value', value: valueOf(row)! };
    return { kind: 'blank', id: t, rows: group(byHead.get(t)!, (r) => value(r, new Set(seen).add(t))) };
  };

  function group(list: SelectRow[], val: (row: SelectRow) => RelationValue, incoming = false): RelationRow[] {
    const out = new Map<string, RelationRow>();
    for (const row of list) {
      const label = row.label ?? row.r!;
      const entry = out.get(row.r!) ?? { predicate: row.r!, label: incoming ? `← ${label}` : label, values: [], ...(incoming ? { incoming: true as const } : {}) };
      out.set(row.r!, entry);
      entry.values.push(val(row));
    }
    return [...out.values()];
  }

  const own = byHead.get(id) ?? [];
  const pointing = unique.filter((row) => row.t === id && row.h !== id);
  return [
    ...group(own, (row) => ({ ...value(row, new Set([id])), ...(row.line ? { line: Number(row.line) } : {}) })),
    ...group(pointing, (row) => ({ kind: 'value', value: { type: 'iri', iri: row.h! } }), true),
  ];
}
