import { useId } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Typography } from '@mui/material';
import { ExternalLinkIcon } from '@/assets';
import { monoFontFamily } from '@/theme';
import { isWebIri, type NodeOrigin } from './nodeOrigin';

type Foreign = Exclude<NodeOrigin, { kind: 'own' }>;

interface ExternalNodeDialogProps {
  origin: Foreign | null;
  onClose: () => void;
  /** Go to an own term instead (the owner of an anonymous expression). */
  onGoTo: (id: string) => void;
  ownerLabel?: string;
}

/**
 * Shown when /vocab opens something that is not a term of this vocabulary (`?node=`):
 *  - an external IRI: its description is published at the IRI itself (as pyLODE / QUDT link out);
 *    this page only shows how this vocabulary uses it;
 *  - an anonymous expression or axiom: it has no IRI, so it cannot be opened or linked on the web.
 */
export function ExternalNodeDialog({ origin, onClose, onGoTo, ownerLabel }: ExternalNodeDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const external = origin?.kind === 'external' ? origin : null;
  const anonymous = origin?.kind === 'anonymous' ? origin : null;

  return (
    <Dialog open={!!origin} onClose={onClose} aria-labelledby={titleId} aria-describedby={descriptionId} maxWidth="sm" fullWidth>
      <DialogTitle id={titleId}>{external ? 'External IRI' : anonymous?.isAxiom ? 'Axiom without an IRI' : 'Anonymous expression'}</DialogTitle>
      <DialogContent>
        <DialogContentText id={descriptionId} component="div">
          {external && (
            <>
              <Typography variant="body2" sx={{ mb: 1.5 }}>
                <strong>{external.label}</strong> is not defined by this vocabulary. It is published by another vocabulary,
                and its authoritative description is at its own IRI. This page only shows how this vocabulary uses it.
              </Typography>
              <Alert severity="warning" icon={false} sx={{ fontFamily: monoFontFamily, wordBreak: 'break-all' }}>
                {external.iri}
              </Alert>
            </>
          )}
          {anonymous && (
            <>
              <Typography variant="body2" sx={{ mb: 1.5 }}>
                {anonymous.isAxiom
                  ? 'This axiom belongs to no single term and has no IRI (a blank node). It is part of the whole vocabulary file and is shown with every term it mentions.'
                  : 'This class expression has no IRI (a blank node): it cannot be opened, linked or cited on its own. It is part of the axioms of the term that uses it.'}
              </Typography>
              <Alert severity="info" icon={false} sx={{ fontFamily: monoFontFamily }}>
                {anonymous.text}
              </Alert>
            </>
          )}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Stay on this page</Button>
        {anonymous?.owner && (
          <Button variant="contained" onClick={() => onGoTo(anonymous.owner!)}>
            Go to {ownerLabel ?? 'its term'}
          </Button>
        )}
        {external && isWebIri(external.iri) && (
          <Button variant="contained" endIcon={<ExternalLinkIcon />} href={external.iri} target="_blank" rel="noopener noreferrer" onClick={onClose}>
            Open IRI
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
