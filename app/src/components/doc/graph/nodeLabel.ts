import type { ElementDefinition } from 'cytoscape';
import type { NodeKind } from '@/api';
import { nodeStyle, type Glyph, type NodeShape } from './graphStyle';

/**
 * Fitting a label inside a node shape. Each shape has a usable text box: a share of the node size
 * (narrow for triangles and diamonds), a vertical offset (a triangle's room is in its lower half) and
 * a number of lines. Labels that do not fit are shortened; a selected node grows until the full label fits.
 */
interface TextBox {
  /** Usable width as a share of the node size. */
  width: number;
  /** Vertical offset of the text, as a share of the node size (+ = down). */
  dy: number;
  /** Lines that fit at the normal size. */
  lines: number;
}

const BOX: Record<NodeShape, TextBox> = {
  ellipse: { width: 0.72, dy: 0, lines: 3 },
  'round-octagon': { width: 0.72, dy: 0, lines: 3 },
  hexagon: { width: 0.68, dy: 0, lines: 3 },
  'round-hexagon': { width: 0.68, dy: 0, lines: 3 },
  'round-rectangle': { width: 0.82, dy: 0, lines: 2 },
  barrel: { width: 0.78, dy: 0, lines: 2 },
  tag: { width: 0.62, dy: 0, lines: 2 },
  diamond: { width: 0.54, dy: 0, lines: 2 },
  'round-diamond': { width: 0.54, dy: 0, lines: 2 },
  'round-triangle': { width: 0.5, dy: 0.16, lines: 2 },
  vee: { width: 0.44, dy: -0.18, lines: 2 },
  'round-pentagon': { width: 0.62, dy: 0.06, lines: 2 },
};

/** Node sizes (px): narrow shapes are drawn a little larger so their text box is usable. */
const BASE_SIZE = 38;
const NARROW_SIZE = 46;
const EXPRESSION_SIZE = 30;
const NARROW: ReadonlySet<NodeShape> = new Set(['diamond', 'round-diamond', 'round-triangle', 'vee']);

/** Font sizes (px) and the average width of one bold character, relative to the font size. */
export const LABEL_FONT = 7;
export const SELECTED_FONT = 10;
const CHAR_WIDTH = 0.6;
const LINE_HEIGHT = 1.15;

/** What the size depends on: the drawn shape, and whether it is an anonymous (blank) node, drawn smaller. */
export interface NodeLook {
  shape: string;
  blank?: boolean;
}

const boxOf = (look: NodeLook) => BOX[look.shape as NodeShape] ?? BOX['round-rectangle'];

export function nodeSize(look: NodeLook): number {
  if (look.blank) return EXPRESSION_SIZE;
  return NARROW.has(look.shape as NodeShape) ? NARROW_SIZE : BASE_SIZE;
}

/** Text box (width, offset) for a node with this look at size `size`. */
export function textBox(look: NodeLook, size: number) {
  const box = boxOf(look);
  return { maxWidth: Math.floor(size * box.width), marginY: Math.round(size * box.dy) };
}

/** The label as it fits in the small node: whole if it fits, else shortened with "…". */
export function fittedLabel(look: NodeLook, label: string): string {
  const size = nodeSize(look);
  const font = look.blank ? LABEL_FONT - 1 : LABEL_FONT;
  const perLine = Math.max(3, Math.floor((size * boxOf(look).width) / (font * CHAR_WIDTH)));
  const capacity = perLine * boxOf(look).lines;
  return label.length <= capacity ? label : `${label.slice(0, capacity - 1)}…`;
}

/** Size a selected node grows to so its whole label fits (wrapped) inside its shape. */
export function expandedSize(look: NodeLook, label: string): number {
  const box = boxOf(look);
  const char = SELECTED_FONT * CHAR_WIDTH;
  const line = SELECTED_FONT * LINE_HEIGHT;
  // Text area ≈ (width·s) × (usable height ≈ width·s): solve for s, with a little slack.
  const s = Math.sqrt((label.length * char * line) / (box.width * box.width)) * 1.2;
  return Math.round(Math.min(170, Math.max(nodeSize(look) + 12, s)));
}

/** Room around the name inside a whole-name box, per shape (a diamond's or an ellipse's corners hold no text). */
const WHOLE_ROOM: Partial<Record<string, { w: number; h: number }>> = {
  diamond: { w: 1.45, h: 28 },
  'round-diamond': { w: 1.45, h: 28 },
  ellipse: { w: 1.4, h: 24 },
  octagon: { w: 1.25, h: 24 },
  'round-octagon': { w: 1.25, h: 24 },
};

/** A named node's box for its whole name on one line (labels "whole", e.g. Graphol): boxText, boxWidth, … */
export function wholeBox(shape: string, label: string) {
  const room = WHOLE_ROOM[shape] ?? { w: 1, h: 20 };
  const text = label.length * LABEL_FONT * CHAR_WIDTH;
  return { boxText: label, boxWidth: Math.round(Math.max(30, text * room.w + 12)), boxHeight: room.h, boxFont: LABEL_FONT };
}

/**
 * The nodes' look as node data, read by the stylesheet: `shape` and `color` (style/*.css's rule for the kind, else a
 * neutral one) and the shortened label `fitted` (`data(fitted)`). Cytoscape caches data labels but re-runs style
 * functions, so a function label would be re-measured every time a node moves (live forces).
 */
export function withFittedLabels(elements: ElementDefinition[], glyphs: Record<string, Glyph> = {}, whole = false): ElementDefinition[] {
  return elements.map((e) => {
    if (e.group !== 'nodes') return e;
    const kind = e.data.kind as NodeKind;
    const style = nodeStyle(kind, e.data.kindOrder as number | undefined, glyphs[kind]);
    const look = { shape: style.shape, blank: !!e.data.blank };
    const label = String(e.data.label ?? '');
    // Whole names: named nodes only (an unnamed construct keeps its small shape from the style).
    const box = whole && !look.blank && !e.data.boxWidth ? wholeBox(style.shape, label) : {};
    return { ...e, data: { ...e.data, shape: style.shape, color: style.color, fitted: fittedLabel(look, label), ...box } };
  });
}
