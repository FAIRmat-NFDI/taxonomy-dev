import type { ElementDefinition } from 'cytoscape';
import { graphFromRows, type OntologyModel, type SelectRow } from '@/api';

/** More boxes than this are not readable in the panel: the rest are left out (the thing itself always stays). */
export const MAX_BOXES = 40;
const FONT = 8;
const CHAR_WIDTH = 0.6;
const LINE_HEIGHT = 1.3;
const PADDING = 10;
/** Longer lines wrap. */
const MAX_CHARS = 48;

/**
 * A UML class diagram from a uml panel's h r t rows: a box per thing, named by `nameOf`, with one line per attribute
 * row (?h and ?value, no ?t: "+ label: value", or "+ label" when ?value is empty); a link per row with ?t (?up =
 * generalization). A box the query names (?hname, ?tname: e.g. an unnamed class) takes that name. The box text and size
 * are node data (boxText, boxWidth, …: the canvas draws them); the panel's style sheet gives shape, colours and arrows.
 */
export function umlElements(model: OntologyModel, root: string, rows: SelectRow[], nameOf: (id: string) => string): ElementDefinition[] {
  const graph = graphFromRows(model, [{ h: root }, ...rows.filter((r) => r.h && r.r && r.t)]);
  const attributes = new Map<string, string[]>();
  const named = new Map<string, string>();
  for (const r of rows) {
    if (r.h && r.hname) named.set(r.h, r.hname);
    if (r.t && r.tname) named.set(r.t, r.tname);
  }
  for (const r of rows) {
    if (!r.h || r.t || r.value === undefined) continue;
    const line = r.value ? `${r.label ?? r.r}: ${r.value}` : (r.label ?? r.r ?? '');
    const lines = attributes.get(r.h) ?? attributes.set(r.h, []).get(r.h)!;
    if (!lines.includes(line)) lines.push(line);
  }
  const boxes = [graph.nodes.find((n) => n.id === root)!, ...graph.nodes.filter((n) => n.id !== root)].slice(0, MAX_BOXES);
  const kept = new Set(boxes.map((n) => n.id));
  return [
    ...boxes.map((n): ElementDefinition => {
      const name = named.get(n.id) ?? nameOf(n.id);
      const own = attributes.get(n.id) ?? [];
      const lines = [name, ...own.map((l) => `+ ${l}`)];
      const widest = Math.min(MAX_CHARS, Math.max(...lines.map((l) => l.length)));
      const width = Math.round(widest * FONT * CHAR_WIDTH + 2 * PADDING);
      const height = Math.round(lines.length * FONT * LINE_HEIGHT + 2 * PADDING);
      return {
        group: 'nodes',
        data: { ...n, label: name, boxText: lines.join('\n'), boxWidth: width, boxHeight: height, boxFont: FONT, radius: Math.max(width, height) / 2 },
      };
    }),
    ...graph.edges.filter((e) => kept.has(e.source) && kept.has(e.target)).map((e): ElementDefinition => ({ group: 'edges', data: { ...e } })),
  ];
}
