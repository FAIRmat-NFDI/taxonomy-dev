import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { EMPTY_STYLE, graphFromTriples, isIri, presetsApi, type GraphLook, type GraphPreset, type OntologyModel } from '@/api';
import type { PresetSet } from '@/api/presets';
import { useOntology } from './useOntology';

/**
 * The graph presets: the app's own files (src/api/presets/), with the ontology repository's presets/ folder on
 * top (same commit). Read once per loaded commit; waits until an ontology is loaded.
 */
export function usePresets() {
  const { source, access } = useOntology();
  const read = access && access.read !== 'login-required' ? access.read : null;
  return useQuery({
    queryKey: ['graph-presets', source?.owner, source?.repo, source?.path, source?.branch, source?.commit, read],
    enabled: !!source,
    queryFn: () => presetsApi.loadPresetsFor(source, read),
    staleTime: Infinity,
  });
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

/** The look every graph of a view uses (views/*.json names and hierarchy); the same object content = one shared run. */
export function useViewLook(presets: PresetSet | undefined): GraphLook {
  return useMemo(() => ({ names: presets?.names, hierarchy: presets?.hierarchy }), [presets]);
}

/**
 * The graph a view draws for one file version: its base's queries (if it adds to the base) and its own CONSTRUCT
 * queries run in order (SPARQL worker, with limits); their triples become the graph. Then, in the same chain, its
 * tree and chips queries (SELECT rows; null = none). `ownKinds`: node kinds of what its own queries draw. Disabled
 * for no view or no text.
 */
export function usePresetGraph(preset: GraphPreset | null, model: OntologyModel, text: string | null, version: string, look: GraphLook = {}) {
  return useQuery({
    queryKey: ['graph-preset', preset?.id, preset?.rules, preset?.base?.rules, preset?.tree, preset?.chips, preset?.deprecated, version, look],
    enabled: !!preset && !!text,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      // One chain: the base's queries first, so the view's own queries also see what the base produced.
      const baseRules = preset!.base?.rules ?? [];
      const lists = [preset!.tree, preset!.chips, preset!.deprecated];
      const { perRule, tables } = await presetsApi.runPresetRules([...baseRules, ...preset!.rules], text!, version, model.prefixes, lists.filter((q) => q !== undefined));
      const [tree, chips, deprecated] = lists.map((q) => (q === undefined ? null : tables.shift()!));
      const graph = graphFromTriples(model, perRule.flat(), look, new Set((deprecated ?? []).map((row) => row.item!).filter(Boolean)));
      // Kinds as the whole output says (its own queries may only add links between things the base typed).
      const own = new Set(perRule.slice(baseRules.length).flat().flatMap((t) => [t.subject, t.object]));
      const ownKinds = [...new Set(graph.nodes.filter((n) => own.has(n.id)).map((n) => n.kind))];
      return { graph, ownKinds, tree: tree ?? null, chips: chips ?? null };
    },
  });
}

/** The selected view (`?view=`, else the default view) of the view files. */
function useView() {
  const loaded = usePresets();
  const [viewId] = useSelectedView();
  const view = loaded.data ? (loaded.data.presets.find((p) => p.id === viewId) ?? loaded.data.base) : null;
  return { loaded, view };
}

/**
 * The selected view's run for the side panels (the /doc tree, the /graph chips): the same query as its graph, so
 * it runs once. `error`: the view files or its queries failed.
 */
export function useViewRows(model: OntologyModel | null, text: string | null, version: string) {
  const { loaded, view } = useView();
  const look = useViewLook(loaded.data);
  const run = usePresetGraph(model ? view : null, model!, text, version, look);
  return { data: run.data ?? null, pending: loaded.isPending || (!!view && !!text && run.isPending), error: loaded.error ?? run.error, style: loaded.data?.style ?? EMPTY_STYLE };
}

/** The selected view's details query (CONSTRUCT with $this) for one thing: the triples about it and the names of their predicates. */
export function useViewDetails(model: OntologyModel, text: string | null, version: string, iri: string | null) {
  const { view } = useView();
  const query = view?.details;
  return useQuery({
    queryKey: ['view-details', query, version, iri],
    enabled: !!query && !!text && !!iri && isIri(iri),
    staleTime: Infinity,
    retry: false,
    queryFn: () => presetsApi.runDetails(query!, iri!, text!, version, model.prefixes),
  });
}

/** The selected view's relations query for one thing (with the closure of its anonymous values), and the legend names. */
export function useViewRelations(model: OntologyModel, text: string | null, version: string, iri: string | null) {
  const { loaded, view } = useView();
  const query = view?.relations;
  const run = useQuery({
    queryKey: ['view-relations', query, version, iri],
    enabled: !!query && !!text && !!iri && isIri(iri),
    staleTime: Infinity,
    retry: false,
    queryFn: () => presetsApi.runRelations(query!, iri!, text!, version, model.prefixes),
  });
  return { ...run, names: loaded.data?.names ?? {}, none: !!loaded.data && !query };
}
