import { Button, Chip, InputAdornment, MenuItem, TextField, Typography } from '@mui/material';
import type { ViewPanel } from '@/api';
import { FormulaIcon } from '@/assets';

/** The panel's "badge" (e.g. experimental) after its title. */
export function PanelBadge({ panel }: { panel: ViewPanel }) {
  return panel.badge ? <Chip label={panel.badge} size="small" color="warning" variant="outlined" sx={{ ml: 1, height: 20 }} /> : null;
}

/** The panel's "hint": how to read it. */
export function PanelHint({ panel, inset = false }: { panel: ViewPanel; inset?: boolean }) {
  if (!panel.hint) return null;
  return (
    <Typography variant="caption" component="p" color="text.secondary" sx={inset ? { px: 2, pt: 1 } : { mb: 1 }}>
      {panel.hint}
    </Typography>
  );
}

/** Chooses one panel of a group (by title). */
export function PanelMenu({ panels, value, label, onChange }: { panels: ViewPanel[]; value: string; label: string; onChange: (title: string) => void }) {
  return (
    <TextField
      select
      size="small"
      variant="standard"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      slotProps={{
        htmlInput: { 'aria-label': `Show ${label} as` },
        input: { disableUnderline: true, startAdornment: <InputAdornment position="start"><FormulaIcon fontSize="small" /></InputAdornment> },
      }}
    >
      {panels.map((p) => (
        <MenuItem key={p.title} value={p.title}>
          {p.title}
        </MenuItem>
      ))}
    </TextField>
  );
}

/** Shown while a drawn panel is centred on another thing than the page's: back to the page's. */
export function BackTo({ nodeId, centre, nameOf, onBack }: { nodeId: string; centre: string; nameOf: (id: string) => string; onBack: (id: string) => void }) {
  if (centre === nodeId) return null;
  return (
    <Button size="small" onClick={() => onBack(nodeId)} sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}>
      Back to {nameOf(nodeId)}
    </Button>
  );
}
