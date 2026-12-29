import { isBlankId, type HrtRow, type NodeValue, type OntologyModel } from '@/api';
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

/**
 * The relations query's rows for one thing as nested rows (h r t, in row order): its own rows (h = the thing) by
 * ?r, then the rows pointing to it (t = the thing) by ?r. An anonymous value opens with its own rows (h = it).
 * The file gives the line of each of the thing's own values.
 */
export function relationRows(model: OntologyModel, id: string, rows: HrtRow[]): RelationRow[] {
  const byHead = new Map<string, HrtRow[]>();
  for (const row of rows) if (row.r !== undefined && row.t !== undefined) byHead.set(row.h, [...(byHead.get(row.h) ?? []), row]);

  const value = (row: HrtRow, seen: Set<string>): RelationValue => {
    const t = row.t!;
    if (row.literal || !isBlankId(t) || seen.has(t) || !byHead.has(t)) return { kind: 'value', value: valueOf(row) };
    return { kind: 'blank', id: t, rows: group(byHead.get(t)!, (r) => value(r, new Set(seen).add(t))) };
  };

  function group(list: HrtRow[], val: (row: HrtRow) => RelationValue, incoming = false): RelationRow[] {
    const out = new Map<string, RelationRow>();
    for (const row of list) {
      const label = row.label ?? row.r!;
      const entry = out.get(row.r!) ?? { predicate: row.r!, label: incoming ? `← ${label}` : label, values: [], ...(incoming ? { incoming: true as const } : {}) };
      out.set(row.r!, entry);
      entry.values.push(val(row));
    }
    return [...out.values()];
  }

  const written = model.document.nodes[id]?.triples ?? [];
  const lineOf = (row: HrtRow) => written.find((s) => s.predicate === row.r && s.object === row.t)?.line;
  const own = byHead.get(id) ?? [];
  const pointing = rows.filter((row) => row.t === id && row.h !== id && row.r !== undefined);
  return [
    ...group(own, (row) => ({ ...value(row, new Set([id])), line: lineOf(row) })),
    ...group(pointing, (row) => ({ kind: 'value', value: { type: 'iri', iri: row.h } }), true),
  ];
}
