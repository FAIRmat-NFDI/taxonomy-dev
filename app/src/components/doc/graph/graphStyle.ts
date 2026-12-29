import type { LinkKind, NodeKind } from '@/api';
import { fairmatColors, nomadColors } from '@/theme';

/**
 * The graph's look comes from the view files (presets/style/*.css: one rule per kind or relation). This file only
 * holds the shapes the canvas and the legend can draw and a neutral fallback.
 */
export type NodeShape =
  | 'ellipse'
  | 'diamond'
  | 'round-diamond'
  | 'tag'
  | 'round-triangle'
  | 'hexagon'
  | 'round-hexagon'
  | 'round-rectangle'
  | 'barrel'
  | 'round-octagon'
  | 'vee'
  | 'round-pentagon';

export interface NodeStyle {
  label: string;
  color: string;
  shape: NodeShape;
  /** Fill opacity (lighter = anonymous). */
  opacity?: number;
}

export interface EdgeStyle {
  label: string;
  color: string;
  line: 'solid' | 'dashed' | 'dotted';
  arrow: 'triangle' | 'vee' | 'square' | 'circle' | 'tee' | 'none';
  /** Hollow arrow head (UML-style generalisation). */
  hollow?: boolean;
  /** Arrow at both ends (symmetric relations). */
  both?: boolean;
  width?: number;
}

/** Glyph overrides from style/*.css (rules for one whole kind or relation, see presetStyle.ts). */
export type Glyph = { color?: string; shape?: string; line?: string };

/** Neutral colours for kinds style/*.css does not colour, by legend order. */
const PALETTE = [nomadColors.primary, fairmatColors.areaB, fairmatColors.areaE, nomadColors.camels, fairmatColors.areaC, fairmatColors.areaF, fairmatColors.areaD, nomadColors.oasis];
const SHAPES = new Set<string>(['ellipse', 'diamond', 'round-diamond', 'tag', 'round-triangle', 'hexagon', 'round-hexagon', 'round-rectangle', 'barrel', 'round-octagon', 'vee', 'round-pentagon']);

/**
 * The look of a node kind: what style/*.css says for it (`glyph`), else a neutral one by its legend order. The app
 * knows no vocabulary: only an untyped thing ("resource") has a look of its own.
 */
export function nodeStyle(kind: NodeKind, order = 0, glyph?: Glyph, name?: string): NodeStyle {
  if (kind === 'resource') return { label: 'Other resource', color: glyph?.color ?? '#9E9E9E', shape: (glyph?.shape && SHAPES.has(glyph.shape) ? glyph.shape : 'round-pentagon') as NodeShape };
  return {
    label: name ?? kind,
    color: glyph?.color ?? PALETTE[(Number.isFinite(order) ? Math.max(0, order) : 0) % PALETTE.length]!,
    shape: (glyph?.shape && SHAPES.has(glyph.shape) ? glyph.shape : 'round-rectangle') as NodeShape,
  };
}

/** The look of a link kind: what style/*.css says for it (`glyph`), else a neutral one. */
export function edgeStyle(relation: LinkKind, glyph?: Glyph, name?: string): EdgeStyle {
  const line = glyph?.line === 'dashed' || glyph?.line === 'dotted' ? glyph.line : 'solid';
  return { label: name ?? relation, color: glyph?.color ?? '#616161', line, arrow: 'triangle' };
}
