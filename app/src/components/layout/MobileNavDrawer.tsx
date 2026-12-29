import { useState, type ReactNode } from 'react';
import { Box, Divider, Drawer, IconButton, List, ListItemButton, ListItemText } from '@mui/material';
import { Link as RouterLink, useLocation } from 'react-router';
import { ExternalLinkIcon, MenuIcon } from '@/assets';
import { config } from '@/config';
import { useBranchQuery } from '@/hooks/useBranch';
import { paths, type RouteHandle } from '@/routes/paths';
import { layout } from '@/theme';

interface MobileNavDrawerProps {
  switchTo?: RouteHandle['switchTo'];
  /** Public page (the vocabulary itself): no link to it. */
  isPublic?: boolean;
  /** Page panel shown first (e.g. the /doc hierarchy). */
  sidebar?: ReactNode;
}

/**
 * Below `md`: the nav-button row collapses into a temporary Drawer (MUI responsive-AppBar pattern).
 * Pages can put a panel at the top (route handle `sidebar`).
 */
export function MobileNavDrawer({ switchTo, isPublic, sidebar }: MobileNavDrawerProps) {
  const [open, setOpen] = useState(false);
  const branchQuery = useBranchQuery();
  const close = () => setOpen(false);

  // Picking a node in the sidebar panel changes the URL (?node=…): close the drawer to show it.
  const { search } = useLocation();
  const [lastSearch, setLastSearch] = useState(search);
  if (search !== lastSearch) {
    setLastSearch(search);
    setOpen(false);
  }

  return (
    <>
      <IconButton edge="start" color="primary" aria-label="Open navigation" onClick={() => setOpen(true)}>
        <MenuIcon />
      </IconButton>
      <Drawer anchor="left" open={open} onClose={close}>
        <Box component="nav" sx={{ width: `min(${layout.sidebarWidth}px, 85vw)` }}>
          {sidebar && (
            <>
              {sidebar}
              <Divider />
            </>
          )}
          <List>
            {switchTo && (
              <ListItemButton component={RouterLink} to={`${switchTo.to}${branchQuery}`} onClick={close}>
                <ListItemText primary={`${switchTo.label} view`} />
              </ListItemButton>
            )}
            {!isPublic && (
              <ListItemButton component={RouterLink} to={paths.vocab} onClick={close}>
                <ListItemText primary="Vocab" />
              </ListItemButton>
            )}
            {config.branding.aboutUrl && (
              <ListItemButton component="a" href={config.branding.aboutUrl} target="_blank" rel="noreferrer" onClick={close}>
                <ListItemText primary="About" />
                <ExternalLinkIcon fontSize="small" color="action" />
              </ListItemButton>
            )}
          </List>
        </Box>
      </Drawer>
    </>
  );
}
