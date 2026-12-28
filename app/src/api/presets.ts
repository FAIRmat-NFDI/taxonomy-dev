import { AppError } from './errors';
import { parseRdf, type RdfEngine } from './rdf/adaptor';
import { endRuleChain, parseInWorker, runSparql } from './rdf/sparql';
import type { GraphTriple } from './rdf/sparqlResult';
import { withPrefixes } from './rdf/sparqlResult';
import { parseGraphStyle, type GraphStyle } from './rdf/presetStyle';
import { parseProfile, profileData, type Profile, type ProfileData } from './rdf/profile';
import { checkRule, MAX_PRESET_TRIPLES, parsePresets, PRESET_BASE_IRI, RULE_TIMEOUT_MS, type GraphPreset } from './rdf/presets';
import baseFile from './presets/base.jsonld?raw';
import presetsFile from './presets/presets.jsonld?raw';
import styleFile from './presets/style.css?raw';

export interface PresetSet {
  /** The base graph (default view) presets can add to. */
  base: GraphPreset;
  /** The chips, each with the base it adds to resolved. */
  presets: GraphPreset[];
  /** What things are (kind shapes in base.jsonld); null = the OWL 2 code decides. */
  profile: Profile | null;
  /** The look on top of the default one (style.css). */
  style: GraphStyle;
  /** Parts of style.css that were dropped. */
  warning: string | null;
}

/** The preset files' texts: the app's own, in src/api/presets/ (the ontology repository holds only the ontology). */
export interface PresetFiles {
  base: string;
  presets: string;
  style: string;
}

export const APP_PRESET_FILES: PresetFiles = { base: baseFile, presets: presetsFile, style: styleFile };

/**
 * The graph presets: the app's base view (base.jsonld, optionally with a profile), the preset chips
 * (presets.jsonld) and the look (style.css), all in src/api/presets/ and reviewed like the rest of the app.
 * Later the same call can read presets from the backend (database).
 */
export async function loadPresets(engine: RdfEngine = parseInWorker, files: PresetFiles = APP_PRESET_FILES): Promise<PresetSet> {
  const baseTriples = await parseRdf(files.base, 'jsonld', PRESET_BASE_IRI, engine);
  const base = parsePresets(baseTriples)[0];
  if (!base) throw new AppError('PARSE_ERROR', 'base.jsonld has no view (sh:NodeShape with sh:rule).');
  const presets = parsePresets(await parseRdf(files.presets, 'jsonld', PRESET_BASE_IRI, engine));
  const { style, warnings } = parseGraphStyle(files.style);
  return {
    base,
    presets: presets.map((p) => ({ ...p, base: p.requires.includes(base.id) ? base : undefined })),
    profile: parseProfile(baseTriples),
    style,
    warning: warnings.length ? `style.css: ${warnings.join('; ')}` : null,
  };
}

let chains = 0;

/**
 * Runs preset rules in order over a file version (SPARQL worker), as one chain: each rule also sees the triples
 * of the rules before it (SHACL-AF). Returns each rule's triples. Safety net for the rules: CONSTRUCT only, no
 * SERVICE (no network calls), a time limit per rule and a triple cap.
 */
export async function runPresetRules(rules: string[], text: string, version: string, prefixes: Record<string, string>): Promise<GraphTriple[][]> {
  const perRule: GraphTriple[][] = [];
  let total = 0;
  const chain = `run-${chains++}`;
  try {
    for (const [i, rule] of rules.entries()) {
      const problem = checkRule(rule);
      if (problem) throw new AppError('PARSE_ERROR', `Rule ${i + 1}: ${problem}`);
      const result = await runSparql(text, version, withPrefixes(rule, prefixes), RULE_TIMEOUT_MS, chain);
      if (result.kind !== 'construct') throw new AppError('PARSE_ERROR', `Rule ${i + 1}: only CONSTRUCT queries can draw a graph.`);
      perRule.push(result.triples);
      total += result.triples.length;
      if (total > MAX_PRESET_TRIPLES) throw new AppError('PARSE_ERROR', `More than ${MAX_PRESET_TRIPLES.toLocaleString('en')} triples: too many to draw.`);
    }
  } finally {
    endRuleChain(chain);
  }
  return perRule;
}

/**
 * What a profile says about one file version: each thing's kind (the first kind shape it matches, in
 * sh:order), name, whether it is deprecated, and what the file defines. Runs as SPARQL in the worker.
 */
export function runProfile(profile: Profile, text: string, version: string): Promise<ProfileData> {
  return profileData(profile, async (query) => {
    const result = await runSparql(text, version, query, RULE_TIMEOUT_MS);
    return result.kind === 'construct' ? result.triples : [];
  });
}
