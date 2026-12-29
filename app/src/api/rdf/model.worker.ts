/// <reference lib="webworker" />
import { AppError } from '../errors';
import { ontologyModel } from './document';
import { parseTurtle } from './parser';
import type { ModelRequest, ModelResponse } from './engine';

/** Parses Turtle into the RDF document off the main thread, so large files never block the UI. */
const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async ({ data }: MessageEvent<ModelRequest>) => {
  let response: ModelResponse;
  try {
    response = { id: data.id, model: ontologyModel(await parseTurtle(data.text, data.baseIRI)) };
  } catch (e) {
    const error = e instanceof AppError ? e : new AppError('PARSE_ERROR', (e as Error).message);
    response = { id: data.id, error: { code: error.code, message: error.message } };
  }
  scope.postMessage(response);
};
