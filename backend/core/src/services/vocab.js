import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import jsonld from 'jsonld';
import { DataFactory, Parser, Store, Writer } from 'n3';
import { embedBlankNodes, nestedTurtle, toRdfXml } from '../lib/rdfSerialize.js';

/**
 * The published vocabulary (/vocab): one version of the ontology file, parsed once and kept in memory.
 * Every request is a lookup — no parsing and no GitHub call per request.
 *
 *   source  VOCAB_FILE (a local file), or VOCAB_REPO + VOCAB_REF + VOCAB_PATH on GitHub
 *           (via the GitHub App when configured — works for private repositories —, else raw.githubusercontent.com)
 *   reload  every VOCAB_REFRESH_SECONDS, and on a signed GitHub webhook (POST /vocab/_reload).
 *           Checks are conditional (If-None-Match → 304; GitHub doesn't count those against the rate limit) and an
 *           unchanged file is not parsed again, so a short interval is cheap and keeps every replica in step —
 *           the webhook only reaches one of them.
 *
 * A term's description = its axioms, as the OWL API defines "the axioms of an entity" (what Protégé shows
 * in a class description), not everything that merely mentions it:
 *   - its own triples plus the anonymous structures they point to (Concise Bounded Description),
 *   - symmetric axioms written on the other side (Y equivalentClass / disjointWith / inverseOf / sameAs … X),
 *   - n-ary axioms listing it (AllDisjointClasses, AllDisjointProperties, AllDifferent),
 *   - annotations on its axioms (owl:Axiom with owl:annotatedSource X) and negative property assertions about it.
 * Usage by other entities (sub classes, domain/range, restrictions elsewhere) is left to the HTML page,
 * SPARQL and the whole file. Turtle and JSON-LD nest the anonymous structures, like hand-written Turtle.
 */
const { namedNode } = DataFactory;

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const LABELS = ['http://www.w3.org/2004/02/skos/core#prefLabel', 'http://www.w3.org/2000/01/rdf-schema#label'];
const DESCRIPTIONS = [
  'http://www.w3.org/2004/02/skos/core#definition',
  'http://www.w3.org/2000/01/rdf-schema#comment',
  'http://purl.org/dc/terms/description',
];
const OWL = 'http://www.w3.org/2002/07/owl#';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const OWL_ONTOLOGY = `${OWL}Ontology`;
const RDF_FIRST = `${RDF}first`;
const RDF_REST = `${RDF}rest`;
/** Axioms that hold for both sides, wherever they are written. */
const SYMMETRIC = ['equivalentClass', 'disjointWith', 'equivalentProperty', 'propertyDisjointWith', 'inverseOf', 'sameAs', 'differentFrom'].map((l) => `${OWL}${l}`);
/** n-ary axioms: [] a owl:AllDisjointClasses ; owl:members ( … ) */
const NARY_TYPES = new Set(['AllDisjointClasses', 'AllDisjointProperties', 'AllDifferent'].map((l) => `${OWL}${l}`));
const NARY_LISTS = [`${OWL}members`, `${OWL}distinctMembers`];

/** Media types served, by short name. */
export const FORMATS = {
  ttl: { type: 'text/turtle', ext: 'ttl' },
  jsonld: { type: 'application/ld+json', ext: 'jsonld' },
  nt: { type: 'application/n-triples', ext: 'nt' },
  owl: { type: 'application/rdf+xml', ext: 'owl' },
};

/** Namespace of an IRI (up to and including the last # or /). */
const namespaceOf = (iri) => iri.slice(0, Math.max(iri.lastIndexOf('#'), iri.lastIndexOf('/')) + 1);

/** Most common namespace of the typed IRIs — the vocabulary's own namespace when none is configured. */
function detectBaseIri(store) {
  const counts = new Map();
  for (const q of store.getQuads(null, namedNode(RDF_TYPE), null, null)) {
    if (q.subject.termType !== 'NamedNode') continue;
    const ns = namespaceOf(q.subject.value);
    counts.set(ns, (counts.get(ns) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

/** Parses Turtle → { store, prefixes } (N3.js, the same parser the web app uses). */
function parseTurtle(text, baseIRI) {
  return new Promise((resolve, reject) => {
    const store = new Store();
    new Parser({ baseIRI }).parse(text, (error, quad, prefixes) => {
      if (error) reject(error);
      else if (quad) store.addQuad(quad);
      else resolve({ store, prefixes: Object.fromEntries(Object.entries(prefixes ?? {}).map(([k, v]) => [k, typeof v === 'string' ? v : v.value])) });
    });
  });
}

/** Builds the in-memory index of one version of the file. */
export async function buildVocabulary(text, { baseIri: configuredBase, source } = {}) {
  const { store, prefixes } = await parseTurtle(text);
  const baseIri = configuredBase || detectBaseIri(store);
  const ontology = store.getQuads(null, namedNode(RDF_TYPE), namedNode(OWL_ONTOLOGY), null)[0]?.subject.value;

  // Terms of the vocabulary's own namespace, addressable as /vocab/<local name>.
  const terms = new Map();
  for (const subject of store.getSubjects(null, null, null)) {
    if (subject.termType !== 'NamedNode' || !subject.value.startsWith(baseIri)) continue;
    const local = subject.value.slice(baseIri.length);
    if (local && !local.includes('/') && !local.includes('#')) terms.set(local, subject.value);
  }

  const first = (iri, predicates) => {
    for (const p of predicates) {
      const objects = store.getObjects(namedNode(iri), namedNode(p), null);
      const en = objects.find((o) => o.language === 'en') ?? objects.find((o) => !o.language) ?? objects[0];
      if (en) return en.value;
    }
    return undefined;
  };

  /** The blank node is not inside another structure (an axiom of its own: AllDisjointClasses, owl:Axiom, GCI …). */
  const topLevel = (node) => store.countQuads(null, null, node, null) === 0;

  /** Head of the RDF list that contains this cell. */
  function listHead(cell) {
    const seen = new Set();
    for (let current = cell; ; ) {
      const prev = store.getQuads(null, namedNode(RDF_REST), current, null)[0]?.subject;
      if (!prev || seen.has(prev.value)) return current;
      seen.add(prev.value);
      current = prev;
    }
  }

  /** The axioms of one entity (see the module comment). */
  function describe(iri) {
    const node = namedNode(iri);
    const out = new Store();
    const visited = new Set();
    const closure = (subject) => {
      for (const q of store.getQuads(subject, null, null, null)) {
        out.addQuad(q);
        if (q.object.termType === 'BlankNode' && !visited.has(q.object.value)) {
          visited.add(q.object.value);
          closure(q.object);
        }
      }
    };
    const addAxiom = (blank) => {
      if (visited.has(blank.value)) return;
      visited.add(blank.value);
      closure(blank);
    };

    closure(node);
    for (const p of SYMMETRIC) {
      for (const q of store.getQuads(null, namedNode(p), node, null)) {
        if (q.subject.termType === 'BlankNode') {
          if (topLevel(q.subject)) addAxiom(q.subject); // e.g. a GCI: [ restriction ] equivalentClass X
        } else out.addQuad(q);
      }
    }
    for (const cell of store.getSubjects(namedNode(RDF_FIRST), node, null)) {
      const head = listHead(cell);
      for (const p of NARY_LISTS) {
        for (const axiom of store.getSubjects(namedNode(p), head, null)) {
          if (store.getObjects(axiom, namedNode(RDF_TYPE), null).some((t) => NARY_TYPES.has(t.value))) addAxiom(axiom);
        }
      }
    }
    for (const p of ['annotatedSource', 'sourceIndividual']) {
      for (const axiom of store.getSubjects(namedNode(`${OWL}${p}`), node, null)) if (axiom.termType === 'BlankNode') addAxiom(axiom);
    }
    // Annotations on symmetric axioms written on the other side (Y disjointWith X, annotated on Y)
    for (const axiom of store.getSubjects(namedNode(`${OWL}annotatedTarget`), node, null)) {
      const property = store.getObjects(axiom, namedNode(`${OWL}annotatedProperty`), null)[0]?.value;
      if (axiom.termType === 'BlankNode' && SYMMETRIC.includes(property)) addAxiom(axiom);
    }
    return out.getQuads(null, null, null, null);
  }

  const cache = new Map();
  async function serialize(key, quads, format) {
    const cacheKey = `${key}\u0000${format}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    let body;
    if (format === 'jsonld') {
      const nquads = await write(quads, { format: 'N-Quads' });
      const expanded = await jsonld.fromRDF(nquads, { format: 'application/n-quads' });
      // JSON-LD terms cannot be empty: the default (":") prefix becomes @vocab-free full IRIs.
      const context = Object.fromEntries(Object.entries(prefixes).filter(([p]) => p !== ''));
      body = JSON.stringify(embedBlankNodes(await jsonld.compact(expanded, { '@context': context })), null, 2);
    } else if (format === 'nt') {
      body = await write(quads, { format: 'N-Triples' });
    } else if (format === 'owl') {
      body = toRdfXml(quads, prefixes);
    } else {
      body = nestedTurtle(quads, prefixes);
    }
    cache.set(cacheKey, body);
    return body;
  }

  const all = store.getQuads(null, null, null, null);
  return {
    baseIri,
    ontology,
    source,
    prefixes,
    loadedAt: new Date().toISOString(),
    etag: contentHash(text),
    tripleCount: store.size,
    terms,
    /** IRI of a local name, or undefined. */
    iriOf: (local) => terms.get(local),
    meta: (iri) => ({ iri, label: first(iri, LABELS) ?? iri.slice(baseIri.length), description: first(iri, DESCRIPTIONS) }),
    /** Serialized description of one term. */
    term: (iri, format) => serialize(iri, describe(iri), format),
    /** The quads of one term's description (tests, tooling). */
    describe,
    /** The whole file in another format (Turtle = as published). */
    whole: (format) => (format === 'ttl' ? Promise.resolve(text) : serialize('*', all, format)),
  };
}

/** Version tag of a file's text (the public ETag of /vocab). */
const contentHash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

function write(quads, options) {
  return new Promise((resolve, reject) => {
    const writer = new Writer(options);
    writer.addQuads(quads);
    writer.end((error, result) => (error ? reject(error) : resolve(result)));
  });
}

/** Loads (and periodically reloads) the vocabulary from its source. */
export function createVocabService(config, { githubApp, fetchImpl = fetch } = {}) {
  let current = null;
  let lastError = null;
  let timer = null;
  /** ETag of the last download, for conditional requests. */
  let remoteEtag = null;

  /** The file's text, or null when it has not changed since the last download (HTTP 304). */
  async function fetchText() {
    const { file, repo, ref, path } = config;
    if (file) return readFile(file, 'utf8');
    const [owner, name] = repo.split('/');
    const conditional = remoteEtag && current ? { 'If-None-Match': remoteEtag } : {};
    let res;
    if (githubApp?.configured) {
      const token = await githubApp.installationToken(owner, name);
      res = await fetchImpl(`${config.githubApiUrl}/repos/${owner}/${name}/contents/${encodeURI(path)}?ref=${encodeURIComponent(ref)}`, {
        headers: { Accept: 'application/vnd.github.raw', Authorization: `Bearer ${token}`, 'User-Agent': 'fairtaxonomy-backend', ...conditional },
      });
    } else {
      res = await fetchImpl(`https://raw.githubusercontent.com/${owner}/${name}/${encodeURIComponent(ref)}/${encodeURI(path)}`, { headers: conditional });
    }
    if (res.status === 304) return null;
    if (!res.ok) throw new Error(`${githubApp?.configured ? 'GitHub' : 'raw.githubusercontent.com'} returned ${res.status} for ${repo}@${ref}:${path}`);
    remoteEtag = res.headers.get('etag');
    return res.text();
  }

  async function reload() {
    try {
      const text = await fetchText();
      if (text === null || (current && current.etag === contentHash(text))) {
        lastError = null; // unchanged: nothing to rebuild
        return current;
      }
      const source = config.file ? { file: config.file } : { repo: config.repo, ref: config.ref, path: config.path };
      current = await buildVocabulary(text, { baseIri: config.baseIri, source });
      lastError = null;
      console.log(`[vocab] loaded ${current.tripleCount} triples, ${current.terms.size} terms (${current.etag})`);
    } catch (e) {
      lastError = e.message; // keep serving the last good version
      console.error(`[vocab] reload failed: ${e.message}`);
    }
    return current;
  }

  return {
    enabled: Boolean(config.file || config.repo),
    get: () => current,
    status: () => ({
      ready: Boolean(current),
      source: current?.source,
      baseIri: current?.baseIri,
      ontology: current?.ontology,
      loadedAt: current?.loadedAt,
      etag: current?.etag,
      triples: current?.tripleCount,
      terms: current?.terms.size,
      error: lastError,
    }),
    reload,
    start() {
      void reload();
      if (config.refreshSeconds > 0) {
        timer = setInterval(() => void reload(), config.refreshSeconds * 1000);
        timer.unref?.();
      }
    },
    stop: () => timer && clearInterval(timer),
  };
}
