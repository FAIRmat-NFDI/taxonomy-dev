/// <reference lib="webworker" />
import init, { blankNode, defaultGraph, literal, namedNode, quad, Store } from 'oxigraph/web.js';
import wasmUrl from 'oxigraph/web_bg.wasm?url';
import type { SparqlRequest, SparqlResponse } from './sparql';
import { parseTurtle } from './parser';
import { toSparqlResult } from './sparqlResult';
import { endChain, queryInChain, serially, storeQuads } from './sparqlStore';

/**
 * SPARQL 1.1 over the loaded Turtle, with Oxigraph (Rust → WebAssembly), off the main thread.
 * The store is built once per file version by the RDF adaptor (parser.ts + storeQuads: the triples, and where each
 * one is written) and reused for every query.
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
    if (data.text !== undefined || !store || loadedVersion !== data.version) {
      if (data.text === undefined) throw new Error('NEEDS_TEXT');
      store = new Store(storeQuads(await parseTurtle(data.text), { namedNode, blankNode, literal, quad }));
      loadedVersion = data.version;
    }
    const raw = data.chain ? queryInChain(store, data.query, data.chain, { namedNode, defaultGraph, quad }) : store.query(data.query);
    response = { id: data.id, result: toSparqlResult(raw as ReturnType<Store['query']>, data.query) };
  } catch (e) {
    response = { id: data.id, error: e instanceof Error ? e.message : String(e) };
  }
  scope.postMessage(response);
});
