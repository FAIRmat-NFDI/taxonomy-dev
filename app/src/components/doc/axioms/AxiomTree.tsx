import { Box } from '@mui/material';
import { AxiomTokens } from './AxiomTokens';
import type { Line } from './structure';

/** Structured view: one statement per line, nested ones indented along a guide line. */
export function AxiomTree({ lines }: { lines: Line[] }) {
  return lines.map((line, i) => (
    <Box key={i}>
      {line.tokens && <AxiomTokens tokens={line.tokens} />}
      {line.children.length > 0 && (
        <Box sx={{ ml: 0.5, pl: 1.5, borderLeft: 1, borderColor: 'divider' }}>
          <AxiomTree lines={line.children} />
        </Box>
      )}
    </Box>
  ));
}
