import { afterEach, describe, expect, it, vi } from 'vitest';
import { appPresetsOnly } from './config';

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


describe('VITE_USE_DEFAULT_PRESET', () => {
  it('unset or true: the app\'s own presets only (the repository is not listed, so no warning); "false" reads the repository', () => {
    expect(appPresetsOnly(undefined)).toBe(true);
    expect(appPresetsOnly('')).toBe(true);
    expect(appPresetsOnly('true')).toBe(true);
    expect(appPresetsOnly('false')).toBe(false);
  });
});
