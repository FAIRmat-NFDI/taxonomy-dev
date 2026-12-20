import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTourSeen, markTourSeen } from './tourSeen';

/** Minimal cookie jar: assigning adds a cookie, reading returns only name=value pairs (like a browser). */
function stubBrowser({ protocol = 'http:', cookieEnabled = true } = {}) {
  const written: string[] = [];
  vi.stubGlobal('document', {
    get cookie() {
      return ['other=1', ...written.map((c) => c.split('; ')[0])].join('; ');
    },
    set cookie(value: string) {
      written.push(value);
    },
  });
  vi.stubGlobal('navigator', { cookieEnabled });
  vi.stubGlobal('window', { location: { protocol } });
  return written;
}

afterEach(() => vi.unstubAllGlobals());

describe('tour cookies', () => {
  it('remembers each view on its own', () => {
    stubBrowser();
    expect(isTourSeen('doc')).toBe(false);
    markTourSeen('doc');
    expect(isTourSeen('doc')).toBe(true);
    expect(isTourSeen('graph')).toBe(false);
  });

  it('is Secure on https only', () => {
    const http = stubBrowser();
    markTourSeen('doc');
    expect(http[0]).not.toContain('Secure');
    const https = stubBrowser({ protocol: 'https:' });
    markTourSeen('doc');
    expect(https[0]).toContain('; Secure');
  });

  it('does not show the tour on every visit when cookies are blocked', () => {
    stubBrowser({ cookieEnabled: false });
    expect(isTourSeen('doc')).toBe(true);
  });
});
