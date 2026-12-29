/**
 * View preferences of this browser, as cookies kept for a year (no personal data, like the tour cookies).
 * Read once at start-up; changed from the Filters dialog.
 */
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const FACETS = 'tp_facets';

/** The facet choice (chip labels off, picked column values); `off` null = the view's defaults. */
export interface StoredFacets {
  off: string[] | null;
  columns: Record<string, string>;
}

const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** This browser's facet choice, or the view's defaults when there is none (or it cannot be read). */
export function readFacets(): StoredFacets {
  const none: StoredFacets = { off: null, columns: {} };
  if (typeof document === 'undefined') return none;
  const raw = document.cookie.split('; ').find((c) => c.startsWith(`${FACETS}=`));
  if (!raw) return none;
  try {
    const v = JSON.parse(decodeURIComponent(raw.slice(FACETS.length + 1))) as { off?: unknown; columns?: unknown };
    const columns = v.columns && typeof v.columns === 'object' && !Array.isArray(v.columns) ? Object.fromEntries(Object.entries(v.columns).filter(([, x]) => typeof x === 'string')) : {};
    return { off: isTexts(v.off) ? v.off : null, columns: columns as Record<string, string> };
  } catch {
    return none;
  }
}

/** Remembers the choice; the defaults again clear the cookie. */
export function writeFacets(facets: StoredFacets): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  const reset = facets.off === null && !Object.keys(facets.columns).length;
  document.cookie = `${FACETS}=${reset ? '' : encodeURIComponent(JSON.stringify(facets))}; Path=/; Max-Age=${reset ? 0 : ONE_YEAR_SECONDS}; SameSite=Lax${secure}`;
}
