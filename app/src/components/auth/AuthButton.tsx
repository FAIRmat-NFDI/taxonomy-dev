import { useState } from 'react';
import { Avatar, Button, IconButton, Link, ListItemIcon, ListItemText, Menu, MenuItem, Skeleton, Stack, Switch, Typography } from '@mui/material';
import { LogoutIcon, RunIcon } from '@/assets';
import { useAuth, useLoginOptions } from '@/hooks/useAuth';
import { SignInDialog } from './SignInDialog';
import type { SignInMode } from './signInConfig';

/**
 * "Login / Register" when anonymous (both open the sign-in dialog in the matching mode; "Register" only when the
 * backend offers sign-up);
 * avatar + username with a menu (guided tour, show deprecated, sign out) when signed in.
 * `compact` (phones): smaller text, avatar only.
 */
interface AuthButtonProps {
  compact?: boolean;
  onTour?: () => void;
  /** "Show deprecated" switch; the menu stays open when it is toggled. */
  deprecated?: { shown: boolean; onToggle: () => void };
}

export function AuthButton({ compact = false, onTour, deprecated }: AuthButtonProps) {
  const { user, providerLabel, resolving, signOut } = useAuth();
  const { data: options } = useLoginOptions();
  const [dialogMode, setDialogMode] = useState<SignInMode | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const textVariant = compact ? 'body2' : 'h6';

  if (resolving) return <Skeleton variant="text" width={compact ? 40 : 120} />;

  if (!user) {
    return (
      <>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline' }}>
          <Link component="button" variant={textVariant} color="text.primary" underline="hover" onClick={() => setDialogMode('signIn')}>
            Login
          </Link>
          {options?.registration && (
            <>
              <Typography variant={textVariant} color="text.disabled">
                /
              </Typography>
              <Link component="button" variant={textVariant} underline="hover" onClick={() => setDialogMode('signUp')}>
                Register
              </Link>
            </>
          )}
        </Stack>
        <SignInDialog mode={dialogMode} onModeChange={setDialogMode} onClose={() => setDialogMode(null)} />
      </>
    );
  }

  return (
    <>
      {compact ? (
        <IconButton onClick={(e) => setAnchor(e.currentTarget)} aria-haspopup="menu" aria-label={`Account: ${user.login}`}>
          <Avatar src={user.avatarUrl} alt={user.login} sx={{ width: 28, height: 28 }} />
        </IconButton>
      ) : (
        <Button
          color="inherit"
          onClick={(e) => setAnchor(e.currentTarget)}
          startIcon={<Avatar src={user.avatarUrl} alt={user.login} sx={{ width: 28, height: 28 }} />}
          aria-haspopup="menu"
        >
          {user.name ?? user.login}
        </Button>
      )}
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem disabled>
          <ListItemText primary={`@${user.login}`} secondary={providerLabel ? `via ${providerLabel}` : undefined} />
        </MenuItem>
        {onTour && (
          <MenuItem
            onClick={() => {
              setAnchor(null);
              onTour();
            }}
          >
            <ListItemIcon>
              <RunIcon fontSize="small" />
            </ListItemIcon>
            Guided tour
          </MenuItem>
        )}
        {deprecated && (
          <MenuItem role="menuitemcheckbox" aria-checked={deprecated.shown} onClick={deprecated.onToggle}>
            <ListItemIcon>
              <Switch size="small" checked={deprecated.shown} tabIndex={-1} slotProps={{ input: { 'aria-hidden': true } }} sx={{ ml: -1 }} />
            </ListItemIcon>
            Show deprecated
          </MenuItem>
        )}
        <MenuItem
          onClick={() => {
            setAnchor(null);
            void signOut();
          }}
        >
          <ListItemIcon>
            <LogoutIcon fontSize="small" />
          </ListItemIcon>
          Sign out
        </MenuItem>
      </Menu>
    </>
  );
}
