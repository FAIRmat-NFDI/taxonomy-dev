import { useMemo, useState, type ReactNode } from 'react';
import { Alert } from '@mui/material';
import { withoutDeprecated, type GraphPreset, type OntologyGraph, type OntologyModel } from '@/api';
import { usePresetGraph, usePresets } from '@/hooks/usePresets';
import { DEFAULT_KINDS, type GraphFilterControls } from './graphFilter';
import { PresetChips } from './PresetChips';

interface PresetViewOptions {
  model: OntologyModel;
  /** File text the preset rules query; null = presets off. */
  text: string | null;
  /** File version (branch@commit): one SPARQL store and one cached result per version. */
  version: string;
  /** The OWL graph (no preset selected), deprecated entities already handled. */
  base: OntologyGraph;
  showDeprecated: boolean;
  /** Kept even when deprecated (e.g. the node being viewed). */
  keep?: string | null;
  legendFilter: GraphFilterControls;
  /** Called when the user picks another preset (e.g. to close a neighbourhood). */
  onChange?: () => void;
}

export interface PresetView {
  /** The graph to draw: the selected preset's, or `base`. */
  graph: OntologyGraph;
  /** Selected preset (null = the OWL graph). */
  preset: GraphPreset | null;
  /** The preset chip row, for the legend (false when there are no presets). */
  presetRow: ReactNode;
  /** Error alert when a preset's rules fail, or a warning when the repository's preset files can't be used. */
  presetError: ReactNode;
}

/**
 * Graph presets for one graph view (/graph and the /doc graph): the chips, the selected preset's graph, and
 * the legend reset when the drawn graph changes (during render, so the graph is laid out once).
 */
export function usePresetView({ model, text, version, base, showDeprecated, keep = null, legendFilter, onChange }: PresetViewOptions): PresetView {
  const loaded = usePresets();
  const presets = loaded.data?.presets ?? [];
  const [warningClosed, setWarningClosed] = useState<string | null>(null);
  const warning = loaded.data?.warning ?? (loaded.error ? `Graph presets could not be loaded: ${loaded.error.message}` : null);
  const [presetId, setPresetId] = useState<string | null>(null);
  const preset = presets.find((p) => p.id === presetId) ?? null;
  const query = usePresetGraph(preset, model, text, version);
  const drawn = useMemo(
    () => (preset && query.data ? (showDeprecated ? query.data.graph : withoutDeprecated(model, query.data.graph, keep)) : null),
    [model, preset, query.data, showDeprecated, keep],
  );
  const graph = drawn ?? base;

  // Back to the base: classes only. A preset that adds to the base: classes plus what it adds. One that
  // replaces it: every kind it draws.
  const legendKey: OntologyGraph | 'base' = graph === base ? 'base' : graph;
  const [legendFor, setLegendFor] = useState(legendKey);
  if (legendKey !== legendFor) {
    setLegendFor(legendKey);
    if (legendKey === 'base') legendFilter.showKinds(DEFAULT_KINDS);
    else legendFilter.showKinds(preset?.base ? [...DEFAULT_KINDS, ...(query.data?.ownKinds ?? [])] : legendKey.nodes.map((n) => n.kind));
  }

  const choose = (id: string | null) => {
    setPresetId(id);
    onChange?.();
  };
  const presetRow = presets.length > 0 && <PresetChips chips={presets} selected={presetId} onSelect={choose} disabled={!text} busy={!!preset && query.isFetching} />;
  const presetError = query.error ? (
    <Alert severity="error" onClose={() => choose(null)}>
      Preset “{preset?.title}” failed: {query.error.message}
    </Alert>
  ) : warning && warning !== warningClosed ? (
    <Alert severity="warning" onClose={() => setWarningClosed(warning)}>
      {warning}
    </Alert>
  ) : null;
  return { graph, preset, presetRow, presetError };
}
