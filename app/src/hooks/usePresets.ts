import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { graphFromTriples, presetsApi, type GraphPreset, type OntologyModel } from '@/api';

/** The graph presets: the app's own files (src/api/presets/), the same for every ontology. Parsed once. */
export function usePresets() {
  return useQuery({ queryKey: ['graph-presets'], queryFn: () => presetsApi.loadPresets(), staleTime: Infinity });
}

/** The selected view in the URL (`?view=nomad`), like `?node=`: every graph on the page shows the same view. */
export function useSelectedView(): [string | null, (id: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const select = useCallback(
    (id: string | null) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set('view', id);
        else next.delete('view');
        return next;
      }),
    [setParams],
  );
  return [params.get('view'), select];
}

/**
 * The graph a view draws for one file version: its base's queries (if it adds to the base) and its own CONSTRUCT
 * queries run in order (SPARQL worker, with limits); their triples become the graph. `ownKinds`: node kinds of
 * what its own queries draw. Disabled for no view or no text.
 */
export function usePresetGraph(preset: GraphPreset | null, model: OntologyModel, text: string | null, version: string, names: Record<string, string> = {}) {
  return useQuery({
    queryKey: ['graph-preset', preset?.id, preset?.rules, preset?.base?.rules, version, names],
    enabled: !!preset && !!text,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      // One chain: the base's queries first, so the view's own queries also see what the base produced.
      const baseRules = preset!.base?.rules ?? [];
      const perRule = await presetsApi.runPresetRules([...baseRules, ...preset!.rules], text!, version, model.prefixes);
      const graph = graphFromTriples(model, perRule.flat(), names);
      // Kinds as the whole output says (its own queries may only add links between things the base typed).
      const own = new Set(perRule.slice(baseRules.length).flat().flatMap((t) => [t.subject, t.object]));
      const ownKinds = [...new Set(graph.nodes.filter((n) => own.has(n.id)).map((n) => n.kind))];
      return { graph, ownKinds };
    },
  });
}
