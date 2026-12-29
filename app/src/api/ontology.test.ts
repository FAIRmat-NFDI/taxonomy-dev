import type { OntologyModel } from './types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/config', () => ({
  config: {
    source: { owner: 'FAIRmat-NFDI', repo: 'onto', branch: 'main', path: 'main.ttl' },
    access: { protectedBranchesRequireLogin: true },
    apiBaseUrl: 'https://api.example.org',
    githubApiUrl: 'https://api.github.com',
    githubRawUrl: 'https://raw.githubusercontent.com',
  },
}));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);
vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const rateLimited = () =>
  Promise.resolve(new Response('{"message":"API rate limit exceeded"}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }));
const TTL = '@prefix : <https://example.org/o#> .\n:A a <http://www.w3.org/2002/07/owl#Class> .\n';

// The SPARQL worker loads the file in the browser; here the same adaptor and line query run on node's Oxigraph.
const modelFromTurtle = vi.fn<(text: string, version: string) => Promise<OntologyModel>>(async (text) => (await (await import('./rdf/runView.testing')).loadFile(text)).model);
vi.mock('./rdf/engine', () => ({ modelFromTurtle }));

const { loadOntology } = await import('./ontology');
const { spansOf } = await import('./rdf/lines');
const urls = () => fetchMock.mock.calls.map(([u, init]) => ({ url: String(u), auth: init?.headers?.Authorization as string | undefined }));

describe('loadOntology', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    modelFromTurtle.mockClear();
    stored.clear();
  });

  it('public, unprotected branch: no token, raw file pinned to the head commit', async () => {
    fetchMock
      .mockReturnValueOnce(json({ name: 'main', protected: false, commit: { sha: 'abc' } }))
      .mockReturnValueOnce(Promise.resolve(new Response(TTL)));
    const result = await loadOntology({ branch: 'main', signedIn: false });

    expect(result.status).toBe('ready');
    expect(result.access).toEqual({ read: 'anonymous', canComment: false, reason: 'public-branch' });
    expect(urls()).toEqual([
      { url: 'https://api.github.com/repos/FAIRmat-NFDI/onto/branches/main', auth: undefined },
      { url: 'https://raw.githubusercontent.com/FAIRmat-NFDI/onto/abc/main.ttl', auth: undefined },
    ]);
    expect(result.status === 'ready' && spansOf(result.model, 'https://example.org/o#A')).toEqual([{ start: 2, end: 2 }]);
    // The same version key as the views' queries (branch@commit), so the worker loads the file once.
    expect(modelFromTurtle).toHaveBeenLastCalledWith(TTL, 'main@abc');
  });

  it('protected branch, signed out: stops before reading the file', async () => {
    fetchMock.mockReturnValueOnce(json({ name: 'main', protected: true, commit: { sha: 'abc' } }));
    const result = await loadOntology({ branch: 'main', signedIn: false });
    expect(result).toMatchObject({ status: 'login-required', access: { reason: 'protected-branch' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('private repository: anonymous probe 404 → login required', async () => {
    fetchMock.mockReturnValueOnce(json({ message: 'Not Found' }, 404));
    const result = await loadOntology({ branch: 'main', signedIn: false });
    expect(result).toMatchObject({ status: 'login-required', access: { reason: 'restricted-repository' } });
  });

  it('rate limited, signed in: reads through the backend', async () => {
    fetchMock.mockReturnValueOnce(rateLimited()).mockReturnValueOnce(json({ type: 'file', path: 'main.ttl', sha: 's', content: btoa(TTL) }));
    const result = await loadOntology({ branch: 'main', signedIn: true });
    expect(result).toMatchObject({ status: 'ready', access: { read: 'authenticated', canComment: true } });
  });

  it('rate limited, signed out: uses the last known state of the branch', async () => {
    fetchMock
      .mockReturnValueOnce(json({ name: 'main', protected: false, commit: { sha: 'abc' } }))
      .mockReturnValueOnce(Promise.resolve(new Response(TTL)))
      .mockReturnValueOnce(rateLimited())
      .mockReturnValueOnce(Promise.resolve(new Response(TTL)));
    await loadOntology({ branch: 'main', signedIn: false });
    const result = await loadOntology({ branch: 'main', signedIn: false });
    expect(result).toMatchObject({ status: 'ready', source: { commit: 'abc' } });
  });

  it('rate limited, signed out: a branch known to be protected still needs a login', async () => {
    fetchMock.mockReturnValueOnce(json({ name: 'main', protected: true, commit: { sha: 'abc' } })).mockReturnValueOnce(rateLimited());
    await loadOntology({ branch: 'main', signedIn: false });
    const result = await loadOntology({ branch: 'main', signedIn: false });
    expect(result).toMatchObject({ status: 'login-required', access: { reason: 'protected-branch' } });
  });

  it('rate limited on the first visit: says to log in or wait', async () => {
    fetchMock.mockReturnValueOnce(rateLimited());
    await expect(loadOntology({ branch: 'main', signedIn: false })).rejects.toMatchObject({ code: 'RATE_LIMITED', message: expect.stringContaining('Log in') });
  });
});
