import { AppError, isAppError } from './errors';
import { getFile, getPublicFile } from './github/repository';
import type { LoadedSource } from './ontology';
import { formatOf, parseRdf, type RdfEngine } from './rdf/adaptor';
import { endRuleChain, parseInWorker, runSparql } from './rdf/sparql';
import type { GraphTriple } from './rdf/sparqlResult';
import { withPrefixes } from './rdf/sparqlResult';
import { EMPTY_STYLE, parseGraphStyle, type GraphStyle } from './rdf/presetStyle';
import { parseProfile, profileData, type Profile, type ProfileData } from './rdf/profile';
import { checkRule, MAX_PRESET_FILE, MAX_PRESET_TRIPLES, parsePresets, PRESET_BASE_IRI, RULE_TIMEOUT_MS, type GraphPreset } from './rdf/presets';
import builtInBase from './presets/base.jsonld?raw';
import builtInPresets from './presets/presets.jsonld?raw';
import type { ReadMode } from './types';

/** Where the presets came from: the ontology repository, or the app's built-in files (none in the repository). */
export type PresetOrigin = 'repository' | 'built-in';

export interface PresetSet {
  /** The base graph (default view) presets can add to. */
  base: GraphPreset;
  /** The chips, each with the base it adds to resolved. */
  presets: GraphPreset[];
  origin: { base: PresetOrigin; presets: PresetOrigin };
  /** What things are (kind shapes in the repository's base file); null = the OWL 2 code decides. */
  profile: Profile | null;
  /** The organisation's look on top of the default one (graph-presets/style.json); empty when it has none. */
  style: GraphStyle;
  /** A repository file that could not be used (the built-in one is used instead). */
  warning: string | null;
}

/** The files, next to the ontology file in its repository (same branch and commit). */
export const PRESET_FILES = { base: 'graph-presets/base.jsonld', presets: 'graph-presets/presets.jsonld', style: 'graph-presets/style.json' } as const;

const nextTo = (ontologyPath: string, file: string) => (ontologyPath.includes('/') ? `${ontologyPath.replace(/[^/]*$/, '')}${file}` : file);

/** A repository file's text, or null when the repository does not have it. */
async function readRepositoryFile(source: LoadedSource, read: ReadMode, path: string): Promise<string | null> {
  try {
    if (read === 'anonymous' && !source.commit) return null; // anonymous reads are pinned to a commit
    const file = read === 'anonymous' ? await getPublicFile(path, source.commit!, source.branch) : await getFile(path, source.branch);
    if (file.content.length > MAX_PRESET_FILE) throw new AppError('PARSE_ERROR', `${path} is larger than ${MAX_PRESET_FILE / 1024} KB.`);
    return file.content;
  } catch (e) {
    if (isAppError(e) && e.code === 'NOT_FOUND') return null;
    throw e;
  }
}

/**
 * The graph presets for an ontology: `graph-presets/base.jsonld` and `graph-presets/presets.jsonld` from its own
 * repository (so each organisation ships its own views), else the app's built-in ones (OWL base, NOMAD,
 * Taxonomy). A repository file that cannot be read or parsed falls back to the built-in one, with a warning.
 * Later the same call can read presets from the backend (database).
 */
export async function loadPresets(source: LoadedSource | null, read: ReadMode | null, engine: RdfEngine = parseInWorker): Promise<PresetSet> {
  // One slot per file, so the warning lists them in a fixed order (base, presets) however fast each loads.
  const warnings: Record<string, string> = {};
  const pick = async (file: string, builtIn: string) => {
    if (source && read) {
      const path = nextTo(source.path, file);
      try {
        const text = await readRepositoryFile(source, read, path);
        if (text !== null) {
          const triples = await parseRdf(text, formatOf(path) ?? 'jsonld', PRESET_BASE_IRI, engine);
          const presets = parsePresets(triples);
          if (presets.length) return { presets, origin: 'repository' as const, profile: parseProfile(triples) };
          warnings[file] = `${path} has no preset (sh:NodeShape with sh:rule).`;
        }
      } catch (e) {
        warnings[file] = `${path}: ${(e as Error).message}`;
      }
    }
    return { presets: parsePresets(await parseRdf(builtIn, 'jsonld', PRESET_BASE_IRI, engine)), origin: 'built-in' as const, profile: null };
  };
  const styleSheet = async (): Promise<GraphStyle> => {
    if (!source || !read) return EMPTY_STYLE;
    const path = nextTo(source.path, PRESET_FILES.style);
    try {
      const text = await readRepositoryFile(source, read, path);
      if (text === null) return EMPTY_STYLE;
      const { style, warnings: dropped } = parseGraphStyle(text);
      if (dropped.length) styleWarnings.push(`${path}: ${dropped.join('; ')}`);
      return style;
    } catch (e) {
      styleWarnings.push(`${path} not used: ${(e as Error).message}`);
      return EMPTY_STYLE;
    }
  };
  const styleWarnings: string[] = [];
  const [bases, chips, style] = await Promise.all([pick(PRESET_FILES.base, builtInBase), pick(PRESET_FILES.presets, builtInPresets), styleSheet()]);
  const base = bases.presets[0]!;
  const fileWarnings = [PRESET_FILES.base, PRESET_FILES.presets].flatMap((f) => warnings[f] ?? []);
  const notices = [...(fileWarnings.length ? [`Built-in graph presets used instead: ${fileWarnings.join(' · ')}`] : []), ...styleWarnings];
  return {
    base,
    presets: chips.presets.map((p) => ({ ...p, base: p.requires.includes(base.id) ? base : undefined })),
    origin: { base: bases.origin, presets: chips.origin },
    profile: bases.profile,
    style,
    warning: notices.length ? notices.join(' · ') : null,
  };
}

let chains = 0;

/**
 * Runs preset rules in order over a file version (SPARQL worker), as one chain: each rule also sees the triples
 * of the rules before it (SHACL-AF). Returns each rule's triples. Rules can come from
 * any repository, so: CONSTRUCT only, no SERVICE (no network calls), a time limit per rule and a triple cap.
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
