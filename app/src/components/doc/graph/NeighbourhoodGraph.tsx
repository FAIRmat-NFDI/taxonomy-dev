import { useMemo, useState } from 'react';
import { Box, Dialog, DialogContent, DialogTitle, IconButton, Paper, Stack, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import { graphRootFor } from '@/api';
import { CloseIcon, FullscreenIcon } from '@/assets';
import { GraphCanvas } from './GraphCanvas';
import { GraphControls } from './GraphControls';
import { GraphLegend } from './GraphLegend';
import { filterElements, useGraphFilter } from './graphFilter';
import { useViewPanel } from '@/hooks/usePresets';
import { useSelectedNode } from '@/hooks/useOntology';
import { createGraphIndex, DEFAULT_DEPTH, MAX_NODES, neighbourhood, subgraphOf, type Direction } from './neighbourhood';
import { BackTo, PanelBadge, PanelHint } from '../panels/PanelHead';
import { PanelRows } from '../panels/RowsPanel';
import { opensPage, useCentre, type PanelProps } from '../panels/panelProps';
import { usePresetView } from './usePresetView';

/**
 * Graph block under the details / code view: the selected node and its neighbours up to N steps,
 * following inward, outward, or all edges. Opens in a large dialog for exploring.
 * Click a node to see its full name; double-click it to open that node (and its neighbourhood).
 * A "graph" panel: the neighbourhood in the selected view's graph.
 */
export default function NeighbourhoodGraph({ panel, model, text, source, nodeId, nameOf, heading }: PanelProps) {
  // Double-click: the view's graph opens that node's page; a panel with its own drawing (e.g. Graphol) centres itself
  // on it, and the page's own node stays.
  const [centre, setCentre] = useCentre(nodeId);
  const [, select] = useSelectedNode();
  const open = opensPage(panel) ? select : setCentre;
  // The node opened always stays (also when a filter hides it).
  // Legend chips filter by node / link kind (classes only at first); the centre node always stays.
  const legendFilter = useGraphFilter();
  const { graph, loading, chosen, presetRow, presetError, style } = usePresetView({
    model,
    text,
    version: `${source.branch}@${source.commit ?? ''}`,
    keep: centre,
    legendFilter,
    draw: panel.query,
  });
  // A panel with its own drawing has its own look (else the view's).
  const look = panel.query ? panel.style : style;
  const index = useMemo(() => createGraphIndex(graph), [graph]);
  const rootId = graphRootFor(model, graph, centre);

  const [direction, setDirection] = useState<Direction>('all');
  const [degree, setDegree] = useState(DEFAULT_DEPTH);
  const depth = Math.round(degree);
  const [fullScreen, setFullScreen] = useState(false);
  /** The dialog's canvas mounts only once the open transition has finished (final size known). */
  const [dialogReady, setDialogReady] = useState(false);
  const [edge, setEdge] = useState<string | null>(null);
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('sm'), { noSsr: true });

  // With a scope: only the things its query gives for the centre (e.g. its own axioms) and the links between them.
  const scope = useViewPanel(panel.scope, text, `${source.branch}@${source.commit ?? ''}`, centre);
  const view = useMemo(() => {
    if (!rootId) return null;
    if (!panel.scope) return neighbourhood(index, rootId, direction, depth);
    if (!scope.data) return null;
    const items = scope.data.flatMap((r) => (r.item ? [r.item] : []));
    // Items marked ?own write the drawn axioms (the entry and its expressions): only their links are drawn.
    const own = scope.data.flatMap((r) => (r.item && r.own === 'true' ? [r.item] : []));
    return { ...subgraphOf(index, [rootId, ...items], own.length ? new Set([rootId, ...own]) : undefined), maxDepth: 0, truncated: false };
  }, [index, rootId, direction, depth, panel.scope, scope.data]);
  const elements = useMemo(() => (view ? filterElements(view.elements, legendFilter.filter, [rootId]) : []), [view, legendFilter.filter, rootId]);
  // Not in the default graph: no block. Not in a chosen view's graph: say so, keep the Filters link to switch back.
  if (loading || (panel.scope && rootId && !view && !scope.error))
    return (
      <Paper sx={{ borderRadius: 2, p: 3 }}>
        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }} role="status">
          Drawing the graph…
        </Typography>
      </Paper>
    );
  if (!rootId && !chosen && !presetError) return null;
  const chipsOnly = presetRow && <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>{presetRow}</Box>;
  if (!rootId || !view)
    return (
      <Paper sx={{ borderRadius: 2, overflow: 'hidden' }}>
        {presetError}
        <Typography variant="body2" color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>
          This node is not part of the {chosen} graph.
        </Typography>
        {chipsOnly}
      </Paper>
    );
  const nodeCount = elements.filter((e) => e.group === 'nodes').length;
  const edgeCount = elements.length - nodeCount;

  const title = graph.nodes.find((n) => n.id === rootId)?.label ?? rootId;
  const controls = !panel.scope && <GraphControls direction={direction} onDirection={setDirection} degree={degree} maxDepth={view.maxDepth} onDegree={setDegree} />;
  const hidden = view.nodeCount - nodeCount;
  const summary =
    edge ?? `${nodeCount} nodes · ${edgeCount} links${hidden ? ` · ${hidden} hidden by the legend` : ''}${view.truncated ? ` · limited to ${MAX_NODES} nodes` : ''}`;
  const empty = view.nodeCount <= 1;

  return (
    <Paper sx={{ borderRadius: 2, overflow: 'hidden' }}>
      {presetError}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1, px: 2, py: 1, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ flexGrow: 1, minWidth: 120 }}>
          <Typography variant="subtitle2" component="h3">
            {heading?.title ?? panel.title}
            <PanelBadge panel={panel} />
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {summary}
          </Typography>
        </Box>
        <BackTo nodeId={nodeId} centre={centre} nameOf={nameOf} onBack={setCentre} />
        {heading?.menu}
        {controls}
        <Tooltip title="Full screen">
          <IconButton aria-label="Open graph full screen" onClick={() => setFullScreen(true)}>
            <FullscreenIcon />
          </IconButton>
        </Tooltip>
      </Stack>

      <PanelHint panel={panel} inset />
      {empty ? (
        <>
          <Typography variant="body2" color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>
            No {direction === 'in' ? 'inward' : direction === 'out' ? 'outward' : ''} links from this node.
          </Typography>
          {chipsOnly}
        </>
      ) : (
        <>
          {!fullScreen && <GraphCanvas elements={elements} rootId={rootId} onExpand={open} onEdge={setEdge} extraStyle={look.rules} layout={panel.layout} labels={panel.labels} height={360} />}
          <GraphLegend elements={view.elements} controls={legendFilter} presets={presetRow} glyphs={look.legend} />
        </>
      )}
      {panel.notes && (
        <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
          <PanelRows query={panel.notes} title={`${panel.title} notes`} model={model} text={text} source={source} nodeId={centre} />
        </Box>
      )}

      <Dialog
        open={fullScreen}
        onClose={() => setFullScreen(false)}
        fullWidth
        maxWidth="xl"
        fullScreen={isPhone}
        slotProps={{
          paper: { sx: { height: { sm: '90vh' } } },
          transition: { onEntered: () => setDialogReady(true), onExited: () => setDialogReady(false) },
        }}
      >
        <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h2" noWrap>
              {title}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {summary}
            </Typography>
          </Box>
          {controls}
          <IconButton aria-label="Close" onClick={() => setFullScreen(false)}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <Box sx={{ flexGrow: 1, minHeight: 0 }}>
            {dialogReady && !empty && <GraphCanvas elements={elements} rootId={rootId} onExpand={open} onEdge={setEdge} extraStyle={look.rules} layout={panel.layout} labels={panel.labels} height="100%" />}
          </Box>
          {!empty && <GraphLegend elements={view.elements} controls={legendFilter} presets={presetRow} glyphs={look.legend} />}
        </DialogContent>
      </Dialog>
    </Paper>
  );
}
