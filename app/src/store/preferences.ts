/**
 * View preferences of this browser, as cookies kept for a year (no personal data, like the tour cookies).
 * Read once at start-up; changed from the account menu.
 */
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const SHOW_DEPRECATED = 'tp_show_deprecated';

/** Deprecated entries are hidden unless this browser switched them on. */
export function readShowDeprecated(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie.split('; ').includes(`${SHOW_DEPRECATED}=1`);
}

export function writeShowDeprecated(show: boolean): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${SHOW_DEPRECATED}=${show ? 1 : 0}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax${secure}`;
}
