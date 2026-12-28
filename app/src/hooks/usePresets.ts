import { useQuery } from '@tanstack/react-query';
import { graphFromTriples, presetsApi, runSparql, withPrefixes, type GraphPreset, type OntologyModel, type Triple } from '@/api';

/** The default graph presets (shipped with the app for now; one place to swap in the backend later). */
export function usePresets() {
  return useQuery({ queryKey: ['graph-presets'], queryFn: presetsApi.loadPresets, staleTime: Infinity });
}

/**
 * The graph a preset draws for one file version: its CONSTRUCT rules run in order (SPARQL worker) and
 * their triples become the graph. Disabled for no preset (the built-in OWL graph) or no text.
 */
export function usePresetGraph(preset: GraphPreset | null, model: OntologyModel, text: string | null, version: string) {
  return useQuery({
    queryKey: ['graph-preset', preset?.id, version],
    enabled: !!preset && !!text,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const triples: Triple[] = [];
      for (const rule of preset!.rules) {
        const result = await runSparql(text!, version, withPrefixes(rule, model.prefixes));
        if (result.kind === 'construct') triples.push(...result.triples);
      }
      return graphFromTriples(model, triples);
    },
  });
}
