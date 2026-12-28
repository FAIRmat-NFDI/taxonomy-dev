import { parsePresets, type GraphPreset } from './rdf/presets';

// Default presets ship with the app for now; later they come from the backend (database) behind this same call.
const files = import.meta.glob<string>('./presets/*.ttl', { query: '?raw', import: 'default', eager: true });

/** The default (admin-configured) graph presets, in file then shape order. */
export function loadPresets(): Promise<GraphPreset[]> {
  return Promise.resolve(Object.values(files).flatMap((turtle) => parsePresets(turtle)));
}
