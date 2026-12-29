import { describe, expect, it } from 'vitest';
import { readBranding } from './config';

describe('readBranding: an institute\'s title, logo, About link, colours and font', () => {
  it('defaults: "Ontology", the bundled logo, no About button, the default brand', () => {
    expect(readBranding({})).toEqual({ title: 'Ontology', logoUrl: null, aboutUrl: null, primaryColor: null, secondaryColor: null, fontFamily: null });
  });

  it('takes the values that are set', () => {
    const b = readBranding({
      VITE_APP_TITLE: ' FAIRTaxonomy ',
      VITE_LOGO_URL: 'https://institute.example/logo.svg',
      VITE_ABOUT_URL: 'https://www.fairmat-nfdi.eu/fairmat',
      VITE_PRIMARY_COLOR: '#123ABC',
      VITE_SECONDARY_COLOR: '#0a0',
      VITE_FONT_FAMILY: '"Source Sans 3", Arial',
    });
    expect(b).toEqual({
      title: 'FAIRTaxonomy',
      logoUrl: 'https://institute.example/logo.svg',
      aboutUrl: 'https://www.fairmat-nfdi.eu/fairmat',
      primaryColor: '#123ABC',
      secondaryColor: '#0a0',
      fontFamily: '"Source Sans 3", Arial',
    });
  });

  it('logo: a local file (served by the app) or an https URL', () => {
    expect(readBranding({ VITE_LOGO_URL: '/branding/logo.svg' }).logoUrl).toBe('/branding/logo.svg');
    expect(readBranding({ VITE_LOGO_URL: 'https://cdn.example/l.png' }).logoUrl).toBe('https://cdn.example/l.png');
  });

  it('refuses unsafe or broken values (the default is used)', () => {
    for (const logo of ['javascript:alert(1)', 'data:image/svg+xml,<svg/>', 'http://plain.example/l.svg', '//other.example/l.svg', 'logo.svg']) {
      expect(readBranding({ VITE_LOGO_URL: logo }).logoUrl).toBeNull();
    }
    expect(readBranding({ VITE_ABOUT_URL: 'javascript:alert(1)' }).aboutUrl).toBeNull();
    expect(readBranding({ VITE_ABOUT_URL: '/about' }).aboutUrl).toBeNull();
    expect(readBranding({ VITE_PRIMARY_COLOR: 'blue' }).primaryColor).toBeNull(); // a typo must not break createTheme
    expect(readBranding({ VITE_SECONDARY_COLOR: '#12345' }).secondaryColor).toBeNull();
    expect(readBranding({ VITE_FONT_FAMILY: 'Arial; } body { display: none' }).fontFamily).toBeNull();
    expect(readBranding({ VITE_APP_TITLE: '   ' }).title).toBe('Ontology');
  });
});
