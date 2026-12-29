import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Link, Stack, Typography } from '@mui/material';
import { EMPTY_STYLE, withoutItems, type GraphStyle, type OntologyGraph, type OntologyModel } from '@/api';
import { usePresetGraph, useSelection } from '@/hooks/usePresets';
import { filtersOpened, useAppDispatch } from '@/store';
import type { GraphFilterControls } from './graphFilter';
import { legendStartKinds } from './presetRow';

interface PresetViewOptions {
  model: OntologyModel;
  /** File text the preset rules query; null = presets off. */
  text: string | null;
  /** File version (branch@commit): one SPARQL store and one cached result per version. */
  version: string;
  /** Kept even when a filter hides it (e.g. the node being viewed). */
  keep?: string | null;
  legendFilter: GraphFilterControls;
  /** Called when the failed view's alert goes back to the default view (e.g. to close a neighbourhood). */
  onChange?: () => void;
  /** A graph panel's own draw query: its graph instead of the view's (same chain, same filters). */
  draw?: string;
}

export interface PresetView {
  /** The graph to draw: the selected preset's, or the base view. */
  graph: OntologyGraph;
  /** The base view is still being drawn from its rules (graph is empty until then). */
  loading: boolean;
  /** The view's title when it is not the default (another base, or filters on); null = the default base alone. */
  chosen: string | null;
  /** The legend's view line: the view's title and a link to the Filters dialog (false when there are no views). */
  presetRow: ReactNode;
  /** Error alert when a preset's rules fail, or a warning when the preset files can't be (fully) used. */
  presetError: ReactNode;
  /** The look from style/*.css for the canvas and the legend glyphs. */
  style: GraphStyle;
}

/**
 * Graph presets for one graph view (/graph and the /doc graph): the selected view's graph narrowed by the filters that hide and the language,
 * and the legend reset when the drawn graph changes (during render, so the graph is laid out once).
 */
const EMPTY: OntologyGraph = { nodes: [], edges: [] };

export function usePresetView({ model, text, version, keep = null, legendFilter, onChange, draw }: PresetViewOptions): PresetView {
  const dispatch = useAppDispatch();
  // The selection is in the URL (?view= the base, ?with= its filters): every graph on the page shows it.
  const { loaded, selection, selectFilters } = useSelection();
  // The base: drawn from its queries (views/*.json); nothing drawn when they fail (the error says why).
  const ownBase = selection?.base ?? null;
  const baseQuery = usePresetGraph(ownBase, model, text, version);
  const ownBaseGraph = useMemo(() => (baseQuery.data ? shown(own(baseQuery.data, draw), keep) : null), [baseQuery.data, keep, draw]);
  const waiting = !!text && (loaded.isPending || (!!ownBase && !ownBaseGraph && !baseQuery.error));
  const base = ownBaseGraph ?? EMPTY;
  const [warningClosed, setWarningClosed] = useState<string | null>(null);
  const warning = loaded.data?.warning ?? (loaded.error ? `Graph presets could not be loaded: ${loaded.error.message}` : null);
  // Filters on: the base's queries and theirs, as one view.
  const preset = selection && selection.view !== selection.base ? selection.view : null;
  const query = usePresetGraph(preset, model, text, version);
  const drawn = useMemo(() => (preset && query.data ? shown(own(query.data, draw), keep) : null), [preset, query.data, keep, draw]);
  const graph = drawn ?? base;

  // Back to the base: its kinds. Filters on: the base's kinds plus what they add. (A base keeps one key, so a
  // branch switch keeps the legend.) Nothing drawn yet: no key, so the first graph sets the legend.
  const legendKey: OntologyGraph | string | null = graph === EMPTY ? null : graph === base ? `base:${ownBase?.id}` : graph;
  const [legendFor, setLegendFor] = useState<OntologyGraph | string | null>(null);
  if (legendKey && legendKey !== legendFor) {
    setLegendFor(legendKey);
    // A panel's own drawing has its own kinds: all of them at first.
    const ownStart = draw ? { baseShow: [], show: [], addsToBase: false, ownKinds: [] } : { baseShow: ownBase?.show ?? [], show: preset?.show ?? [], addsToBase: !!preset, ownKinds: query.data?.ownKinds ?? [] };
    legendFilter.showKinds(legendStartKinds({ graph, base, ...ownStart }));
  }

  const presetRow = !!selection && (loaded.data!.bases.length > 1 || loaded.data!.filters.length > 0) && (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }} data-tour="view-line">
      <Typography variant="subtitle2">View: {selection.view.title}</Typography>
      <Link component="button" variant="body2" onClick={() => dispatch(filtersOpened(true))}>
        Filters
      </Link>
      {(preset ? query.isFetching : baseQuery.isFetching) && (
        <Typography variant="caption" color="text.secondary" role="status">
          Applying view…
        </Typography>
      )}
    </Stack>
  );
  const failed = query.error ?? baseQuery.error;
  const presetError = failed ? (
    <Alert
      severity="error"
      onClose={
        query.error
          ? () => {
              selectFilters([]);
              onChange?.();
            }
          : undefined
      }
    >
      {query.error ? `The view “${preset?.title}” failed: ${failed.message}` : `The base “${ownBase?.title}” failed: ${failed.message}`}
    </Alert>
  ) : warning && warning !== warningClosed ? (
    <Alert severity="warning" onClose={() => setWarningClosed(warning)}>
      {warning}
    </Alert>
  ) : null;
  const chosen = selection && selection.view !== loaded.data?.base ? selection.view.title : null;
  return { graph, loading: waiting && graph === base, chosen, presetRow, presetError, style: selection?.view.style ?? EMPTY_STYLE };
}

type Drawn = { graph: OntologyGraph; full: OntologyGraph; hidden: ReadonlySet<string> };
const NONE_DRAWN: Drawn = { graph: EMPTY, full: EMPTY, hidden: new Set() };

/** The view's graph, or a graph panel's own (by its draw query). */
const own = (data: Drawn & { panels: Record<string, Drawn> }, draw: string | undefined): Drawn => (draw ? (data.panels[draw] ?? NONE_DRAWN) : data);

/** The graph to draw: without the things filters hide, but `keep` (e.g. the node being viewed) stays. */
function shown(data: Drawn, keep: string | null): OntologyGraph {
  return keep && data.hidden.has(keep) ? withoutItems(data.full, new Set([...data.hidden].filter((id) => id !== keep))) : data.graph;
}
