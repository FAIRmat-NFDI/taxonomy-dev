import { AppBar, Box, Button, Stack, Toolbar, Typography, useMediaQuery, useTheme } from '@mui/material';
import { Link as RouterLink } from 'react-router';
import { images } from '@/assets';
import { AuthButton } from '@/components/auth/AuthButton';
import { BranchSwitcher } from '@/components/BranchSwitcher';
import { config } from '@/config';
import { logoRules } from '@/theme';
import { paths } from '@/routes/paths';
import { MobileNavDrawer } from './MobileNavDrawer';
import { sidebarPanels } from './sidebarPanels';
import { useRouteHandle } from './useRouteHandle';
import { useBranchQuery } from '@/hooks/useBranch';
import { FiltersDialog } from '@/components/filters/FiltersDialog';
import { filtersOpened, tourRequested, useAppDispatch, useAppSelector } from '@/store';

/**
 * Layout:  LOGO | DIV1 (nav row / title) | spacer | DIV2 (account / branch)
 *  - md+   : full layout as designed
 *  - sm–md : nav row → hamburger Drawer
 *  - xs    : + DIV2 becomes a single compact row (icon-only branch, avatar-only user)
 */
export function AppHeader() {
  const branchQuery = useBranchQuery();
  const dispatch = useAppDispatch();
  const filtersOpen = useAppSelector((s) => s.ui.filtersOpen);
  const handle = useRouteHandle();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'), { noSsr: true });
  const isPhone = useMediaQuery(theme.breakpoints.down('sm'), { noSsr: true });

  return (
    <AppBar position="relative">
      <Toolbar sx={{ py: { xs: 0.5, md: 1 }, gap: { xs: 1, md: 3 } }}>
        {!isDesktop && (
          <MobileNavDrawer switchTo={handle?.switchTo} isPublic={handle?.public} sidebar={handle?.sidebar && sidebarPanels[handle.sidebar]} />
        )}

        {/* LOGO — ≥ 36px tall online (§2.3), clear space around it (§2.4) */}
        <Box
          component={RouterLink}
          to={handle?.public ? paths.vocab : `${paths.doc}${branchQuery}`}
          aria-label="Home"
          sx={{ display: 'flex', flexShrink: 0, p: { md: logoRules.clearSpace } }}
        >
          <Box
            component="img"
            src={config.branding.logoUrl ?? images.logo}
            alt=""
            sx={{ height: { xs: logoRules.minHeightPx, md: logoRules.appBarHeightPx }, width: 'auto' }}
          />
        </Box>

        {/* DIV1 */}
        <Stack spacing={0.5} sx={{ minWidth: 0 }}>
          {isDesktop && (
            <Stack direction="row" spacing={1}>
              {handle?.switchTo && (
                <Button component={RouterLink} to={`${handle.switchTo.to}${branchQuery}`} variant="nav" data-tour="view-switch">
                  {handle.switchTo.label}
                </Button>
              )}
              {!handle?.public && (
                <Button component={RouterLink} to={paths.vocab} variant="nav">
                  Vocab
                </Button>
              )}
              {config.branding.aboutUrl && (
                <Button component="a" href={config.branding.aboutUrl} target="_blank" rel="noreferrer" variant="nav">
                  About
                </Button>
              )}
            </Stack>
          )}
          {/* Guideline "Title" role; titles stay on one line (§5.2) */}
          <Typography variant="h1" noWrap sx={{ px: { md: 1 } }}>
            {handle?.title ?? config.branding.title}
          </Typography>
        </Stack>

        {/* SPACER */}
        <Box sx={{ flexGrow: 1 }} />

        {/* DIV2 */}
        <Stack
          direction={{ xs: 'row', sm: 'column' }}
          spacing={{ xs: 0.5, sm: 1 }}
          sx={{ alignItems: { xs: 'center', sm: 'flex-end' }, flexShrink: 0 }}
        >
          {/* Public pages (published vocabulary): nothing to sign in to, no branches */}
          {!handle?.public && (
            <>
              <AuthButton
                compact={isPhone}
                onTour={isDesktop && handle?.switchTo ? () => dispatch(tourRequested()) : undefined}
                onFilters={() => dispatch(filtersOpened(true))}
              />
              {filtersOpen && <FiltersDialog />}
              <BranchSwitcher compact={isPhone} />
            </>
          )}
        </Stack>
      </Toolbar>
    </AppBar>
  );
}
