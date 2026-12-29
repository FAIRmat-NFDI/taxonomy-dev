import { useMemo, useState } from 'react';
import { Alert, Box, Button, Chip, Stack, Tooltip, Typography } from '@mui/material';
import { vocabApi } from '@/api';
import { ExternalLinkIcon } from '@/assets';
import { PaneLayout } from '@/components/common/PaneLayout';
import { EntityPanel, HierarchyPanel } from '@/components/doc';
import { ExternalNodeDialog } from '@/components/vocab/ExternalNodeDialog';
import { isWebIri, nodeOrigin } from '@/components/vocab/nodeOrigin';
import { useOntology, useSelectedNode } from '@/hooks/useOntology';
import { useNodeFacts } from '@/hooks/usePresets';
import { useVocabSelection } from '@/hooks/useVocabSelection';
import { layout } from '@/theme';

const { hierarchy, content } = layout.docColumns;

/** Machine-readable versions of the page on show. */
const FORMATS = [
  { ext: 'ttl', label: 'Turtle' },
  { ext: 'jsonld', label: 'JSON-LD' },
  { ext: 'nt', label: 'N-Triples' },
  { ext: 'owl', label: 'RDF/XML' },
];

/**
 * /vocab and /vocab/<term> — the published vocabulary, public and read-only: the /doc hierarchy and
 * entity view, without sign-in, branches, issues or the Doc / Graph switch.
 * The selected term is the path (/vocab/MaterialProperty), not `?node=` (see useVocabSelection).
 * Anything else opened here (`?node=`: an external IRI, an anonymous expression or axiom) first shows a
 * warning dialog, then a reminder above the page: it is not a term of this vocabulary.
 */
export default function VocabPage() {
  const [selected, select] = useSelectedNode(); // provided by the layout from the path (see useVocabSelection)
  const { localName } = useVocabSelection();
  const { model, vocabBase } = useOntology();
  const { facts, ontology } = useNodeFacts();
  // Download links only for terms that exist (an unknown /vocab/<name> shows the whole vocabulary's).
  const local = selected && model && facts(selected) && !facts(selected)!.blank ? localName(selected) : null;
  const origin = useMemo(() => (model && selected ? nodeOrigin(selected, vocabBase ?? '', ontology?.id ?? null, facts) : null), [model, selected, vocabBase, ontology, facts]);
  const foreign = origin && origin.kind !== 'own' ? origin : null;
  // The dialog shows once per opened node; the reminder stays.
  const [acknowledged, setAcknowledged] = useState<string | null>(null);
  const owner = foreign?.kind === 'anonymous' && foreign.owner ? facts(foreign.owner) : undefined;

  const downloads = (
    <Stack
      direction="row"
      spacing={1}
      useFlexGap
      sx={{ alignItems: 'center', flexWrap: 'wrap', px: 2, pt: 1.5 }}
    >
      <Typography variant="caption" color="text.secondary">
        {local ? 'This term as' : 'Whole vocabulary as'}
      </Typography>
      {FORMATS.map((f) => (
        <Tooltip key={f.ext} title={vocabApi.vocabUrl(local ?? undefined, f.ext)} describeChild>
          <Chip
            size="small"
            variant="outlined"
            clickable
            component="a"
            href={vocabApi.vocabUrl(local ?? undefined, f.ext)}
            target="_blank"
            rel="noopener"
            label={f.label}
          />
        </Tooltip>
      ))}
    </Stack>
  );

  return (
    <PaneLayout
      id="fairtaxonomy-vocab-layout"
      columns={{ sidebar: hierarchy, main: content }}
      sidebar={{ label: 'Vocabulary hierarchy', content: <HierarchyPanel /> }}
      main={{
        label: 'Term',
        content: (
          <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flexGrow: 1 }}>
            {downloads}
            {foreign && (
              <Alert
                severity={foreign.kind === 'external' ? 'warning' : 'info'}
                sx={{ mx: 2, mt: 1.5 }}
                action={
                  foreign.kind === 'external' && isWebIri(foreign.iri) ? (
                    <Button color="inherit" size="small" endIcon={<ExternalLinkIcon />} href={foreign.iri} target="_blank" rel="noopener noreferrer">
                      Open IRI
                    </Button>
                  ) : undefined
                }
              >
                {foreign.kind === 'external'
                  ? 'External IRI — not defined by this vocabulary. Shown here only as this vocabulary uses it.'
                  : 'No IRI — an anonymous part of an axiom, shown for reference.'}
              </Alert>
            )}
            <EntityPanel />
            <ExternalNodeDialog
              origin={foreign && acknowledged !== selected ? foreign : null}
              onClose={() => setAcknowledged(selected)}
              onGoTo={(id) => select(id)}
              ownerLabel={owner?.label}
            />
          </Box>
        ),
      }}
    />
  );
}
