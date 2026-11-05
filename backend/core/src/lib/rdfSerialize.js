import rdf from '@rdfjs/data-model';
import TurtleSerializer from '@rdfjs/serializer-turtle';

/**
 * Readable serializations of a set of quads:
 *   nestedTurtle     anonymous structures written inline — `[ … ]` and `( … )` — like hand-written Turtle
 *   embedBlankNodes  the same for compacted JSON-LD (blank nodes used once move inside their user)
 *   toRdfXml         RDF/XML in the flat "striped" form (one rdf:Description per subject, rdf:nodeID for
 *                    blank nodes). No maintained npm serializer writes it correctly (rdflib.js turns rdf:type
 *                    of nested nodes into properties); the output is checked with rdfxml-streaming-parser in the tests.
 */
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const XSD_STRING = 'http://www.w3.org/2001/XMLSchema#string';
const RDF_LANG_STRING = `${RDF}langString`;

function indexQuads(quads) {
  const bySubject = new Map();
  const refs = new Map();
  for (const q of quads) {
    const key = termKey(q.subject);
    if (!bySubject.has(key)) bySubject.set(key, { term: q.subject, quads: [] });
    bySubject.get(key).quads.push(q);
    if (q.object.termType === 'BlankNode') refs.set(q.object.value, (refs.get(q.object.value) ?? 0) + 1);
  }
  return { bySubject, refs };
}

const termKey = (t) => (t.termType === 'BlankNode' ? `_:${t.value}` : t.value);

/** Turtle with anonymous structures nested (`[ … ]`, `( … )`), via @rdfjs/serializer-turtle. */
export function nestedTurtle(quads, prefixes) {
  const used = Object.entries(prefixes).map(([p, iri]) => [p, rdf.namedNode(iri)]);
  return new TurtleSerializer({ prefixes: used }).transform(quads);
}

/** Compacted JSON-LD: blank nodes referenced once are moved inside the node that uses them. */
export function embedBlankNodes(doc) {
  const context = doc['@context'];
  const nodes = doc['@graph'] ?? [Object.fromEntries(Object.entries(doc).filter(([k]) => k !== '@context'))];
  const byId = new Map(nodes.filter((n) => n['@id']?.startsWith('_:')).map((n) => [n['@id'], n]));
  const refs = new Map();
  const isRef = (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && typeof v['@id'] === 'string';
  const count = (value) => {
    if (Array.isArray(value)) return value.forEach(count);
    if (!value || typeof value !== 'object') return;
    if (isRef(value) && byId.has(value['@id'])) refs.set(value['@id'], (refs.get(value['@id']) ?? 0) + 1);
    Object.entries(value).forEach(([k, v]) => k !== '@id' && count(v));
  };
  nodes.forEach(count);

  const embedded = new Set();
  const embed = (value, stack) => {
    if (Array.isArray(value)) return value.map((v) => embed(v, stack));
    if (!value || typeof value !== 'object') return value;
    if (isRef(value) && refs.get(value['@id']) === 1 && !stack.has(value['@id'])) {
      const id = value['@id'];
      embedded.add(id);
      const { '@id': _drop, ...rest } = byId.get(id);
      return embed(rest, new Set(stack).add(id));
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === '@id' ? v : embed(v, stack)]));
  };
  const result = nodes.map((n) => embed(n, new Set([n['@id']]))).filter((n, i) => !embedded.has(nodes[i]['@id']));
  return result.length === 1 ? { '@context': context, ...result[0] } : { '@context': context, '@graph': result };
}

const NAME_START = /[A-Za-z_À-˿Ͱ-ͽͿ-῿‌-‍⁰-↏Ⰰ-⿯、-퟿豈-﷏ﷰ-�]/;
const NAME_CHAR = /[-.0-9·̀-ͯ‿-⁀A-Za-z_À-˿Ͱ-ͽͿ-῿‌-‍⁰-↏Ⰰ-⿯、-퟿豈-﷏ﷰ-�]/;

/** RDF/XML in the flat form every RDF/XML parser reads (no nesting, no abbreviations). */
export function toRdfXml(quads, prefixes) {
  const namespaces = new Map([[RDF, 'rdf']]);
  for (const [prefix, iri] of Object.entries(prefixes)) {
    if (prefix && /^[A-Za-z_][\w.-]*$/.test(prefix) && !prefix.toLowerCase().startsWith('xml') && !namespaces.has(iri)) namespaces.set(iri, prefix);
  }
  const used = new Set(['rdf']);
  /** Predicate IRI → QName: XML element names need namespace + NCName local part. */
  function qname(iri) {
    let split = iri.length;
    while (split > 0 && NAME_CHAR.test(iri[split - 1])) split -= 1;
    while (split < iri.length && !NAME_START.test(iri[split])) split += 1; // local part must start with a name-start char
    if (split >= iri.length) throw new Error(`Cannot write the predicate <${iri}> in RDF/XML.`);
    const ns = iri.slice(0, split);
    if (!namespaces.has(ns)) {
      let n = namespaces.size;
      while ([...namespaces.values()].includes(`ns${n}`)) n += 1;
      namespaces.set(ns, `ns${n}`);
    }
    used.add(namespaces.get(ns));
    return `${namespaces.get(ns)}:${iri.slice(split)}`;
  }
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const ids = new Map();
  const nodeId = (blank) => {
    if (!ids.has(blank.value)) ids.set(blank.value, `b${ids.size + 1}`);
    return ids.get(blank.value);
  };

  const { bySubject } = indexQuads(quads);
  const body = [];
  for (const { term, quads: own } of bySubject.values()) {
    body.push(term.termType === 'BlankNode' ? `  <rdf:Description rdf:nodeID="${nodeId(term)}">` : `  <rdf:Description rdf:about="${esc(term.value)}">`);
    for (const { predicate, object } of own) {
      const name = qname(predicate.value);
      if (object.termType === 'NamedNode') body.push(`    <${name} rdf:resource="${esc(object.value)}"/>`);
      else if (object.termType === 'BlankNode') body.push(`    <${name} rdf:nodeID="${nodeId(object)}"/>`);
      else {
        const dt = object.datatype?.value;
        const attr = object.language ? ` xml:lang="${esc(object.language)}"` : dt && dt !== XSD_STRING && dt !== RDF_LANG_STRING ? ` rdf:datatype="${esc(dt)}"` : '';
        body.push(`    <${name}${attr}>${esc(object.value)}</${name}>`);
      }
    }
    body.push('  </rdf:Description>');
  }
  const xmlns = [...namespaces].filter(([, p]) => used.has(p)).map(([iri, p]) => `\n    xmlns:${p}="${esc(iri)}"`).join('');
  return `<?xml version="1.0" encoding="utf-8"?>\n<rdf:RDF${xmlns}>\n${body.join('\n')}\n</rdf:RDF>\n`;
}
