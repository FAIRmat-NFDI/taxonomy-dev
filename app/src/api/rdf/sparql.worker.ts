/// <reference lib="webworker" />
import init, { blankNode, defaultGraph, literal, namedNode, parse, quad, Store } from 'oxigraph/web.js';
import wasmUrl from 'oxigraph/web_bg.wasm?url';
import type { SparqlRequest, SparqlResponse } from './sparql';
import { toTriples } from './adaptor';
import { parseTurtle } from './parser';
import { toSparqlResult } from './sparqlResult';
import { endChain, queryInChain, serially, storeQuads } from './sparqlStore';

/**
 * SPARQL 1.1 over the loaded Turtle, with Oxigraph (Rust → WebAssembly), off the main thread.
 * The store is built once per file version from the app's own parse (same blank-node ids as the model)
 * and reused for every query.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope;
let ready: Promise<unknown> | null = null;
let store: Store | null = null;
let loadedVersion: string | null = null;

// One message at a time: a query sent while the file is still being parsed (it came with the first query)
// waits for that store instead of failing.
scope.onmessage = serially(async ({ data }: MessageEvent<SparqlRequest>) => {
  let response: SparqlResponse;
  try {
    ready ??= init({ module_or_path: wasmUrl });
    await ready;
    if ('endChain' in data) {
      if (store) endChain(store, data.endChain, { namedNode });
      return;
    }
    if ('parse' in data) {
      const { text, mediaType, baseIRI } = data.parse;
      scope.postMessage({ id: data.id, triples: toTriples(parse(text, { format: mediaType, base_iri: baseIRI })) } satisfies SparqlResponse);
      return;
    }
    if (data.text !== undefined || !store || loadedVersion !== data.version) {
      if (data.text === undefined) throw new Error('NEEDS_TEXT');
      const parsed = await parseTurtle(data.text);
      store = new Store(storeQuads(parsed.triples, { namedNode, blankNode, literal, quad }));
      loadedVersion = data.version;
    }
    const raw = data.chain ? queryInChain(store, data.query, data.chain, { namedNode, defaultGraph, quad }) : store.query(data.query);
    response = { id: data.id, result: toSparqlResult(raw as ReturnType<Store['query']>, data.query) };
  } catch (e) {
    response = { id: data.id, error: e instanceof Error ? e.message : String(e) };
  }
  scope.postMessage(response);
});
