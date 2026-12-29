import { useMemo } from 'react';
import { Box } from '@mui/material';
import type { LineSpan } from '@/api';
import { monoFontFamily } from '@/theme';

interface TurtleCodeProps {
  code: string;
  /** Show file line numbers, starting here. Omit for generated code. */
  firstLine?: number;
  /** File lines to emphasise (e.g. an expression inside its statement). */
  highlight?: LineSpan;
}

/** Read-only Turtle, the file's text as it is. Horizontal scroll, no wrapping (keeps the structure readable). */
export function TurtleCode({ code, firstLine, highlight }: TurtleCodeProps) {
  const lines = useMemo(() => code.split('\n'), [code]);
  const numbered = firstLine !== undefined;
  const digits = String((firstLine ?? 1) + lines.length).length;

  return (
    <Box
      component="pre"
      sx={{ m: 0, py: 1.5, overflow: 'auto', fontFamily: monoFontFamily, fontSize: '0.8125rem', lineHeight: 1.7, color: 'text.primary' }}
    >
      {lines.map((text, i) => {
        const line = (firstLine ?? 1) + i;
        const emphasised = numbered && highlight && line >= highlight.start && line <= highlight.end;
        return (
          <Box key={i} component="span" sx={{ display: 'flex', minWidth: 'fit-content', bgcolor: emphasised ? 'action.selected' : undefined }}>
            {numbered && (
              <Box component="span" aria-hidden sx={{ width: `${digits + 3}ch`, flexShrink: 0, pr: 2, textAlign: 'right', color: 'text.disabled', userSelect: 'none' }}>
                {line}
              </Box>
            )}
            <Box component="code" sx={{ font: 'inherit', whiteSpace: 'pre', pl: numbered ? 0 : 2, pr: 2 }}>
              {text || ' '}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
