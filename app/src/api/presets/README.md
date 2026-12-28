# Graph presets

How the playground draws every ontology's graphs (`/graph` and the graph on `/doc`). These files belong
to the app and are reviewed like its code; the ontology repository holds only the ontology (`main.ttl`).
Every file here uses W3C standards only: JSON-LD 1.1, SHACL / SHACL-AF, SPARQL 1.1, and CSS syntax for the look.

- `base.jsonld`: the default view (no preset selected) and, optionally, the profile (what things are).
  Here: every OWL 2 construct, with the playground's own OWL 2 kinds (no profile shapes). While it has no
  profile, the default view is drawn by the OWL 2 code, which a test keeps equal to these rules
  (`../rdf/presetBase.test.ts`); with a profile, it is drawn from these rules.
- `presets.jsonld`: the preset chips. Here: **Taxonomy** (class tree only) and **NOMAD** (the OWL view plus
  each property's representation and signal quantity kind).
- `style.css`: the look on top of the playground's default one. Here: empty (the default look).

## Views: base and presets

Each view is a SHACL-AF node shape (`sh:NodeShape`) with SPARQL 1.1 CONSTRUCT rules (`sh:rule` /
`sh:SPARQLRule` / `sh:construct`). Rules run in `sh:order` as one chain: each rule also sees the triples of
the rules before it. Rule prefixes are declared with `sh:prefixes` → `sh:declare` (`sh:prefix`,
`sh:namespace`). The triples the rules return are what the graph draws:

- a triple `h r t` is a link from h to t, labelled with r's name;
- a labelled link is an `rdf:Statement` (`rdf:subject`, `rdf:predicate`, `rdf:object`, `rdfs:label`);
- `x rdf:type T` draws x even when T is not drawn;
- something that matches no kind is drawn as an "Other resource".

Other properties of a view: `dcterms:title` (chip label), `dcterms:description` (tooltip), `sh:order`
(chip order), `dcterms:requires "base.jsonld#owl"` (adds to the base view, and runs after its rules;
without it the preset replaces the base view), `sh:deactivated true` (listed behind the "+N" chip).

## Profile (optional): what things are

Without it, the playground's OWL 2 code decides. With it, in `base.jsonld`, standard SHACL shapes decide:

```json
{ "@id": "#concept", "@type": "sh:NodeShape", "sh:name": "Concept", "sh:order": 1,
  "sh:targetClass": "skos:Concept" },
{ "@id": "#broader", "@type": "sh:PropertyShape", "sh:name": "Broader", "sh:path": "skos:broader" }
```

- A node shape with a target (`sh:targetClass`, `sh:targetSubjectsOf`, `sh:targetObjectsOf`,
  `sh:targetNode`) and no rules is a node kind. A thing gets the first kind it matches, in `sh:order`.
  `sh:targetClass` also matches instances of subclasses.
- A property shape with `sh:path` is a link kind.
- `sh:name` is the legend name. Names of things come from `skos:prefLabel`, else `rdfs:label` (English or
  no language), else the end of the IRI. `owl:deprecated true` marks what "hide deprecated" hides.
- All presets use the base's profile, also the ones that replace its rules.

## Look: `style.css`

A style sheet in CSS syntax with [Cytoscape.js style properties](https://js.cytoscape.org/#style):

```css
node[kind = "class"]          { background-color: #2A4CDF; shape: round-rectangle; }
edge[relation = "subClassOf"] { line-color: #888; line-style: dotted; }
edge[predicate = "https://taxonomy.fairmat-nfdi.eu/vocab/representation#HasSignal"] { width: 3; }
```

Selectors can use node `kind` (an OWL 2 kind or a profile kind's id), `label`, `types`, `external`, and
link `relation` (an OWL 2 kind or a profile link kind's id), `predicate` (IRI), `label`. Only visual
properties are kept (colours, shapes, borders, line and arrow styles, labels, sizes); at-rules (`@import`,
`@media`) and anything that loads a URL are refused, with a warning. A rule for one whole kind or
relation also updates its legend glyph.

## Limits

Rules must be CONSTRUCT queries, may not use `SERVICE`, and are limited in run time (20 s per rule) and
size (100,000 triples). JSON-LD files may not load remote `@context`s. Later, presets may also come from the
backend (database); the same limits apply to them.
