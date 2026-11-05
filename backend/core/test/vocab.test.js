import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { createServices } from '../src/services/index.js';
import { fakeUpstreams, testConfig } from './helpers.js';

const SAMPLE = new URL('../../../samples/example-main.ttl', import.meta.url).pathname;
const NS = 'https://example.org/fairmat/playground#';

describe('/vocab (published vocabulary) and the served web app', () => {
  let base;
  let server;
  const staticDir = mkdtempSync(join(tmpdir(), 'fairtaxonomy-app-'));
  writeFileSync(join(staticDir, 'index.html'), '<!doctype html><html><head><title>FAIRTaxonomy</title></head><body><div id="root"></div></body></html>');
  writeFileSync(join(staticDir, 'app.js'), 'console.log(1)');

  before(async () => {
    const config = testConfig({
      VOCAB_FILE: SAMPLE,
      VOCAB_WEBHOOK_SECRET: 'hook-secret',
      STATIC_DIR: staticDir,
      VITE_GH_OWNER: 'FAIRmat-NFDI',
      VITE_GH_REPO: 'ontology',
      VITE_GH_BRANCH: 'develop',
    });
    const services = createServices(config, fakeUpstreams().fetchImpl);
    await services.vocab.reload();
    server = createApp(config, { services }).listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((r) => server.close(r)));

  const get = (path, accept) => fetch(`${base}${path}`, { headers: accept ? { accept } : {} });

  it('knows what it serves', async () => {
    const s = await (await get('/vocab/_status')).json();
    assert.equal(s.ready, true);
    assert.equal(s.baseIri, NS);
    assert.ok(s.terms > 50);
  });

  it('one URL, three machine formats by Accept header', async () => {
    const ttl = await get('/vocab/Sample', 'text/turtle');
    assert.equal(ttl.status, 200);
    assert.match(ttl.headers.get('content-type'), /^text\/turtle/);
    assert.equal(ttl.headers.get('vary'), 'Accept');
    assert.equal(ttl.headers.get('access-control-allow-origin'), '*');
    assert.match(ttl.headers.get('content-location'), /\/vocab\/Sample\.ttl$/);
    const turtle = await ttl.text();
    assert.match(turtle, /subClassOf/);
    assert.match(turtle, /owl:Restriction/, 'includes the anonymous restrictions it uses');

    const jl = await get('/vocab/Sample', 'application/ld+json');
    assert.match(jl.headers.get('content-type'), /^application\/ld\+json/);
    const doc = JSON.parse(await jl.text());
    assert.ok(doc['@context']);
    assert.ok(JSON.stringify(doc).includes('Sample'));

    const nt = await get('/vocab/Sample.nt');
    assert.match(await nt.text(), new RegExp(`^<${NS.replace('#', '\\#')}Sample>`, 'm'));
  });

  it('browsers get the web app page with the term as metadata', async () => {
    const res = await get('/vocab/Sample', 'text/html,application/xhtml+xml');
    const html = await res.text();
    assert.match(html, /<title>sample · FAIRTaxonomy vocabulary<\/title>/);
    assert.match(html, /<meta name="description" content="A portion of material/);
    assert.match(html, /<link rel="alternate" type="text\/turtle" href="http:\/\/localhost:4000\/vocab\/Sample\.ttl">/);
    assert.match(html, /<script type="application\/ld\+json">/);
    assert.match(html, /window\.__FAIRTAXONOMY__=\{"VITE_GH_OWNER":"FAIRmat-NFDI","VITE_GH_REPO":"ontology","VITE_GH_BRANCH":"develop","VITE_API_BASE_URL":"\/"\}/);
  });

  it('the whole vocabulary, as published or converted', async () => {
    assert.equal(await (await get('/vocab.ttl')).text(), readFileSync(SAMPLE, 'utf8'));
    assert.match((await get('/vocab', 'application/ld+json')).headers.get('content-type'), /ld\+json/);
  });

  it('caches by version (ETag) and rejects unknown terms and formats', async () => {
    const first = await get('/vocab/Layer.ttl');
    // node:http, because fetch() adds "Cache-Control: no-cache" to conditional requests
    const status = await new Promise((resolve) =>
      http.get(`${base}/vocab/Layer.ttl`, { headers: { 'if-none-match': first.headers.get('etag') } }, (res) => resolve(res.statusCode)),
    );
    assert.equal(status, 304);
    assert.equal((await get('/vocab/NoSuchThing', 'text/turtle')).status, 404);
    assert.equal((await get('/vocab/Sample?format=pdf')).status, 406);
  });

  it('RDF/XML by Accept header and by .owl / .rdf', async () => {
    const res = await get('/vocab/Sample', 'application/rdf+xml');
    assert.match(res.headers.get('content-type'), /^application\/rdf\+xml/);
    assert.match(res.headers.get('content-location'), /\/vocab\/Sample\.owl$/);
    assert.match(await res.text(), /<rdf:Description rdf:about="https:\/\/example\.org\/fairmat\/playground#Sample">/);
    assert.match((await get('/vocab/Sample.rdf')).headers.get('content-type'), /rdf\+xml/);
    assert.match((await get('/vocab.owl')).headers.get('content-type'), /rdf\+xml/);
  });

  it('unknown terms: an HTML page for browsers, JSON for machines', async () => {
    const page = await get('/vocab/NoSuchThing', 'text/html,application/xhtml+xml');
    assert.equal(page.status, 404);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    assert.match(await page.text(), /<div id="root">/);
    const api = await get('/vocab/NoSuchThing', 'application/json');
    assert.equal((await api.json()).error, 'unknown_term');
  });

  it('reloads only on a correctly signed webhook', async () => {
    const body = JSON.stringify({ ref: 'refs/heads/main' });
    const post = (signature) =>
      fetch(`${base}/vocab/_reload`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, body });
    assert.equal((await post('sha256=bad')).status, 401);
    const good = `sha256=${createHmac('sha256', 'hook-secret').update(body).digest('hex')}`;
    assert.equal((await post(good)).status, 202);
  });

  it('serves the web app for client-side routes, the API stays the API', async () => {
    for (const path of ['/doc', '/graph?node=x', '/auth/callback?next=%2Fdoc']) {
      const res = await get(path, 'text/html');
      assert.equal(res.status, 200, path);
      assert.match(await res.text(), /<div id="root">/);
    }
    assert.equal(await (await get('/app.js')).text(), 'console.log(1)');
    assert.ok((await (await get('/auth/providers', 'application/json')).json()).providers);
    assert.equal((await get('/nope', 'application/json')).status, 404);
  });
});
