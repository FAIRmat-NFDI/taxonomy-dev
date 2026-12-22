import { useMemo, useState, type KeyboardEvent } from 'react';
import { Box, Dialog, DialogContent, DialogTitle, IconButton, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import type { OntologyModel, Token } from '@/api';
import { CloseIcon, FullscreenIcon } from '@/assets';
import { useSelectedNode } from '@/hooks/useOntology';
import { entityColors, nomadColors } from '@/theme';
import { buildDiagram, type DiagramStyle, type LinkEnd, type Role } from './diagram';
import { dotY, FONT, layoutDiagram, LINE, type Layout, type PlacedLink, type PlacedNode } from './layout';
import { AXIOM_VIEWS, type AxiomLink } from './views';

/** Same colours as the tree and the graph. `text` is used for the property names on lines. */
const COLORS: Record<Role, { stroke: string; fill: string; text?: string }> = {
  class: { stroke: entityColors.class, fill: '#FFFFFF' },
  object: { stroke: entityColors.objectProperty, fill: nomadColors.backgroundPrimary, text: entityColors.objectProperty },
  data: { stroke: entityColors.datatypeProperty, fill: nomadColors.backgroundOasis, text: entityColors.datatypeProperty },
  individual: { stroke: entityColors.individual, fill: '#FFFFFF' },
  literal: { stroke: nomadColors.camels, fill: nomadColors.backgroundCamels },
  operator: { stroke: '#757575', fill: '#FFFFFF' },
};
const LINE_COLOR = '#757575';

/** One line of SVG text; names of the ontology are links, as in the text views. */
function SvgText({ tokens, x, y, anchor = 'middle', fill, underline }: { tokens: Token[]; x: number; y: number; anchor?: 'middle' | 'start'; fill?: string; underline?: boolean }) {
  const [, select] = useSelectedNode();
  return (
    <text x={x} y={y} textAnchor={anchor} dominantBaseline="central" fill={fill} textDecoration={underline ? 'underline' : undefined}>
      {tokens.map(({ text, iri }, i) =>
        iri ? (
          <a
            key={i}
            role="link"
            tabIndex={0}
            onClick={() => select(iri)}
            onKeyDown={(e: KeyboardEvent) => {
              if (e.key !== 'Enter') return;
              // Else the same key press also activates the button that gets the focus back when the dialog closes.
              e.preventDefault();
              e.currentTarget.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            }}
          >
            {text}
          </a>
        ) : (
          <tspan key={i}>{text}</tspan>
        ),
      )}
    </text>
  );
}

function ShapeOutline({ p }: { p: PlacedNode }) {
  const { x, y, w, h, node } = p;
  const { stroke, fill } = COLORS[node.role];
  const style = { stroke, fill, strokeWidth: 1.5 };
  const points = (...list: Array<[number, number]>) => list.map(([px, py]) => `${x + px},${y + py}`).join(' ');
  switch (node.shape) {
    case 'circle':
    case 'ellipse':
      return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...style} />;
    case 'diamond':
      return <polygon points={points([0, h / 2], [w / 2, 0], [w, h / 2], [w / 2, h])} {...style} />;
    case 'octagon':
      return <polygon points={points([8, 0], [w - 8, 0], [w, 8], [w, h - 8], [w - 8, h], [8, h], [0, h - 8], [0, 8])} {...style} />;
    case 'hexagon':
      return <polygon points={points([10, 0], [w - 10, 0], [w, h / 2], [w - 10, h], [10, h], [0, h / 2])} {...style} />;
    case 'curve':
      return (
        <>
          <rect x={x} y={y} width={w} height={h} rx={h / 2.2} {...style} />
          {node.dot && <circle cx={x + w / 2} cy={dotY(p)} r={4} fill={LINE_COLOR} />}
        </>
      );
    case 'dot':
      return <circle cx={x + 5} cy={y + h / 2} r={4} fill={stroke} />;
    case 'blackSquare':
      return <rect x={x} y={y} width={w} height={h} stroke="#333333" fill="#333333" />;
    default:
      return <rect x={x} y={y} width={w} height={h} rx={node.shape === 'rounded' ? 10 : 0} {...style} strokeDasharray={node.title.every((t) => !t.text) ? '4 3' : undefined} />;
  }
}

function NodeShape({ p }: { p: PlacedNode }) {
  const { x, y, w, h, node, title, rows } = p;
  const isDot = node.shape === 'dot';
  const attributes = rows.length > 0 && node.shape === 'box' && node.role === 'class';
  const textHeight = (title.length + rows.length) * LINE + (attributes ? 6 : 0);
  const top = (node.shape === 'curve' ? y + 8 : y + (h - textHeight) / 2) + LINE / 2;
  const line = (i: number) => top + i * LINE + (attributes && i >= title.length ? 6 : 0);
  const tx = isDot ? x + 14 : x + w / 2;
  const separator = line(title.length) - LINE / 2 - 3;
  return (
    <g>
      <ShapeOutline p={p} />
      {attributes && <line x1={x} x2={x + w} y1={separator} y2={separator} stroke={COLORS[node.role].stroke} />}
      {title.map((tokens, i) => (
        <SvgText key={i} tokens={tokens} x={tx} y={line(i)} anchor={isDot ? 'start' : 'middle'} underline={node.underline} fill={node.shape === 'blackSquare' ? '#FFFFFF' : undefined} />
      ))}
      {rows.map((tokens, i) => (
        <SvgText key={i} tokens={tokens} x={attributes ? x + 9 : tx} y={line(title.length + i)} anchor={attributes ? 'start' : 'middle'} />
      ))}
    </g>
  );
}

/** Line end at (x, y); `dir` 1 points right, -1 left. */
function End({ kind, x, y, dir }: { kind?: LinkEnd; x: number; y: number; dir: 1 | -1 }) {
  const at = (dx: number, dy: number) => `${x - dx * dir},${y + dy}`;
  if (kind === 'arrow') return <polygon points={`${at(0, 0)} ${at(8, -4)} ${at(8, 4)}`} fill={LINE_COLOR} />;
  if (kind === 'triangle') return <polygon points={`${at(0, 0)} ${at(10, -6)} ${at(10, 6)}`} fill="#FFFFFF" stroke={LINE_COLOR} />;
  if (kind === 'diamond') return <polygon points={`${at(0, 0)} ${at(5, -4)} ${at(10, 0)} ${at(5, 4)}`} fill="#FFFFFF" stroke={LINE_COLOR} />;
  return null;
}

function LinkLine({ link, from, to, bend, labelX: x }: PlacedLink) {
  return (
    <g>
      <path d={`M${from.x},${from.y} H${bend} V${to.y} H${to.x}`} fill="none" stroke={LINE_COLOR} strokeDasharray={link.dashed ? '5 3' : undefined} />
      <End kind={link.start} x={from.x} y={from.y} dir={-1} />
      <End kind={link.end} x={to.x} y={to.y} dir={1} />
      {link.label.length > 0 && <SvgText tokens={link.label} x={x} y={to.y - 10} fill={COLORS[link.role].text} />}
      {link.note && <SvgText tokens={[{ text: link.note }]} x={x} y={to.y + 11} />}
    </g>
  );
}

function DiagramSvg({ layout, description, minScale }: { layout: Layout; description: string; minScale: number }) {
  const theme = useTheme();
  const { width, height, nodes, links } = layout;
  return (
    <Box sx={{ overflowX: 'auto', '& a': { cursor: 'pointer', '&:hover, &:focus-visible': { textDecoration: 'underline' } } }}>
      <svg
        role="group"
        aria-label={description}
        viewBox={`0 0 ${width} ${height}`}
        style={{ display: 'block', width, maxWidth: '100%', minWidth: Math.round(width * minScale), height: 'auto', margin: 'auto' }}
        fontSize={FONT}
        fontFamily={theme.typography.fontFamily}
        fill={theme.palette.text.primary}
      >
        {nodes.map((p, i) => (
          <NodeShape key={i} p={p} />
        ))}
        {/* After the shapes: concept diagrams draw lines up to the dot inside a curve. */}
        {links.map((link, i) => (
          <LinkLine key={i} {...link} />
        ))}
      </svg>
    </Box>
  );
}

interface AxiomDiagramProps {
  model: OntologyModel;
  links: AxiomLink[];
  style: DiagramStyle;
  /** Heading of the large dialog. */
  title: string;
  /** The same axioms as text, for screen readers. */
  description: string;
}

/**
 * Axioms drawn in one of the diagram notations. Scales down a little to fit, wider ones scroll
 * sideways; opens in a large dialog (needed in the narrow /graph panel).
 */
export function AxiomDiagram({ model, links, style, title, description }: AxiomDiagramProps) {
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('sm'));
  const [large, setLarge] = useState(false);
  const layout = useMemo(() => layoutDiagram(buildDiagram(model, links, style)), [model, links, style]);
  return (
    <Box sx={{ bgcolor: 'background.paper', borderRadius: 1 }}>
      <Box sx={{ textAlign: 'right' }}>
        <Tooltip title="Open large">
          <IconButton size="small" aria-label="Open diagram large" onClick={() => setLarge(true)}>
            <FullscreenIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      <DiagramSvg layout={layout} description={description} minScale={0.85} />
      <Dialog open={large} onClose={() => setLarge(false)} fullWidth maxWidth="xl" fullScreen={isPhone}>
        <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h2">
              {title}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {AXIOM_VIEWS.find((v) => v.id === style)?.hint}
            </Typography>
          </Box>
          <IconButton aria-label="Close" onClick={() => setLarge(false)}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        {/* Following a name leaves the dialog. */}
        <DialogContent dividers onClick={(e) => (e.target as Element).closest('a') && setLarge(false)}>
          <DiagramSvg layout={layout} description={description} minScale={1} />
        </DialogContent>
      </Dialog>
    </Box>
  );
}
