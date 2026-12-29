# Graph views: queries, UI map, style

How the playground draws every ontology's graphs (`/graph` and the graph on `/doc`). These files belong
to the app and are reviewed like its code; the ontology repository holds only the ontology (`main.ttl`).
The queries are plain SPARQL 1.1 and the look uses CSS syntax. `views.json` is the UI map: it adds no
RDF vocabulary, it only says which queries draw which view.

- `queries/*.rq`: SPARQL 1.1 CONSTRUCT queries, each with its own `PREFIX` lines. Open and run them in
  any SPARQL tool, or paste them into the playground's SPARQL panel.
- `views.json`: the views (chips). Here:
  - **OWL**, the default view (every OWL 2 construct);
  - **Taxonomy** (the class tree only);
  - **NOMAD** (the OWL view plus each property's representation and signal quantity kind).
- `style.css`: the look on top of the playground's default one. Here it is empty, so the default look applies.

## `views.json`

```json
{ "views": [
  { "id": "owl", "title": "OWL", "description": "…", "default": true,
    "graph": ["owl-entities.rq", "owl-kinds.rq", "labels.rq"] },
  { "id": "nomad", "title": "NOMAD",
    "graph": ["owl-entities.rq", "owl-kinds.rq", "labels.rq", "nomad-signal.rq"] },
  { "id": "flat", "title": "Flat", "hidden": true, "graph": ["taxonomy.rq", "labels.rq"] } ],
  "names": { "skos:Concept": "Concept" } }
```

- **`id`**: the view's name in the URL (`?view=nomad`).
- **`title`**: the chip label.
- **`description`**: the tooltip.
- **`default: true`**: the view shown when none is selected. Exactly one view has it.
- **`hidden: true`**: the view is listed behind the "+N" chip.
- **`names`** (top level, optional): legend names of the views' own kinds (see below).
- **`graph`**: the query files, run in order as one chain. Each query also sees the triples of the queries
  before it.
  - A view whose list starts with all of the default view's queries adds to the default view; the legend
    then starts with the default kinds plus what it adds.
  - Any other view replaces the default view.

Unknown keys, a missing file or a refused query are errors, and they name the view and the file.

## What the queries return

The graph is read from the queries' output alone (h r t), with no OWL logic:

- **Links:** a triple `h r t` is a link from h to t, named after r.
  - A labelled link is an `rdf:Statement` (`rdf:subject`, `rdf:predicate`, `rdf:object`, `rdfs:label`).
- **Node kind:** a node's kind is its `rdf:type` in the output.
  - `owl:Class`, `owl:ObjectProperty`, `owl:DatatypeProperty`, `owl:AnnotationProperty`, `owl:NamedIndividual`
    and `rdfs:Datatype` have the built-in look. With several of these types, the first in this order wins.
  - Any other type is a kind of its own: its CURIE (e.g. `skos:Concept`), with its own legend entry.
  - A node without a type is an "Other resource".
- **Link kind:** a link's kind is its predicate.
  - The RDFS / OWL ones (`rdfs:subClassOf`, `owl:equivalentClass`, …) have the built-in look.
  - A predicate typed `owl:ObjectProperty` / `owl:DatatypeProperty` in the output is an assertion, and one typed
    `owl:AnnotationProperty` is an annotation.
  - Any other predicate is a kind of its own (its CURIE).
- **Names:** the output's `rdfs:label` literals (`labels.rq` adds them), else the end of the IRI.
- **Legend names:** the legend names a view's own kinds from `"names"` in `views.json` (by CURIE or IRI), else by
  the type's or predicate's name:

  ```json
  "names": { "skos:Concept": "Concept", "skos:broader": "Broader" }
  ```
- **Types and vocabulary:**
  - `x rdf:type T` draws x. T, and the "type" link to it, are drawn only when T is a node of the view anyway
    (typed or linked).
  - Vocabulary IRIs (`rdf:`, `rdfs:`, `owl:`, `xsd:`) and literals are not nodes.
- **Anonymous OWL expressions** (blank nodes) are the one OWL-specific part: their name is their Manchester text.

So a view states what things are in its own output. The default OWL views do it with `owl-kinds.rq`, which
gives each entity its OWL 2 type: declared, or implied by its axioms. A test keeps the OWL queries equal to
the playground's OWL 2 graph (`../rdf/presetBase.test.ts`). If the view files or the default view's queries
fail, that graph is shown instead.

## Look: `style.css`

A style sheet in CSS syntax with [Cytoscape.js style properties](https://js.cytoscape.org/#style):

```css
node[kind = "class"]          { background-color: #2A4CDF; shape: round-rectangle; }
edge[relation = "subClassOf"] { line-color: #888; line-style: dotted; }
edge[predicate = "https://taxonomy.fairmat-nfdi.eu/vocab/representation#HasSignal"] { width: 3; }
```

- **Node selectors** can use `kind` (an OWL 2 kind, or a view's own kind's CURIE), `label`, `types` and `external`.
- **Link selectors** can use `relation` (an OWL 2 kind, or a predicate's CURIE), `predicate` (an IRI) and `label`.
- **Kept**: only visual properties: colours, shapes, borders, line and arrow styles, labels and sizes.
- **Refused, with a warning**: at-rules (`@import`, `@media`) and anything that loads a URL.
- **Legend**: a rule for one whole kind or relation also updates its legend glyph.

## Limits

- Queries must be CONSTRUCT queries.
- They may not use `SERVICE`, also not in comments or strings.
- Each query may run for at most 20 s.
- A view may return at most 100,000 triples.

Later, views may also come from the backend (database); the same checks apply to them.
