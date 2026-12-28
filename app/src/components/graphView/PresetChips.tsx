import { useState } from 'react';
import { Chip, Stack, Tooltip, Typography } from '@mui/material';
import { visibleChips, type PresetChip } from './presetRow';

interface PresetChipsProps {
  chips: PresetChip[];
  /** Selected preset; null = none (the OWL graph). */
  selected: string | null;
  /** Clicking the selected chip again deselects it (null). */
  onSelect: (id: string | null) => void;
  /** Off while there is no file text to query. */
  disabled?: boolean;
  busy?: boolean;
}

/** The preset row of the legend: default-view presets, the rest behind a "+N" chip. Presets add on to the OWL graph. */
export function PresetChips({ chips, selected, onSelect, disabled, busy }: PresetChipsProps) {
  const [expanded, setExpanded] = useState(false);
  const { visible, more, toggle } = visibleChips(chips, selected, expanded);
  return (
    <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 0.75, alignItems: 'center', width: '100%' }} role="group" aria-label="Graph preset">
      <Typography variant="subtitle2" sx={{ mr: 1 }}>
        Preset
      </Typography>
      {visible.map((c) => (
        <Tooltip key={c.id} title={c.id === selected ? `${c.description} Click again for the OWL graph.` : c.description} describeChild>
          <Chip
            size="small"
            label={c.title}
            color={c.id === selected ? 'primary' : 'default'}
            variant={c.id === selected ? 'filled' : 'outlined'}
            aria-pressed={c.id === selected}
            disabled={disabled}
            onClick={() => onSelect(c.id === selected ? null : c.id)}
          />
        </Tooltip>
      ))}
      {toggle && (
        <Chip
          size="small"
          variant="outlined"
          label={expanded ? 'Fewer' : `+${more}`}
          aria-label={expanded ? 'Show fewer presets' : `Show ${more} more presets`}
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
        />
      )}
      {busy && (
        <Typography variant="caption" color="text.secondary" role="status">
          Applying preset…
        </Typography>
      )}
    </Stack>
  );
}
