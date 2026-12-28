import { useMemo, useState } from 'react';
import { Box, Dialog, DialogContent, DialogTitle, IconButton, Paper, Stack, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import { buildOntologyGraph, graphRootFor, withoutDeprecated, type LoadedSource, type OntologyModel } from '@/api';
import { CloseIcon, FullscreenIcon } from '@/assets';
import { GraphCanvas } from './GraphCanvas';
import { GraphControls } from './GraphControls';
import { GraphLegend } from './GraphLegend';
import { filterElements, useGraphFilter } from './graphFilter';
import { createGraphIndex, DEFAULT_DEPTH, MAX_NODES, neighbourhood, type Direction } from './neighbourhood';
import { usePresetView } from './usePresetView';
import { useShowDeprecated } from '@/hooks/useShowDeprecated';

interface NeighbourhoodGraphProps {
  model: OntologyModel;
  /** File text and source, for the graph presets (their rules query the file). */
  text: string | null;
  source: LoadedSource;
  /** Selected node (entity IRI or expression id). */
  nodeId: string;
  onSelect: (id: string) => void;
}

/**
 * Graph block under the details / code view: the selected node and its neighbours up to N steps,
 * following inward, outward, or all edges. Opens in a large dialog for exploring.
 * Click a node to see its full name; double-click it to open that node (and its neighbourhood).
 * A preset chip draws the neighbourhood in that preset's graph instead of the OWL graph.
 */
export default function NeighbourhoodGraph({ model, text, source, nodeId, onSelect }: NeighbourhoodGraphProps) {
  const [showDeprecated] = useShowDeprecated();
  const whole = useMemo(() => buildOntologyGraph(model), [model]);
  // A deprecated node opened directly keeps its own graph.
  const keep = model.entities[nodeId]?.deprecated ? nodeId : null;
  const owlGraph = useMemo(() => (showDeprecated ? whole : withoutDeprecated(model, whole, keep)), [model, whole, showDeprecated, keep]);
  // Legend chips filter by node / link kind (classes only at first); the centre node always stays.
  const legendFilter = useGraphFilter();
  const { graph, loading, preset, presetRow, presetError, style } = usePresetView({
    model,
    text,
    version: `${source.branch}@${source.commit ?? ''}`,
    base: owlGraph,
    showDeprecated,
    keep,
    legendFilter,
  });
  const index = useMemo(() => createGraphIndex(graph), [graph]);
  const rootId = graphRootFor(model, graph, nodeId);

  const [direction, setDirection] = useState<Direction>('all');
  const [degree, setDegree] = useState(DEFAULT_DEPTH);
  const depth = Math.round(degree);
  const [fullScreen, setFullScreen] = useState(false);
  /** The dialog's canvas mounts only once the open transition has finished (final size known). */
  const [dialogReady, setDialogReady] = useState(false);
  const [edge, setEdge] = useState<string | null>(null);
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('sm'), { noSsr: true });

  const view = useMemo(() => (rootId ? neighbourhood(index, rootId, direction, depth) : null), [index, rootId, direction, depth]);
  const elements = useMemo(() => (view ? filterElements(view.elements, legendFilter.filter, [rootId]) : []), [view, legendFilter.filter, rootId]);
  // Not in the base graph: no block. Not in the preset's graph: say so, keep the chips to switch back.
  if (loading)
    return (
      <Paper sx={{ borderRadius: 2, p: 3 }}>
        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }} role="status">
          Drawing the graph…
        </Typography>
      </Paper>
    );
  if (!rootId && !preset) return null;
  const chipsOnly = presetRow && <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>{presetRow}</Box>;
  if (!rootId || !view)
    return (
      <Paper sx={{ borderRadius: 2, overflow: 'hidden' }}>
        {presetError}
        <Typography variant="body2" color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>
          This node is not part of the {preset?.title} graph.
        </Typography>
        {chipsOnly}
      </Paper>
    );
  const nodeCount = elements.filter((e) => e.group === 'nodes').length;
  const edgeCount = elements.length - nodeCount;

  const title = graph.nodes.find((n) => n.id === rootId)?.label ?? rootId;
  const controls = <GraphControls direction={direction} onDirection={setDirection} degree={degree} maxDepth={view.maxDepth} onDegree={setDegree} />;
  const hidden = view.nodeCount - nodeCount;
  const summary =
    edge ?? `${nodeCount} nodes · ${edgeCount} links${hidden ? ` · ${hidden} hidden by the legend` : ''}${view.truncated ? ` · limited to ${MAX_NODES} nodes` : ''}`;
  const empty = view.nodeCount <= 1;

  return (
    <Paper sx={{ borderRadius: 2, overflow: 'hidden' }}>
      {presetError}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1, px: 2, py: 1, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ flexGrow: 1, minWidth: 120 }}>
          <Typography variant="subtitle2">Graph</Typography>
          <Typography variant="caption" color="text.secondary">
            {summary}
          </Typography>
        </Box>
        {controls}
        <Tooltip title="Full screen">
          <IconButton aria-label="Open graph full screen" onClick={() => setFullScreen(true)}>
            <FullscreenIcon />
          </IconButton>
        </Tooltip>
      </Stack>

      {empty ? (
        <>
          <Typography variant="body2" color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>
            No {direction === 'in' ? 'inward' : direction === 'out' ? 'outward' : ''} links from this node.
          </Typography>
          {chipsOnly}
        </>
      ) : (
        <>
          {!fullScreen && <GraphCanvas elements={elements} rootId={rootId} onExpand={onSelect} onEdge={setEdge} extraStyle={style.rules} height={360} />}
          <GraphLegend elements={view.elements} controls={legendFilter} presets={presetRow} glyphs={style.legend} />
        </>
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
            {dialogReady && !empty && <GraphCanvas elements={elements} rootId={rootId} onExpand={onSelect} onEdge={setEdge} extraStyle={style.rules} height="100%" />}
          </Box>
          {!empty && <GraphLegend elements={view.elements} controls={legendFilter} presets={presetRow} glyphs={style.legend} />}
        </DialogContent>
      </Dialog>
    </Paper>
  );
}
