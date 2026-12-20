import { useMemo } from 'react';
import { Box, Chip, InputAdornment, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { axiomsFor, renderAxiom, type NodeAxiom, type OntologyModel } from '@/api';
import { FormulaIcon } from '@/assets';
import { mathFontFamily } from '@/theme';
import { AxiomDiagram } from './axioms/AxiomDiagram';
import { AxiomTokens } from './axioms/AxiomTokens';
import { AxiomTree } from './axioms/AxiomTree';
import { structureOf } from './axioms/structure';
import { axiomLink, AXIOM_VIEWS, isAtom, isDiagram, type AxiomView } from './axioms/views';
import { PropertySection, type PropertyRow } from './PropertySection';
import { SectionCard } from './SectionCard';

/** Group order: the node's own axioms first, then what points at it. */
const GROUP_ORDER = [
  'Axiom',
  'Characteristics',
  'Types',
  'Sub class of',
  'Sub property of',
  'Equivalent to',
  'Disjoint with',
  'Disjoint union of',
  'Inverse of',
  'Domain',
  'Range',
  'Property chain',
  'Keys',
  'Property assertions',
  'Same as',
  'Different from',
  'Super class of',
  'Super property of',
  'Instances',
  'Domain of',
  'Range of',
  'Used in',
  'Used in assertions',
  'Referenced by',
  'Axioms',
];

function AxiomLine({ model, item, view }: { model: OntologyModel; item: NodeAxiom; view: AxiomView }) {
  if (view === 'structured' && !item.incoming) {
    const target = axiomLink(item.axiom)?.target;
    if (target) {
      return (
        <div>
          <AxiomTree lines={structureOf(model, target)} />
        </div>
      );
    }
  }
  return (
    <Box sx={view === 'dl' ? { fontFamily: mathFontFamily, fontSize: '1.02em' } : undefined}>
      <AxiomTokens tokens={renderAxiom(model, item, view === 'dl' ? 'dl' : 'manchester')} />
    </Box>
  );
}

/** The node's own axioms of a group that are drawn together as one diagram; null when all are simple. */
function drawable(items: NodeAxiom[]) {
  const own = items.flatMap((item) => {
    const link = item.incoming ? null : axiomLink(item.axiom);
    return link ? [{ item, link }] : [];
  });
  return own.some(({ link }) => !isAtom(link.target)) ? { items: own.map((o) => o.item), links: own.map((o) => o.link) } : null;
}

/** The axioms of one group. Diagram views draw the complex ones; the rest stays text. */
function AxiomGroup({ model, items, view, title }: { model: OntologyModel; items: NodeAxiom[]; view: AxiomView; title: string }) {
  const drawn = useMemo(() => drawable(items), [items]);
  const diagram = isDiagram(view) && drawn;
  const lines = diagram ? items.filter((item) => !drawn.items.includes(item)) : items;
  return (
    <Stack spacing={0.75}>
      {diagram && (
        <AxiomDiagram
          model={model}
          links={drawn.links}
          style={view}
          title={title}
          description={drawn.items.map((item) => renderAxiom(model, item, 'manchester').map((t) => t.text).join('')).join('; ')}
        />
      )}
      {lines.map((item, i) => (
        <AxiomLine key={i} model={model} item={item} view={view} />
      ))}
    </Stack>
  );
}

interface AxiomSectionProps {
  model: OntologyModel;
  nodeId: string;
  view: AxiomView;
  onViewChange: (view: AxiomView) => void;
}

/**
 * Section 2 — everything logical about the node: its own axioms (super classes, restrictions,
 * equivalences, characteristics, domain / range, assertions, …) and what refers to it (sub
 * classes, instances, "domain of", restrictions elsewhere, standalone axioms).
 * The menu switches between text, Description Logic and diagram notations (see `axioms/views.ts`).
 */
export function AxiomSection({ model, nodeId, view, onViewChange }: AxiomSectionProps) {
  const items = useMemo(() => axiomsFor(model, nodeId), [model, nodeId]);
  const experimental = view === 'dl' || isDiagram(view);
  const hint = AXIOM_VIEWS.find((v) => v.id === view)?.hint;

  const rows: PropertyRow[] = useMemo(() => {
    const groups = new Map<string, NodeAxiom[]>();
    for (const item of items) (groups.get(item.group) ?? groups.set(item.group, []).get(item.group)!).push(item);
    const name = model.entities[nodeId]?.label ?? nodeId;
    return [...groups]
      .sort(([a], [b]) => GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b))
      .map(([group, list]) => ({ label: group, value: <AxiomGroup model={model} items={list} view={view} title={`${name}: ${group.toLowerCase()}`} />, wide: isDiagram(view) && !!drawable(list) }));
  }, [items, model, nodeId, view]);

  return (
    <SectionCard
      title="Axioms & relations"
      badge={experimental && <Chip label="experimental" size="small" color="warning" variant="outlined" sx={{ ml: 1, height: 20 }} />}
      actions={
        <TextField
          select
          size="small"
          variant="standard"
          data-tour="axiom-view"
          value={view}
          onChange={(e) => onViewChange(e.target.value as AxiomView)}
          slotProps={{
            htmlInput: { 'aria-label': 'Show axioms as' },
            input: { disableUnderline: true, startAdornment: <InputAdornment position="start"><FormulaIcon fontSize="small" /></InputAdornment> },
          }}
        >
          {AXIOM_VIEWS.map(({ id, label }) => (
            <MenuItem key={id} value={id}>
              {label}
            </MenuItem>
          ))}
        </TextField>
      }
    >
      {hint && (
        <Typography variant="caption" component="p" color="text.secondary" sx={{ mb: 1 }}>
          {hint}
        </Typography>
      )}
      {rows.length ? (
        <PropertySection rows={rows} />
      ) : (
        <Typography variant="body2" color="text.secondary">
          No logical axioms or relations for this node.
        </Typography>
      )}
    </SectionCard>
  );
}
