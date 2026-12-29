import { AppError } from '../errors';
import type { OntologyModel } from '../types';
import { LINE_QUERY, modelFromRows } from './lines';
import { runSparql } from './sparql';

/**
 * Turtle text → OntologyModel: the SPARQL worker loads the file (the RDF adaptor) for this version, and the line
 * query reads back every written triple and where. The views' queries then reuse the same store.
 */
export async function modelFromTurtle(text: string, version: string): Promise<OntologyModel> {
  const result = await runSparql(text, version, LINE_QUERY);
  if (result.kind !== 'select') throw new AppError('PARSE_ERROR', 'The line query returned no rows.');
  return modelFromRows(result.table, text.split('\n').length);
}
