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
- `style.css`: the look. Here: the OWL look, one rule per kind (e.g. `owl:Class`) and relation (e.g. `rdfs:subClassOf`).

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
- **`show`**: the node kinds the legend starts with (e.g. `["owl:Class"]`); without it, every kind is shown.
- **`names`** (top level, optional): legend names of the kinds (see below). Their order is the legend order.
- **`hierarchy`** (top level, optional): the link kinds that point up a hierarchy (e.g. `rdfs:subClassOf`). The
  layout stacks the graph along them.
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
- **Node kind:** a node's kind is the CURIE of its `rdf:type` in the output (e.g. `owl:Class`, `skos:Concept`).
  - With several types, the first one listed in `"names"` wins.
  - A node without a type is an "Other resource".
- **Link kind:** a link's kind is the CURIE of its predicate (e.g. `rdfs:subClassOf`).
- The app itself knows no vocabulary: names, order and look of every kind come from `views.json` and `style.css`.
- **Names:** the output's `rdfs:label` literals (`labels.rq` adds them), else the end of the IRI.
- **Legend names:** from `"names"` in `views.json` (by CURIE or IRI), else the type's or predicate's name:

  ```json
  "names": { "skos:Concept": "Concept", "skos:broader": "Broader" }
  ```
- **Types and vocabulary:**
  - `x rdf:type T` draws x. T, and the "type" link to it, are drawn only when T is a node of the view anyway
    (typed or linked).
  - Vocabulary IRIs (`rdf:`, `rdfs:`, `owl:`, `xsd:`) and literals are not nodes.
- **Blank nodes** are drawn smaller (`node[?blank]` in style.css). Anonymous OWL expressions are, for now, named
  by their Manchester text.

So a view states what things are in its own output. The default OWL views do it with `owl-kinds.rq`, which
gives each entity its OWL 2 type: declared, or implied by its axioms. A test keeps the OWL queries equal to
the playground's OWL 2 graph (`../rdf/presetBase.test.ts`). If the view files or the default view's queries
fail, that graph is shown instead.

## Look: `style.css`

A style sheet in CSS syntax with [Cytoscape.js style properties](https://js.cytoscape.org/#style):

```css
node[kind = "owl:Class"]           { background-color: #FFCC07; shape: ellipse; }
edge[relation = "rdfs:subClassOf"] { line-color: #424242; target-arrow-fill: hollow; }
edge[predicate = "https://taxonomy.fairmat-nfdi.eu/vocab/representation#HasSignal"] { width: 3; }
```

- **Node selectors** can use `kind` (a CURIE), `label`, `types`, `external` and `blank`.
- **Link selectors** can use `relation` (a CURIE), `predicate` (an IRI) and `label`.
- **Without a rule**, a kind gets a neutral colour by its legend order and a rounded rectangle.
- **Kept**: only visual properties: colours, shapes, borders, line and arrow styles, labels and sizes.
- **Refused, with a warning**: at-rules (`@import`, `@media`) and anything that loads a URL.
- **Legend**: a rule for one whole kind or relation also updates its legend glyph.

## Limits

- Queries must be CONSTRUCT queries.
- They may not use `SERVICE`, also not in comments or strings.
- Each query may run for at most 20 s.
- A view may return at most 100,000 triples.

Later, views may also come from the backend (database); the same checks apply to them.
