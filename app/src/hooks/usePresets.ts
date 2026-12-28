import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { graphFromTriples, presetsApi, type GraphPreset, type OntologyModel, type Profile, type ProfiledView } from '@/api';
import { useOntology } from './useOntology';

/**
 * The graph presets of the loaded ontology: from its repository (graph-presets/), else the built-in ones.
 * Read once per file version, the same way as the ontology file (anonymous at a commit, or signed in).
 */
export function usePresets() {
  const { source, access } = useOntology();
  const read = access && access.read !== 'login-required' ? access.read : null;
  return useQuery({
    queryKey: ['graph-presets', source?.owner, source?.repo, source?.branch, source?.commit, read],
    queryFn: () => presetsApi.loadPresets(source, read),
    staleTime: Infinity,
    // Another branch: keep the current presets until its own are read (no empty graph in between).
    placeholderData: keepPreviousData,
  });
}

/**
 * What an organisation's profile says about one file version (kinds, names, deprecated). Disabled without a
 * profile (the OWL 2 code decides) or text.
 */
export function useProfile(profile: Profile | null, text: string | null, version: string) {
  return useQuery({
    queryKey: ['graph-profile', profile, version],
    enabled: !!profile && !!text,
    staleTime: Infinity,
    retry: false,
    queryFn: async (): Promise<ProfiledView> => ({ profile: profile!, data: await presetsApi.runProfile(profile!, text!, version) }),
  });
}

/**
 * The graph a preset draws for one file version: its base's rules (if it adds to one) and its own CONSTRUCT
 * rules run in order (SPARQL worker, with limits); their triples become the graph. `ownKinds`: node kinds of
 * its own rules. Disabled for no preset (the built-in OWL graph) or no text.
 */
export function usePresetGraph(preset: GraphPreset | null, model: OntologyModel, text: string | null, version: string, profile: ProfiledView | null | undefined = null) {
  return useQuery({
    queryKey: ['graph-preset', preset?.id, preset?.rules, version, profile ?? null],
    // `profile` undefined = still being worked out: wait for it.
    enabled: !!preset && !!text && profile !== undefined,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      // One chain: the base's rules first, so the preset's own rules also see what the base produced.
      const baseRules = preset!.base?.rules ?? [];
      const perRule = await presetsApi.runPresetRules([...baseRules, ...preset!.rules], text!, version, model.prefixes);
      const base = perRule.slice(0, baseRules.length).flat();
      const own = perRule.slice(baseRules.length).flat();
      const ownKinds = [...new Set(graphFromTriples(model, own, profile ?? undefined).nodes.map((n) => n.kind))];
      return { graph: graphFromTriples(model, [...base, ...own], profile ?? undefined), ownKinds };
    },
  });
}
