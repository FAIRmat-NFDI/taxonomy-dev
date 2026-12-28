import { parsePresets, type GraphPreset } from './rdf/presets';

// Default presets ship with the app for now; later they come from the backend (database) behind this same call.
// presets/*.ttl are the chips; presets/base/*.ttl are base graphs a preset can add to (dcterms:requires).
const files = import.meta.glob<string>('./presets/*.ttl', { query: '?raw', import: 'default', eager: true });
const baseFiles = import.meta.glob<string>('./presets/base/*.ttl', { query: '?raw', import: 'default', eager: true });

/** The default (admin-configured) graph presets, in file then shape order, each with the base it adds to. */
export function loadPresets(): Promise<GraphPreset[]> {
  const bases = Object.values(baseFiles).flatMap((turtle) => parsePresets(turtle));
  const presets = Object.values(files).flatMap((turtle) => parsePresets(turtle));
  return Promise.resolve(presets.map((p) => ({ ...p, base: bases.find((b) => p.requires.includes(b.id)) })));
}
