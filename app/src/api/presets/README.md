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
    "graph": ["owl-entities.rq", "owl-lists.rq", "owl-restrictions.rq", "owl-expressions.rq"] },
  { "id": "nomad", "title": "NOMAD",
    "graph": ["owl-entities.rq", "owl-lists.rq", "owl-restrictions.rq", "owl-expressions.rq", "nomad-signal.rq"] },
  { "id": "flat", "title": "Flat", "hidden": true, "graph": ["taxonomy.rq"] } ] }
```

- **`id`**: the view's name in the URL (`?view=nomad`).
- **`title`**: the chip label.
- **`description`**: the tooltip.
- **`default: true`**: the view shown when none is selected. Exactly one view has it.
- **`hidden: true`**: the view is listed behind the "+N" chip.
- **`graph`**: the query files, run in order as one chain. Each query also sees the triples of the queries
  before it.
  - A view whose list starts with all of the default view's queries adds to the default view; the legend
    then starts with the default kinds plus what it adds.
  - Any other view replaces the default view.

Unknown keys, a missing file or a refused query are errors, and they name the view and the file.

## What the queries return

The triples the queries return are what the graph draws:

- a triple `h r t` is a link from h to t, labelled with r's name;
- a labelled link is an `rdf:Statement` (`rdf:subject`, `rdf:predicate`, `rdf:object`, `rdfs:label`);
- `x rdf:type T` draws x even when T is not drawn;
- something the OWL 2 code knows no kind for is drawn as an "Other resource".

The default view is drawn by the playground's OWL 2 code, which a test keeps equal to the OWL queries
(`../rdf/presetBase.test.ts`).

## Look: `style.css`

A style sheet in CSS syntax with [Cytoscape.js style properties](https://js.cytoscape.org/#style):

```css
node[kind = "class"]          { background-color: #2A4CDF; shape: round-rectangle; }
edge[relation = "subClassOf"] { line-color: #888; line-style: dotted; }
edge[predicate = "https://taxonomy.fairmat-nfdi.eu/vocab/representation#HasSignal"] { width: 3; }
```

- **Node selectors** can use `kind` (an OWL 2 kind), `label`, `types` and `external`.
- **Link selectors** can use `relation` (an OWL 2 kind), `predicate` (an IRI) and `label`.
- **Kept**: only visual properties: colours, shapes, borders, line and arrow styles, labels and sizes.
- **Refused, with a warning**: at-rules (`@import`, `@media`) and anything that loads a URL.
- **Legend**: a rule for one whole kind or relation also updates its legend glyph.

## Limits

- Queries must be CONSTRUCT queries.
- They may not use `SERVICE`, also not in comments or strings.
- Each query may run for at most 20 s.
- A view may return at most 100,000 triples.

Later, views may also come from the backend (database); the same checks apply to them.
