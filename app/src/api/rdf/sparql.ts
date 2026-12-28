import { AppError } from '../errors';
import type { Triple } from '../types';
import type { RdfEngine } from './adaptor';
import type { SparqlResult } from './sparqlResult';

export type SparqlRequest =
  | {
      id: number;
      /** Identifies the file version (e.g. branch@commit); the worker keeps one store per version. */
      version: string;
      /** Sent only when the worker does not have this version yet. */
      text?: string;
      query: string;
      /** Rule chain id: the query also sees, and a CONSTRUCT result is added to, what this chain produced so far. */
      chain?: string;
    }
  /** The chain is done: drop what it added. */
  | { id: number; endChain: string }
  /** Parse a file into triples (the adaptor's non-Turtle syntaxes); the store is not touched. */
  | { id: number; parse: { text: string; mediaType: string; baseIRI: string } };
export type SparqlResponse = { id: number; result: SparqlResult } | { id: number; triples: Triple[] } | { id: number; error: string };

let worker: Worker | null = null;
let workerVersion: string | null = null;
let nextId = 0;
const pending = new Map<number, { resolve: (r: never) => void; reject: (e: AppError) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./sparql.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<SparqlResponse>) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if ('error' in data) request.reject(new AppError('PARSE_ERROR', data.error));
    else request.resolve(('triples' in data ? data.triples : data.result) as never);
  };
  worker.onerror = (event) => stopWorker(new AppError('UNKNOWN', `SPARQL engine failed: ${event.message}`));
  return worker;
}

/**
 * Runs a SPARQL 1.1 query (SELECT / ASK / CONSTRUCT / DESCRIBE) over the ontology text in a Web Worker
 * (Oxigraph, WebAssembly — loaded on first use). Rejects with the engine's message on syntax errors.
 */
export function runSparql(text: string, version: string, query: string, timeoutMs?: number, chain?: string): Promise<SparqlResult> {
  if (typeof Worker === 'undefined') return Promise.reject(new AppError('NOT_IMPLEMENTED', 'SPARQL needs a browser with Web Workers.'));
  const w = getWorker();
  const id = nextId++;
  const sendText = workerVersion !== version;
  workerVersion = version;
  return new Promise((resolve, reject) => {
    // A query cannot be interrupted inside the engine: past the time limit the worker is stopped (and
    // started again, with the file, for the next query).
    const timer = timeoutMs ? setTimeout(() => stopWorker(new AppError('UNKNOWN', `The query took longer than ${timeoutMs / 1000} s and was stopped.`)), timeoutMs) : null;
    const done = <T,>(f: (v: T) => void) => (v: T) => {
      if (timer) clearTimeout(timer);
      f(v);
    };
    pending.set(id, { resolve: done(resolve), reject: done(reject) });
    w.postMessage({ id, version, query, ...(sendText ? { text } : {}), ...(chain ? { chain } : {}) } satisfies SparqlRequest);
  });
}

/** Drops what a rule chain added to the worker's store (nothing to do if the worker was stopped). */
export function endRuleChain(chain: string): void {
  worker?.postMessage({ id: nextId++, endChain: chain } satisfies SparqlRequest);
}

/** The adaptor's engine in the browser: Oxigraph parses the file in the worker (e.g. JSON-LD). */
export const parseInWorker: RdfEngine = (text, mediaType, baseIRI) => {
  if (typeof Worker === 'undefined') return Promise.reject(new AppError('NOT_IMPLEMENTED', 'Parsing this format needs a browser with Web Workers.'));
  const w = getWorker();
  const id = nextId++;
  return new Promise<Triple[]>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (r: never) => void, reject });
    w.postMessage({ id, parse: { text, mediaType, baseIRI } } satisfies SparqlRequest);
  });
};

/** Stops the worker and fails every query still waiting (a new worker starts on the next query). */
function stopWorker(error: AppError) {
  pending.forEach((p) => p.reject(error));
  pending.clear();
  worker?.terminate();
  worker = null;
  workerVersion = null;
}
