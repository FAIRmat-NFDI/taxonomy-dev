import { afterEach, describe, expect, it, vi } from 'vitest';

describe('config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('opens the develop branch of the ontology when no branch is configured', async () => {
    vi.stubEnv('VITE_GH_BRANCH', '');
    const { config } = await import('./config');
    expect(config.source.branch).toBe('develop');
  });
});
