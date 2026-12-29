import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFacets, writeFacets } from './preferences';

/** Minimal cookie jar: assigning adds a cookie, reading returns only name=value pairs (like a browser). */
function stubBrowser(protocol = 'http:') {
  const jar = new Map<string, string>([['other', '1']]);
  const written: string[] = [];
  vi.stubGlobal('document', {
    get cookie() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(value: string) {
      written.push(value);
      const [k, v] = value.split('; ')[0]!.split('=');
      jar.set(k!, v!);
    },
  });
  vi.stubGlobal('window', { location: { protocol } });
  return written;
}

afterEach(() => vi.unstubAllGlobals());

describe('facet preference', () => {
  it('none: the view\'s defaults; a choice is remembered, Reset clears it', () => {
    stubBrowser();
    expect(readFacets()).toEqual({ off: null, columns: {} });
    writeFacets({ off: [], columns: { lang: 'de' } });
    expect(readFacets()).toEqual({ off: [], columns: { lang: 'de' } });
    writeFacets({ off: null, columns: {} });
    expect(readFacets()).toEqual({ off: null, columns: {} });
  });

  it('keeps the cookie a year, Secure on https only', () => {
    expect(stubBrowser()[0]).toBeUndefined();
    const https = stubBrowser('https:');
    writeFacets({ off: ['Deprecated'], columns: {} });
    expect(https[0]).toBe(`tp_facets=${encodeURIComponent('{"off":["Deprecated"],"columns":{}}')}; Path=/; Max-Age=${365 * 24 * 60 * 60}; SameSite=Lax; Secure`);
  });

  it('a cookie it cannot read (or no browser) gives the defaults', () => {
    expect(readFacets()).toEqual({ off: null, columns: {} });
    stubBrowser();
    document.cookie = 'tp_facets=%7Bnot json';
    expect(readFacets()).toEqual({ off: null, columns: {} });
    document.cookie = `tp_facets=${encodeURIComponent('{"off":[1],"columns":{"lang":2,"x":"y"}}')}`;
    expect(readFacets()).toEqual({ off: null, columns: { x: 'y' } });
  });
});
