import { useCallback, useMemo } from 'react';
import { useMatches, useNavigate, useSearchParams } from 'react-router';
import { paths } from '@/routes/paths';
import { useOntology } from './useOntology';

/**
 * Selection on the published vocabulary pages: the term is the path (/vocab/MaterialProperty);
 * terms outside the vocabulary's namespace (e.g. imported classes) use /vocab?node=<IRI>.
 * Provided at the layout level, so the mobile drawer's hierarchy uses it too.
 */
export function useVocabSelection(): { selection: [string | null, (id: string | null) => void]; localName: (iri: string) => string | null } {
  const matches = useMatches();
  const term = (matches.at(-1)?.params as { term?: string } | undefined)?.term;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { vocabBase } = useOntology();

  const localName = useCallback(
    (iri: string) => {
      const local = vocabBase && iri.startsWith(vocabBase) ? iri.slice(vocabBase.length) : '';
      return local && !/[/#]/.test(local) ? local : null;
    },
    [vocabBase],
  );
  const selected = term && vocabBase ? `${vocabBase}${term}` : params.get('node');
  const select = useCallback(
    (id: string | null) => {
      if (!id) return void navigate(paths.vocab);
      const local = localName(id);
      void navigate(local ? `${paths.vocab}/${encodeURIComponent(local)}` : `${paths.vocab}?${new URLSearchParams({ node: id })}`);
    },
    [localName, navigate],
  );
  const selection = useMemo<[string | null, (id: string | null) => void]>(() => [selected, select], [selected, select]);
  return { selection, localName };
}
