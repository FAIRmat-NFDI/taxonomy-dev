import { afterEach, describe, expect, it, vi } from 'vitest';
import { readLanguage, writeLanguage } from './preferences';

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

describe('language preference', () => {
  it('none: the data\'s most common language; a pick is remembered, Reset clears it', () => {
    stubBrowser();
    expect(readLanguage()).toBeNull();
    writeLanguage('de');
    expect(readLanguage()).toBe('de');
    writeLanguage(null);
    expect(readLanguage()).toBeNull();
  });

  it('keeps the cookie a year, Secure on https only', () => {
    expect(stubBrowser()[0]).toBeUndefined();
    const https = stubBrowser('https:');
    writeLanguage('en-GB');
    expect(https[0]).toBe(`tp_lang=en-GB; Path=/; Max-Age=${365 * 24 * 60 * 60}; SameSite=Lax; Secure`);
  });

  it('a cookie that is no language tag (or no browser) gives none', () => {
    expect(readLanguage()).toBeNull();
    stubBrowser();
    document.cookie = 'tp_lang=%7Bnot a tag';
    expect(readLanguage()).toBeNull();
    document.cookie = 'tp_lang=%E0%A4%A';
    expect(readLanguage()).toBeNull();
  });
});
