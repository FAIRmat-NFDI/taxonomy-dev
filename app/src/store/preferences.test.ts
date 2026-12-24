import { afterEach, describe, expect, it, vi } from 'vitest';
import { readShowDeprecated, writeShowDeprecated } from './preferences';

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

describe('show deprecated preference', () => {
  it('hides deprecated entries until this browser switches them on', () => {
    stubBrowser();
    expect(readShowDeprecated()).toBe(false);
    writeShowDeprecated(true);
    expect(readShowDeprecated()).toBe(true);
    writeShowDeprecated(false);
    expect(readShowDeprecated()).toBe(false);
  });

  it('keeps the cookie a year, Secure on https only', () => {
    expect(stubBrowser()[0]).toBeUndefined();
    writeShowDeprecated(false);
    const https = stubBrowser('https:');
    writeShowDeprecated(false);
    expect(https[0]).toBe(`tp_show_deprecated=0; Path=/; Max-Age=${365 * 24 * 60 * 60}; SameSite=Lax; Secure`);
  });

  it('hides them when there is no browser (tests, server)', () => {
    expect(readShowDeprecated()).toBe(false);
  });
});
