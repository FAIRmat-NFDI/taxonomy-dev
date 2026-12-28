import type { ReactElement, ReactNode } from 'react';
import { Chip, Stack, SvgIcon, Tooltip, Typography } from '@mui/material';
import type { ElementDefinition } from 'cytoscape';
import type { LegendOverrides, LinkKind, NodeKind } from '@/api';
import { countKinds, legendOrder, type GraphFilterControls } from './graphFilter';
import { EDGE_STYLES, edgeStyle, NODE_STYLES, nodeStyle, type EdgeStyle, type NodeShape } from './graphStyle';

/** Legend glyphs drawn with MUI SvgIcon, matching the Cytoscape node shapes. */
const SHAPE_PATH: Record<NodeShape, string> = {
  ellipse: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z',
  diamond: 'M12 3l9 9-9 9-9-9z',
  'round-diamond': 'M12 3.5l8.5 8.5-8.5 8.5L3.5 12z',
  tag: 'M3 6h12l6 6-6 6H3z',
  'round-triangle': 'M12 4l9 16H3z',
  hexagon: 'M7 4h10l5 8-5 8H7l-5-8z',
  'round-hexagon': 'M7.5 4.5h9l4.5 7.5-4.5 7.5h-9L3 12z',
  'round-rectangle': 'M5 7h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z',
  barrel: 'M5 6h14c2 3 2 9 0 12H5c-2-3-2-9 0-12z',
  'round-octagon': 'M8 3h8l5 5v8l-5 5H8l-5-5V8z',
  vee: 'M3 5l9 4 9-4-9 14z',
  'round-pentagon': 'M12 3.5l8.5 6.2-3.2 9.8H6.7L3.5 9.7z',
};

const DASH: Record<EdgeStyle['line'], string | undefined> = { solid: undefined, dashed: '4 2.5', dotted: '1.5 2' };

/** A shape the legend can draw (Cytoscape has more), else the default one. */
const shapeOf = (shape: string | undefined, fallback: NodeShape) => (shape && shape in SHAPE_PATH ? (shape as NodeShape) : fallback);

function NodeGlyph({ kind, order, override }: { kind: NodeKind; order?: number; override?: LegendOverrides['nodes'][string] }) {
  const style = nodeStyle(kind, order);
  return (
    <SvgIcon fontSize="small" sx={{ color: override?.color ?? style.color, opacity: style.opacity ?? 1 }}>
      <path d={SHAPE_PATH[shapeOf(override?.shape, style.shape)]} />
    </SvgIcon>
  );
}

function LinkGlyph({ relation, override }: { relation: LinkKind; override?: LegendOverrides['edges'][string] }) {
  const style = edgeStyle(relation);
  const line = override?.line && override.line in DASH ? (override.line as EdgeStyle['line']) : style.line;
  return (
    <SvgIcon fontSize="small" sx={{ color: override?.color ?? style.color }}>
      <line x1="2" y1="12" x2="22" y2="12" stroke="currentColor" strokeWidth={2.5} strokeDasharray={DASH[line]} fill="none" />
    </SvgIcon>
  );
}

interface GraphLegendProps {
  /** The view before filtering: every kind in it gets a chip. */
  elements: ElementDefinition[];
  /** With filter controls the chips are toggles; without, the legend is read-only. */
  controls?: GraphFilterControls;
  /** Optional first row (the /graph preset chips). */
  presets?: ReactNode;
  /** Glyphs restyled by the organisation's style sheet (graph-presets/style.json). */
  glyphs?: LegendOverrides;
}

/**
 * One legend for the current view: the OWL 2 node kinds and link kinds it contains, with counts.
 * Chips toggle what is drawn (filled = shown); at least one node kind — and one link kind — stays on.
 */
export function GraphLegend({ elements, controls, presets, glyphs }: GraphLegendProps) {
  const { kinds, relations, external, names } = countKinds(elements);
  const filter = controls?.filter;
  const kindOn = (k: NodeKind) => !filter || filter.kinds.has(k);
  const relationOn = (r: LinkKind) => !filter || !filter.hiddenRelations.has(r);
  const nodeKinds = legendOrder([...kinds.keys()], Object.keys(NODE_STYLES), (k) => names.get(`node:${k}`)?.order);
  const linkKinds = legendOrder([...relations.keys()], Object.keys(EDGE_STYLES), (r) => names.get(`edge:${r}`)?.order);
  const shownKinds = [...kinds.keys()].filter(kindOn).length;
  const shownRelations = [...relations.keys()].filter(relationOn).length;

  const chip = (key: string, on: boolean, last: boolean, icon: ReactElement, label: string, count: number, toggle?: () => void) => (
    <Tooltip key={key} describeChild title={toggle ? (on ? (last ? 'At least one stays shown' : `Hide ${label.toLowerCase()}`) : `Show ${label.toLowerCase()}`) : ''}>
      <Chip
        size="small"
        variant={on ? 'filled' : 'outlined'}
        icon={icon}
        label={`${label} (${count})`}
        onClick={toggle}
        aria-pressed={toggle ? on : undefined}
        sx={on ? undefined : { color: 'text.disabled', '& .MuiChip-icon': { opacity: 0.4 } }}
      />
    </Tooltip>
  );

  return (
    <Stack data-tour="graph-legend" direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 0.75, alignItems: 'center', px: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
      {presets}
      <Typography variant="subtitle2" sx={{ mr: 1 }}>
        Legend
      </Typography>
      {nodeKinds.map((k) => {
        const own = names.get(`node:${k}`);
        return chip(
          k,
          kindOn(k),
          kindOn(k) && shownKinds <= 1,
          <NodeGlyph kind={k} order={own?.order} override={glyphs?.nodes[k]} />,
          own?.name ?? nodeStyle(k).label,
          kinds.get(k)!,
          controls && (() => controls.toggleKind(k)),
        );
      })}
      {external && <Chip size="small" variant="outlined" label="Dashed outline: not defined in this file" />}
      {linkKinds.map((r) =>
          chip(
            r,
            relationOn(r),
            relationOn(r) && shownRelations <= 1,
            <LinkGlyph relation={r} override={glyphs?.edges[r]} />,
            names.get(`edge:${r}`)?.name ?? edgeStyle(r).label,
            relations.get(r)!,
            controls && (() => controls.toggleRelation(r, relations.keys())),
          ),
        )}
      <Typography variant="caption" color="text.secondary">
        {controls ? 'Click a chip to show or hide that kind · click a node or link for its full name · double-click a node to explore it.' : 'Click a node or link for its full name · double-click a node to explore it.'}
      </Typography>
    </Stack>
  );
}
