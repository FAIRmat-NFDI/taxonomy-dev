import { describe, expect, it } from 'vitest';
import { appPresetsOnly } from './config';

describe('VITE_USE_DEFAULT_PRESET', () => {
  it('unset or true: the app\'s own presets only (the repository is not listed, so no warning); "false" reads the repository', () => {
    expect(appPresetsOnly(undefined)).toBe(true);
    expect(appPresetsOnly('')).toBe(true);
    expect(appPresetsOnly('true')).toBe(true);
    expect(appPresetsOnly('false')).toBe(false);
  });
});
