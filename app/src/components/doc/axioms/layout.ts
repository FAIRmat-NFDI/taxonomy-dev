import type { Token } from '@/api';
import type { DiagramLink, DiagramNode } from './diagram';

/** Deterministic left-to-right tree layout: every subtree keeps its own horizontal band, so nothing overlaps. */
export const FONT = 12;
export const LINE = 15;
const CHAR = 6.7;
const ROW_GAP = 10;
/** Room for a line with a label above and a note below it. */
const MIN_BAND = 38;
const MARGIN = 8;

export interface PlacedNode {
  node: DiagramNode;
  x: number;
  y: number;
  w: number;
  h: number;
  title: Token[][];
  rows: Token[][];
}
export interface PlacedLink {
  link: DiagramLink;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** x of the vertical part. */
  bend: number;
  /** Centre of the label: between the bend and the shape. */
  labelX: number;
}
export interface Layout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  links: PlacedLink[];
}

const length = (tokens: Token[]) => tokens.reduce((n, t) => n + t.text.length, 0);

/** Breaks text at spaces and CamelCase humps; links stay links on every line. */
export function wrap(tokens: Token[], max: number): Token[][] {
  const lines: Token[][] = [[]];
  let used = 0;
  for (const token of tokens) {
    for (const piece of token.text.split(/(?<=\s)|(?<=[a-z\d])(?=[A-Z])/)) {
      if (used && used + piece.trimEnd().length > max) {
        lines.push([]);
        used = 0;
      }
      const line = lines.at(-1)!;
      const last = line.at(-1);
      if (last && last.iri === token.iri) line[line.length - 1] = { ...last, text: last.text + piece };
      else line.push({ ...token, text: piece });
      used += piece.length;
    }
  }
  return lines;
}

function measure(node: DiagramNode): Omit<PlacedNode, 'x' | 'y'> {
  const max = { circle: 14, curve: 20, diamond: 99 }[node.shape as string] ?? 26;
  const title = wrap(node.title, max);
  const rows = node.rows.flatMap((row) => wrap(row, 40));
  const tw = Math.max(...[...title, ...rows].map(length)) * CHAR;
  const th = (title.length + rows.length) * LINE;
  const size = (w: number, h: number) => ({ node, title, rows, w: Math.round(w), h: Math.round(h) });
  switch (node.shape) {
    case 'circle': {
      const d = Math.max(46, Math.hypot(tw, th) + 8);
      return size(d, d);
    }
    case 'ellipse':
      return size(tw * 1.25 + 20, th + 18);
    case 'diamond':
      return size(tw / 0.65 + 8, 44);
    case 'octagon':
    case 'hexagon':
      return size(tw + 34, th + 14);
    case 'curve':
      return size(Math.max(90, tw + 40), th + 40);
    case 'dot':
      return size(tw + 20, th + 10);
    default:
      return size(Math.max(26, tw + 18), th + (rows.length ? 18 : 12));
  }
}

/** Where lines meet a shape: its sides, or the dot inside a curve. */
function anchor(p: PlacedNode, side: 'in' | 'out') {
  if (p.node.shape === 'curve' && p.node.dot) return { x: p.x + p.w / 2 + (side === 'in' ? -5 : 5), y: dotY(p) };
  if (p.node.shape === 'dot') return { x: side === 'in' ? p.x : p.x + p.w, y: p.y + p.h / 2 };
  return { x: side === 'in' ? p.x : p.x + p.w, y: p.y + p.h / 2 };
}
export const dotY = (p: PlacedNode) => p.y + p.h - 16;

export function layoutDiagram(root: DiagramNode): Layout {
  const nodes: PlacedNode[] = [];
  const links: PlacedLink[] = [];
  const sizes = new Map<DiagramNode, Omit<PlacedNode, 'x' | 'y'>>();
  const bands = new Map<DiagramNode, number>();

  const band = (node: DiagramNode, labelled = false): number => {
    const size = measure(node);
    sizes.set(node, size);
    const below = node.links.reduce((sum, l) => sum + band(l.to, l.label.length > 0), 0) + ROW_GAP * Math.max(0, node.links.length - 1);
    const height = Math.max(labelled ? MIN_BAND : 0, size.h, below);
    bands.set(node, height);
    return height;
  };

  const place = (node: DiagramNode, x: number, top: number): PlacedNode => {
    const size = sizes.get(node)!;
    const height = bands.get(node)!;
    const labels = Math.max(0, ...node.links.map((l) => Math.max(length(l.label), l.note?.length ?? 0))) * CHAR;
    const childX = x + size.w + (labels ? labels + 48 : 44);
    const below = node.links.reduce((sum, l) => sum + bands.get(l.to)!, 0) + ROW_GAP * Math.max(0, node.links.length - 1);
    let y = top + (height - below) / 2;
    const children = node.links.map((l) => {
      const child = place(l.to, childX, y);
      y += bands.get(l.to)! + ROW_GAP;
      return child;
    });
    const mid = children.length ? (anchor(children[0]!, 'in').y + anchor(children.at(-1)!, 'in').y) / 2 : top + height / 2;
    const offset = anchor({ ...size, x: 0, y: 0 }, 'out').y;
    const placed: PlacedNode = { ...size, x, y: Math.min(Math.max(mid - offset, top), top + height - size.h) };
    nodes.push(placed);
    children.forEach((child, i) => links.push({ link: node.links[i]!, from: anchor(placed, 'out'), to: anchor(child, 'in'), bend: x + size.w + 18, labelX: (x + size.w + 18 + childX) / 2 }));
    return placed;
  };

  const height = band(root);
  place(root, MARGIN, MARGIN);
  return { nodes, links, width: Math.max(...nodes.map((n) => n.x + n.w)) + MARGIN, height: height + 2 * MARGIN };
}
