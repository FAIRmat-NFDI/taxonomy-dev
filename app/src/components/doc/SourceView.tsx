import { Fragment, useMemo, useState } from 'react';
import { Box, Divider, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import { sourceSpans, type LoadedSource, type OntologyModel } from '@/api';
import { CopyIcon } from '@/assets';
import { LineLink } from './LineLink';
import { TurtleCode } from './TurtleCode';

interface SourceViewProps {
  model: OntologyModel;
  text: string;
  source: LoadedSource;
  /** Entity IRI, expression id, axiom id, or the ontology IRI. */
  nodeId: string;
}

/** Read-only Turtle of one node: the exact statement blocks from the file, with line numbers and GitHub links. */
export function SourceView({ model, text, source, nodeId }: SourceViewProps) {
  const [copied, setCopied] = useState(false);

  const { blocks, focus } = useMemo(() => sourceSpans(model, nodeId), [model, nodeId]);
  const fileLines = useMemo(() => text.split('\n'), [text]);
  const blockText = (start: number, end: number) => fileLines.slice(start - 1, end).join('\n');

  const copyText = blocks.map((b) => blockText(b.start, b.end)).join('\n\n');
  const copy = () =>
    navigator.clipboard?.writeText(copyText).then(
      () => setCopied(true),
      () => setCopied(false),
    );

  const empty = blocks.length === 0;

  return (
    <Box>
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center', px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider' }}
      >
        <Box sx={{ flexGrow: 1 }} />
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          sx={{ display: { xs: 'none', sm: 'block' } }}
        >
          {source.path} · read-only
        </Typography>
        <Tooltip title={copied ? 'Copied' : 'Copy'} onClose={() => setCopied(false)}>
          <span>
            <IconButton size="small" aria-label="Copy Turtle" onClick={copy} disabled={empty}>
              <CopyIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>

      {empty && (
        <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
          No Turtle statements for this node.
        </Typography>
      )}

      {blocks.map((block, i) => (
        <Fragment key={block.start}>
          {i > 0 && <Divider />}
          <Box sx={{ px: 2, pt: 1 }}>
            <Typography variant="caption" color="text.secondary">
              <LineLink source={source} span={block} />
            </Typography>
          </Box>
          <TurtleCode code={blockText(block.start, block.end)} firstLine={block.start} highlight={focus} />
        </Fragment>
      ))}
    </Box>
  );
}
