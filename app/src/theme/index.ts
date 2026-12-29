import './fonts';
import { config } from '@/config';
import { createAppTheme } from './createAppTheme';
import { fairmatBrand, withBranding } from './tokens';

/** Application theme: the FAIRmat brand (default) with this deployment's colours and font (config.branding). */
export const theme = createAppTheme({ brand: withBranding(fairmatBrand, config.branding) });

export { createAppTheme, type AppThemeOptions } from './createAppTheme';
export * from './tokens';
