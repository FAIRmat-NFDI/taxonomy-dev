import { useQuery } from '@tanstack/react-query';
import { graphFromTriples, presetsApi, runSparql, withPrefixes, type GraphPreset, type OntologyModel, type GraphTriple } from '@/api';

/** The default graph presets (shipped with the app for now; one place to swap in the backend later). */
export function usePresets() {
  return useQuery({ queryKey: ['graph-presets'], queryFn: presetsApi.loadPresets, staleTime: Infinity });
}

/**
 * The graph a preset draws for one file version: its base's rules (if it adds to one) and its own CONSTRUCT
 * rules run in order (SPARQL worker); their triples become the graph. `ownKinds`: node kinds of its own rules.
 * Disabled for no preset (the built-in OWL graph) or no text.
 */
export function usePresetGraph(preset: GraphPreset | null, model: OntologyModel, text: string | null, version: string) {
  return useQuery({
    queryKey: ['graph-preset', preset?.id, version],
    enabled: !!preset && !!text,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const run = async (rules: string[]) => {
        const triples: GraphTriple[] = [];
        for (const rule of rules) {
          const result = await runSparql(text!, version, withPrefixes(rule, model.prefixes));
          if (result.kind === 'construct') triples.push(...result.triples);
        }
        return triples;
      };
      const own = await run(preset!.rules);
      const base = preset!.base ? await run(preset!.base.rules) : [];
      const ownKinds = [...new Set(graphFromTriples(model, own).nodes.map((n) => n.kind))];
      return { graph: graphFromTriples(model, [...base, ...own]), ownKinds };
    },
  });
}
