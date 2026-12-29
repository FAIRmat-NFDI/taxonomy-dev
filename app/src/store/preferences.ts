/**
 * View preferences of this browser, as cookies kept for a year (no personal data, like the tour cookies).
 * Read once at start-up; changed from the Filters dialog. The filters themselves are in the URL (?with=).
 */
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const LANG = 'tp_lang';

/** The language picked in the Filters dialog, or null (the data's most common one) when none is (or it cannot be read). */
export function readLanguage(): string | null {
  if (typeof document === 'undefined') return null;
  const raw = document.cookie.split('; ').find((c) => c.startsWith(`${LANG}=`));
  if (!raw) return null;
  try {
    const value = decodeURIComponent(raw.slice(LANG.length + 1));
    return /^[A-Za-z]{1,8}(-[A-Za-z0-9]{1,8})*$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** Remembers the language; null (Reset) clears the cookie. */
export function writeLanguage(lang: string | null): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${LANG}=${lang ? encodeURIComponent(lang) : ''}; Path=/; Max-Age=${lang ? ONE_YEAR_SECONDS : 0}; SameSite=Lax${secure}`;
}
