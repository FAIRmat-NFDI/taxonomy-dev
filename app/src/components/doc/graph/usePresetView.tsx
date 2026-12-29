import { useMemo, useState, type ReactNode } from 'react';
import { Alert } from '@mui/material';
import { EMPTY_STYLE, withoutDeprecated, type GraphPreset, type GraphStyle, type OntologyGraph, type OntologyModel } from '@/api';
import { usePresetGraph, usePresets, useSelectedView } from '@/hooks/usePresets';
import type { GraphFilterControls } from './graphFilter';
import { PresetChips } from './PresetChips';
import { legendStartKinds } from './presetRow';

interface PresetViewOptions {
  model: OntologyModel;
  /** File text the preset rules query; null = presets off. */
  text: string | null;
  /** File version (branch@commit): one SPARQL store and one cached result per version. */
  version: string;
  /**
   * The OWL graph (code), deprecated entities already handled: shown only when the view files or the default view's
   * queries fail (the parity test, presetBase.test.ts, shows the shipped queries draw the same graph).
   */
  base: OntologyGraph;
  showDeprecated: boolean;
  /** Kept even when deprecated (e.g. the node being viewed). */
  keep?: string | null;
  legendFilter: GraphFilterControls;
  /** Called when the user picks another preset (e.g. to close a neighbourhood). */
  onChange?: () => void;
}

export interface PresetView {
  /** The graph to draw: the selected preset's, or the base view. */
  graph: OntologyGraph;
  /** The base view is still being drawn from its rules (graph is empty until then). */
  loading: boolean;
  /** Selected preset (null = the OWL graph). */
  preset: GraphPreset | null;
  /** The preset chip row, for the legend (false when there are no presets). */
  presetRow: ReactNode;
  /** Error alert when a preset's rules fail, or a warning when the preset files can't be (fully) used. */
  presetError: ReactNode;
  /** The look from style.css for the canvas and the legend glyphs. */
  style: GraphStyle;
}

/**
 * Graph presets for one graph view (/graph and the /doc graph): the chips, the selected preset's graph, and
 * the legend reset when the drawn graph changes (during render, so the graph is laid out once).
 */
const EMPTY: OntologyGraph = { nodes: [], edges: [] };

export function usePresetView({ model, text, version, base: owlGraph, showDeprecated, keep = null, legendFilter, onChange }: PresetViewOptions): PresetView {
  const loaded = usePresets();
  const presets = loaded.data?.presets ?? [];
  const look = useMemo(() => ({ names: loaded.data?.names, hierarchy: loaded.data?.hierarchy }), [loaded.data]);
  // The default view: drawn from its queries (views.json). The OWL graph (code) only when they can't be used.
  const ownBase = loaded.data?.base ?? null;
  const baseQuery = usePresetGraph(ownBase, model, text, version, look);
  const ownBaseGraph = useMemo(
    () => (baseQuery.data ? (showDeprecated ? baseQuery.data.graph : withoutDeprecated(model, baseQuery.data.graph, keep)) : null),
    [model, baseQuery.data, showDeprecated, keep],
  );
  const waiting = !!text && (loaded.isPending || (!!ownBase && !ownBaseGraph && !baseQuery.error));
  const base = ownBaseGraph ?? (waiting ? EMPTY : owlGraph);
  const [warningClosed, setWarningClosed] = useState<string | null>(null);
  const warning = loaded.data?.warning ?? (loaded.error ? `Graph presets could not be loaded: ${loaded.error.message}` : null);
  // The selected view is in the URL (?view=): every graph on the page shows it; an unknown id = the default view.
  const [presetId, setPresetId] = useSelectedView();
  const preset = presets.find((p) => p.id === presetId) ?? null;
  const query = usePresetGraph(preset, model, text, version, look);
  const drawn = useMemo(
    () => (preset && query.data ? (showDeprecated ? query.data.graph : withoutDeprecated(model, query.data.graph, keep)) : null),
    [model, preset, query.data, showDeprecated, keep],
  );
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
  const presetRow = presets.length > 0 && <PresetChips chips={presets} selected={preset?.id ?? null} onSelect={choose} disabled={!text} busy={!!preset && query.isFetching} />;
  const failed = query.error ?? baseQuery.error;
  const presetError = failed ? (
    <Alert severity="error" onClose={query.error ? () => choose(null) : undefined}>
      {query.error ? `Preset “${preset?.title}” failed: ${failed.message}` : `The default view “${ownBase?.title}” failed (the built-in OWL graph is shown instead): ${failed.message}`}
    </Alert>
  ) : warning && warning !== warningClosed ? (
    <Alert severity="warning" onClose={() => setWarningClosed(warning)}>
      {warning}
    </Alert>
  ) : null;
  return { graph, loading: waiting && graph === base, preset, presetRow, presetError, style: loaded.data?.style ?? EMPTY_STYLE };
}
