import { describe, expect, it } from 'vitest';
import { serially } from './sparqlStore';

describe('serially (the SPARQL worker handles one message at a time)', () => {
  it('a query sent while the first one still parses the file waits for it (was: NEEDS_TEXT)', async () => {
    let store: string | null = null;
    const answers: string[] = [];
    const handle = serially(async (m: { text?: string; query: string }) => {
      if (m.text !== undefined) {
        await new Promise((r) => setTimeout(r, 10)); // parsing the file
        store = m.text;
      }
      answers.push(store ? `${m.query} on ${store}` : 'NEEDS_TEXT');
    });
    handle({ text: 'file', query: 'base' });
    handle({ query: 'view' }); // the file is sent only once per version
    await new Promise((r) => setTimeout(r, 30));
    expect(answers).toEqual(['base on file', 'view on file']);
  });

  it('a failing message does not stop the next ones', async () => {
    const seen: number[] = [];
    const handle = serially(async (n: number) => {
      if (n === 1) throw new Error('boom');
      seen.push(n);
    });
    handle(1);
    handle(2);
    await new Promise((r) => setTimeout(r, 5));
    expect(seen).toEqual([2]);
  });
});
