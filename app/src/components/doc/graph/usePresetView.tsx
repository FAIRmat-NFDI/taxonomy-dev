import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Link, Stack, Typography } from '@mui/material';
import { EMPTY_STYLE, withoutItems, type GraphPreset, type GraphStyle, type OntologyGraph, type OntologyModel } from '@/api';
import { usePresetGraph, usePresets, useSelectedView } from '@/hooks/usePresets';
import { filtersOpened, useAppDispatch } from '@/store';
import type { GraphFilterControls } from './graphFilter';
import { legendStartKinds } from './presetRow';

interface PresetViewOptions {
  model: OntologyModel;
  /** File text the preset rules query; null = presets off. */
  text: string | null;
  /** File version (branch@commit): one SPARQL store and one cached result per version. */
  version: string;
  /** Kept even when a facet hides it (e.g. the node being viewed). */
  keep?: string | null;
  legendFilter: GraphFilterControls;
  /** Called when the failed view's alert goes back to the default view (e.g. to close a neighbourhood). */
  onChange?: () => void;
}

export interface PresetView {
  /** The graph to draw: the selected preset's, or the base view. */
  graph: OntologyGraph;
  /** The base view is still being drawn from its rules (graph is empty until then). */
  loading: boolean;
  /** Selected preset (null = the OWL graph). */
  preset: GraphPreset | null;
  /** The legend's view line: the view's title and a link to the Filters dialog (false when there are no views). */
  presetRow: ReactNode;
  /** Error alert when a preset's rules fail, or a warning when the preset files can't be (fully) used. */
  presetError: ReactNode;
  /** The look from style/*.css for the canvas and the legend glyphs. */
  style: GraphStyle;
}

/**
 * Graph presets for one graph view (/graph and the /doc graph): the selected view's graph with the facets applied,
 * and the legend reset when the drawn graph changes (during render, so the graph is laid out once).
 */
const EMPTY: OntologyGraph = { nodes: [], edges: [] };

export function usePresetView({ model, text, version, keep = null, legendFilter, onChange }: PresetViewOptions): PresetView {
  const dispatch = useAppDispatch();
  const loaded = usePresets();
  const presets = loaded.data?.presets ?? [];
  // The default view: drawn from its queries (views/*.json); nothing drawn when they fail (the error says why).
  const ownBase = loaded.data?.base ?? null;
  const baseQuery = usePresetGraph(ownBase, model, text, version);
  const ownBaseGraph = useMemo(() => (baseQuery.data ? shown(baseQuery.data, keep) : null), [baseQuery.data, keep]);
  const waiting = !!text && (loaded.isPending || (!!ownBase && !ownBaseGraph && !baseQuery.error));
  const base = ownBaseGraph ?? EMPTY;
  const [warningClosed, setWarningClosed] = useState<string | null>(null);
  const warning = loaded.data?.warning ?? (loaded.error ? `Graph presets could not be loaded: ${loaded.error.message}` : null);
  // The selected view is in the URL (?view=): every graph on the page shows it; an unknown id = the default view.
  const [presetId, setPresetId] = useSelectedView();
  const preset = presets.find((p) => p.id === presetId) ?? null;
  const query = usePresetGraph(preset, model, text, version);
  const drawn = useMemo(() => (preset && query.data ? shown(query.data, keep) : null), [preset, query.data, keep]);
  const graph = drawn ?? base;

  // Back to the base: its kinds. A preset that adds to the base: the base's kinds plus what it adds. One that
  // replaces it: every kind it draws. (The base keeps one key, so a branch switch keeps the legend.)
  // Nothing drawn yet: no key, so the first graph sets the legend.
  const legendKey: OntologyGraph | 'base' | null = graph === EMPTY ? null : graph === base ? 'base' : graph;
  const [legendFor, setLegendFor] = useState<OntologyGraph | 'base' | null>(null);
  if (legendKey && legendKey !== legendFor) {
    setLegendFor(legendKey);
    const ownStart = { baseShow: ownBase?.show ?? [], show: preset?.show ?? [], addsToBase: !!preset?.base, ownKinds: query.data?.ownKinds ?? [] };
    legendFilter.showKinds(legendStartKinds({ graph, base, ...ownStart }));
  }

  const choose = (id: string | null) => {
    setPresetId(id);
    onChange?.();
  };
  const presetRow = presets.length > 0 && (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }} data-tour="view-line">
      <Typography variant="subtitle2">View: {(preset ?? ownBase)?.title}</Typography>
      <Link component="button" variant="body2" onClick={() => dispatch(filtersOpened(true))}>
        Filters
      </Link>
      {!!preset && query.isFetching && (
        <Typography variant="caption" color="text.secondary" role="status">
          Applying view…
        </Typography>
      )}
    </Stack>
  );
  const failed = query.error ?? baseQuery.error;
  const presetError = failed ? (
    <Alert severity="error" onClose={query.error ? () => choose(null) : undefined}>
      {query.error ? `Preset “${preset?.title}” failed: ${failed.message}` : `The default view “${ownBase?.title}” failed: ${failed.message}`}
    </Alert>
  ) : warning && warning !== warningClosed ? (
    <Alert severity="warning" onClose={() => setWarningClosed(warning)}>
      {warning}
    </Alert>
  ) : null;
  return { graph, loading: waiting && graph === base, preset, presetRow, presetError, style: loaded.data?.style ?? EMPTY_STYLE };
}

/** The graph to draw: without the facets' hidden things, but `keep` (e.g. the node being viewed) stays. */
function shown(data: { graph: OntologyGraph; full: OntologyGraph; hidden: ReadonlySet<string> }, keep: string | null): OntologyGraph {
  return keep && data.hidden.has(keep) ? withoutItems(data.full, new Set([...data.hidden].filter((id) => id !== keep))) : data.graph;
}
