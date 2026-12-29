import { useEffect, useEffectEvent, useRef } from 'react';
import { Box, Divider, IconButton, Paper, Tooltip, useTheme, type Theme } from '@mui/material';
import cytoscape, { type ElementDefinition, type StylesheetJson } from 'cytoscape';
import { legendOverrides, withExtraStyle, type GraphStyleRule, type PanelLabels, type PanelLayout } from '@/api';
import { FitViewIcon, ZoomInIcon, ZoomOutIcon } from '@/assets';
import { useBusyTask } from '@/hooks/useBusy';
import { fontFamily } from '@/theme';
import { layoutOptions, pin, rest, restingForces, treePositions, wake } from './graphLayout';
import { expandedSize, LABEL_FONT, nodeSize, SELECTED_FONT, textBox, withFittedLabels } from './nodeLabel';


/** Above this many elements the layout takes long enough to show the busy overlay. */
const BUSY_THRESHOLD = 150;

/** Zoom factor per button press. */
const ZOOM_STEP = 1.3;
/** Small graphs are not blown up beyond this zoom when fitted. */
const FIT_MAX_ZOOM = 1.4;

/** Live forces: a node is redrawn only when it moved at least this far (model px) since its last drawn position. */
const MIN_MOVE = 0.5;

/** Zoom level used when centring on one node. */
const FOCUS_ZOOM = 1.2;

/** Highlights the focused node (if it is in the graph) and returns it. */
function markFocus(cy: cytoscape.Core, id: string | null): cytoscape.CollectionReturnValue | null {
  cy.nodes('.focus').removeClass('focus');
  const node = id ? cy.getElementById(id) : null;
  if (!node || node.empty()) return null;
  node.addClass('focus');
  cy.nodes(':selected').unselect();
  node.select();
  return node;
}

/** Marks `id` as focused and centres / zooms on it; false when it is not in the graph. */
function focusOn(cy: cytoscape.Core, id: string | null, animate: boolean): boolean {
  const node = markFocus(cy, id);
  if (!node) return false;
  const zoom = Math.max(cy.zoom(), FOCUS_ZOOM);
  if (animate) cy.animate({ center: { eles: node }, zoom }, { duration: 400 });
  else {
    cy.zoom(zoom);
    cy.center(node);
  }
  return true;
}

function fitView(cy: cytoscape.Core) {
  cy.fit(undefined, 24);
  if (cy.zoom() > FIT_MAX_ZOOM) {
    cy.zoom(FIT_MAX_ZOOM);
    cy.center();
  }
}

/** Readable text on the node colour (MUI's contrast helper); dark text on light, faded fills. */
/** The node's look, set as node data from style/*.css (see withFittedLabels): shape, colour, blank. */
const lookOf = (el: cytoscape.NodeSingular) => ({ shape: el.data('shape') as string, blank: !!el.data('blank') });

function textColor(theme: Theme, el: cytoscape.NodeSingular): string {
  if (el.data('external') || el.data('blank')) return theme.palette.text.primary;
  return theme.palette.getContrastText(el.data('color') as string);
}

/** Cytoscape cannot read CSS variables, so the stylesheet takes concrete values from the MUI theme. */
function stylesheet(theme: Theme): StylesheetJson {
  const { palette } = theme;
  return [
    // Labels sit inside the node, bold, wrapped within the shape's text box (narrow shapes get a smaller,
    // lower box); long names are shortened. A selected node grows to show its full name (see nodeLabel).
    {
      selector: 'node',
      style: {
        // Shortened once into the node's data (see withFittedLabels): Cytoscape caches data labels, not functions,
        // so moving nodes (live forces) does not re-measure the text.
        label: 'data(fitted)',
        'font-family': fontFamily,
        'font-size': (el: cytoscape.NodeSingular) => (nodeSize(lookOf(el)) < 34 ? LABEL_FONT - 1 : LABEL_FONT),
        'font-weight': 700,
        'line-height': 1.15,
        color: (el: cytoscape.NodeSingular) => textColor(theme, el),
        'text-valign': 'center',
        'text-halign': 'center',
        'text-wrap': 'wrap',
        'text-overflow-wrap': 'anywhere',
        'text-max-width': (el: cytoscape.NodeSingular) => `${textBox(lookOf(el), nodeSize(lookOf(el))).maxWidth}px`,
        'text-margin-y': (el: cytoscape.NodeSingular) => textBox(lookOf(el), nodeSize(lookOf(el))).marginY,
        width: (el: cytoscape.NodeSingular) => nodeSize(lookOf(el)),
        height: (el: cytoscape.NodeSingular) => nodeSize(lookOf(el)),
        shape: 'data(shape)',
        'background-color': 'data(color)',
        'background-opacity': 1,
        'border-width': 1,
        'border-color': palette.background.paper,
        // Growing / shrinking on (de)selection is animated.
        'transition-property': 'width, height, font-size, text-margin-y',
        'transition-duration': 180,
        'transition-timing-function': 'ease-out',
      },
    },
    { selector: 'node[?external]', style: { 'background-opacity': 0.3, 'border-width': 1.5, 'border-style': 'dashed', 'border-color': palette.text.secondary } },
    // Selected (clicked, or chosen elsewhere) and neighbourhood centre: full name, node grows to fit it.
    {
      selector: 'node:selected, node.root',
      style: {
        label: 'data(label)',
        width: (el: cytoscape.NodeSingular) => expandedSize(lookOf(el), el.data('label')),
        height: (el: cytoscape.NodeSingular) => expandedSize(lookOf(el), el.data('label')),
        'text-max-width': (el: cytoscape.NodeSingular) => `${textBox(lookOf(el), expandedSize(lookOf(el), el.data('label'))).maxWidth}px`,
        'text-margin-y': (el: cytoscape.NodeSingular) => textBox(lookOf(el), expandedSize(lookOf(el), el.data('label'))).marginY,
        'font-size': SELECTED_FONT,
        'z-index': 30,
      },
    },
    // A node that brings its own box (data boxWidth, boxHeight, boxFont, boxText; e.g. a UML class): its text whole,
    // left-aligned, also selected (the states keep it after style/*.css too, see withExtraStyle).
    {
      selector: 'node[boxWidth], node[boxWidth]:selected, node[boxWidth].root',
      style: {
        label: 'data(boxText)',
        width: 'data(boxWidth)',
        height: 'data(boxHeight)',
        'font-size': 'data(boxFont)',
        'font-weight': 400,
        'text-max-width': (el: cytoscape.NodeSingular) => `${el.data('boxWidth')}px`,
        'text-margin-y': 0,
        'text-justification': 'left',
      },
    },
    // A box with a compartment line (data boxSplit, % of its height; e.g. a UML class's name above its attributes):
    // where a style sheet's gradient (background-fill: linear-gradient, 6 stop colours) draws that line, 1.2 px thick.
    {
      selector: 'node[boxSplit]',
      style: {
        'background-gradient-stop-positions': (el: cytoscape.NodeSingular) => {
          const at = Number(el.data('boxSplit'));
          const end = at + (1.2 / Number(el.data('boxHeight'))) * 100;
          return `0 ${at} ${at} ${end} ${end} 100`;
        },
        // Cytoscape parses the list from text; its types only know arrays.
      } as unknown as cytoscape.Css.Node,
    },
    { selector: 'node.root', style: { 'border-width': 3, 'border-color': palette.text.primary } },
    // Focused node (selected elsewhere, e.g. a chip): primary ring.
    { selector: 'node.focus', style: { 'border-width': 4, 'border-color': palette.primary.main, 'z-index': 31 } },
    // Cytoscape's default selection overlay is replaced by the growth above.
    { selector: 'node:selected', style: { 'overlay-opacity': 0 } },
    { selector: 'node:active', style: { 'overlay-opacity': 0.08, 'overlay-color': palette.primary.main } },
    {
      selector: 'edge',
      style: {
        // Neutral links; style/*.css gives each relation its look (colour, line, arrows).
        width: 1.4,
        'curve-style': 'bezier',
        'line-color': '#616161',
        'target-arrow-shape': 'triangle',
        'target-arrow-color': '#616161',
        'arrow-scale': 0.9,
        opacity: 0.85,
        'font-family': fontFamily,
        'font-size': 10,
        color: palette.text.primary,
        'text-rotation': 'autorotate',
        'text-background-color': palette.background.paper,
        'text-background-opacity': 0.9,
        'text-background-padding': '2px',
      },
    },
    // The relation name is shown only for the selected edge.
    { selector: 'edge:selected', style: { label: 'data(label)', width: 3.5, opacity: 1, 'z-index': 10 } },
  ] as StylesheetJson;
}

const NO_RULES: GraphStyleRule[] = [];

/** The default look with style/*.css rules (presets/style/*.css) on top. */
const sheetFor = (theme: Theme, extra: GraphStyleRule[]) => withExtraStyle(stylesheet(theme) as { selector: string }[], extra) as StylesheetJson;


/**
 * Live d3 forces on the canvas: dragging a node (Cytoscape's own drag) pins it under the pointer and wakes
 * the forces, every d3 tick moves the other nodes, release lets it go. A plain tap does not wake them.
 * Returns the clean-up.
 */
function liveForces(cy: cytoscape.Core, forces: ReturnType<typeof restingForces>): () => void {
  const shown = new Map(cy.nodes().map((n) => [n.id(), n]));
  let dragged: string | null = null;
  forces.simulation.on('tick', () => {
    cy.batch(() => {
      for (const [id, n] of forces.nodes) {
        const node = shown.get(id);
        if (!node || id === dragged) continue;
        const at = node.position();
        // Far-away nodes barely move: skipping them keeps large graphs smooth.
        if (Math.abs((n.x ?? 0) - at.x) + Math.abs((n.y ?? 0) - at.y) < MIN_MOVE) continue;
        node.position({ x: n.x ?? 0, y: n.y ?? 0 });
      }
    });
  });
  cy.on('drag', 'node', (event) => {
    const { x, y } = event.target.position();
    pin(forces, event.target.id(), x, y);
    if (dragged === null) wake(forces);
    dragged = event.target.id();
  });
  cy.on('free', 'node', (event) => {
    const id: string = event.target.id();
    if (dragged !== id) return;
    rest(forces, id);
    dragged = null;
  });
  return () => forces.simulation.on('tick', null).stop();
}

interface GraphCanvasProps {
  elements: ElementDefinition[];
  /** Node drawn as the centre of a neighbourhood; none for a whole graph. */
  rootId: string | null;
  /** Node to centre and zoom to (animated, no new layout); clearing it fits the whole view again. */
  focusId?: string | null;
  /** Tapping a node selects it: it grows in place to show its full name (the camera does not move). */
  onSelect?: (id: string) => void;
  /** After a new layout: also centre and zoom on `focusId` (otherwise the focus is only marked and the view fitted). */
  zoomToFocusOnLayout?: boolean;
  /** Double-click / double-tap on a node. */
  onExpand?: (id: string) => void;
  /** Accessible name of the canvas. */
  label?: string;
  /** Selected edge as text ("a — label → b"), or null. */
  onEdge?: (description: string | null) => void;
  /** The rules from presets/style/*.css, on top of the default look. */
  extraStyle?: GraphStyleRule[];
  /** "tree": fixed left-to-right from the root (see treePositions), no live forces. */
  layout?: PanelLayout;
  /** "whole": each named node is a box sized to its whole name (see wholeBox); default: names shortened to fit. */
  labels?: PanelLabels;
  height: number | string;
}

/**
 * Cytoscape canvas (WebVOWL-style d3-force layout, see graphLayout; the forces stay live while a node is dragged).
 * Rebuilt when the elements change; pan / zoom / drag built in.
 * The layout runs after the container has been painted at its final size (dialogs, panes), and
 * the canvas stays hidden until it is done — no half-laid-out frame.
 */
export function GraphCanvas({
  elements,
  rootId,
  focusId = null,
  zoomToFocusOnLayout = false,
  onSelect,
  onExpand,
  onEdge,
  height,
  label = 'Neighbourhood graph',
  extraStyle = NO_RULES,
  layout: placement = 'force',
  labels = 'short',
}: GraphCanvasProps) {
  const container = useRef<HTMLDivElement>(null);
  /** Current Cytoscape instance, for the zoom buttons. */
  const instance = useRef<cytoscape.Core | null>(null);
  const theme = useTheme();
  const busy = useBusyTask();
  const select = useEffectEvent((id: string) => onSelect?.(id));
  /** Node just tapped on the canvas: when it comes back as the focus, the camera stays put. */
  const tapped = useRef<string | null>(null);
  const expand = useEffectEvent((id: string) => onExpand?.(id));
  /** Latest focus, read when a layout finishes (the focus may be set before the graph is ready). */
  const focusRef = useRef(focusId);
  const laidOut = useRef(false);
  const zoomOnLayout = useEffectEvent(() => zoomToFocusOnLayout);
  const describeEdge = useEffectEvent((text: string | null) => onEdge?.(text));
  const busyStart = useEffectEvent((label: string) => busy.start(label));
  const busyEnd = useEffectEvent(() => busy.end());
  /** A style change alone restyles the graph in place (effect below), without a new layout. */
  const currentSheet = useEffectEvent(() => sheetFor(theme, extraStyle));
  // style/*.css rules for one whole kind give its shape and colour (the label fits the shape).
  const currentGlyphs = useEffectEvent(() => legendOverrides(extraStyle).nodes);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    element.style.visibility = 'hidden';
    // Mouse wheel and trackpad (two-finger scroll / pinch) zoom, drag pans: Cytoscape's built-in user zooming / panning.
    const cy = cytoscape({
      container: element,
      elements: withFittedLabels(elements, currentGlyphs(), labels === 'whole'),
      style: currentSheet(),
      layout: { name: 'preset' },
      minZoom: 0.15,
      maxZoom: 4,
      userZoomingEnabled: true,
      userPanningEnabled: true,
      boxSelectionEnabled: false,
    });
    instance.current = cy;
    laidOut.current = false;
    if (rootId) cy.getElementById(rootId).addClass('root');
    cy.on('tap', 'node', (event) => {
      tapped.current = event.target.id();
      select(event.target.id());
    });
    cy.on('dbltap', 'node', (event) => expand(event.target.id()));
    cy.on('select', 'edge', (event) => {
      const edge = event.target;
      describeEdge(`${edge.source().data('label')} — ${edge.data('label')} → ${edge.target().data('label')}`);
    });
    cy.on('unselect', 'edge', () => describeEdge(null));

    const heavy = elements.length > BUSY_THRESHOLD;
    if (heavy) busyStart('Laying out graph…');
    let stopForces = () => {};
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        cy.resize();
        let options;
        if (placement === 'tree') {
          const positions = treePositions(elements, rootId);
          options = { name: 'preset', positions: (node: cytoscape.NodeSingular) => positions[node.id()], fit: false, animate: false } as cytoscape.LayoutOptions;
        } else {
          const forces = restingForces(elements);
          stopForces = liveForces(cy, forces);
          options = layoutOptions(forces);
        }
        const layout = cy.layout(options);
        layout.one('layoutstop', () => {
          laidOut.current = true;
          fitView(cy);
          if (zoomOnLayout()) focusOn(cy, focusRef.current, false);
          else markFocus(cy, focusRef.current);
          element.style.visibility = 'visible';
          if (heavy) busyEnd();
        });
        layout.run();
      });
    });

    // Keep it fitted when the container changes size (pane drag, window resize).
    const resize = new ResizeObserver(() => {
      cy.resize();
      if (!laidOut.current) return;
      // A zoomed-in focus stays centred; otherwise the whole graph is fitted again.
      const focused = cy.nodes('.focus');
      if (zoomOnLayout() && focused.nonempty()) cy.center(focused);
      else fitView(cy);
    });
    resize.observe(element);

    return () => {
      cancelAnimationFrame(frame);
      stopForces();
      if (heavy) busyEnd();
      describeEdge(null);
      resize.disconnect();
      instance.current = null;
      cy.destroy();
    };
  }, [elements, rootId, theme, placement, labels]);

  useEffect(() => {
    instance.current?.style(sheetFor(theme, extraStyle));
  }, [extraStyle, theme]);

  // Focus changes move the camera only (no new layout).
  useEffect(() => {
    focusRef.current = focusId;
    const cy = instance.current;
    if (!cy || !laidOut.current) return;
    // A node tapped on the canvas only grows where it is — moving the camera would also break a double-click.
    if (focusId && focusId === tapped.current) {
      markFocus(cy, focusId);
      return;
    }
    if (!focusOn(cy, focusId, true)) cy.animate({ fit: { eles: cy.elements(), padding: 24 } }, { duration: 300 });
  }, [focusId]);

  const zoomBy = (factor: number) => {
    const cy = instance.current;
    if (!cy) return;
    const level = Math.min(cy.maxZoom(), Math.max(cy.minZoom(), cy.zoom() * factor));
    cy.animate({ zoom: { level, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } } }, { duration: 150 });
  };
  const fit = () => {
    const cy = instance.current;
    if (cy) cy.animate({ fit: { eles: cy.elements(), padding: 24 } }, { duration: 200 });
  };

  return (
    <Box data-tour="graph-canvas" sx={{ position: 'relative', width: '100%', height }}>
      <Box ref={container} role="img" aria-label={label} sx={{ width: '100%', height: '100%', overflow: 'hidden', cursor: 'grab' }} />
      {/* Zoom controls (wheel / trackpad / pinch work too) */}
      <Paper variant="elevation" elevation={2} sx={{ position: 'absolute', top: 8, right: 8, display: 'flex', flexDirection: 'column', borderRadius: 2 }}>
        <Tooltip title="Zoom in" placement="left">
          <IconButton size="small" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>
            <ZoomInIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Divider />
        <Tooltip title="Zoom out" placement="left">
          <IconButton size="small" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>
            <ZoomOutIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Divider />
        <Tooltip title="Fit to view" placement="left">
          <IconButton size="small" aria-label="Fit to view" onClick={fit}>
            <FitViewIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Paper>
    </Box>
  );
}
