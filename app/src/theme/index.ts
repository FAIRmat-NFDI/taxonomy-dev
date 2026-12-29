import './fonts';
import { config } from '@/config';
import { createAppTheme } from './createAppTheme';
import { nomadBrand, withBranding } from './tokens';

/** Application theme: the default brand with this deployment's colours and font (config.branding). */
export const theme = createAppTheme({ brand: withBranding(nomadBrand, config.branding) });

export { createAppTheme, type AppThemeOptions } from './createAppTheme';
export * from './tokens';
