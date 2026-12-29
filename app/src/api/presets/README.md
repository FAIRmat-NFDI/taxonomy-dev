# Graph views: queries, UI map, style

How the playground draws every ontology's graphs (`/graph` and the graph on `/doc`). These files belong
to the app and are reviewed like its code. An ontology repository can add its own in a `presets/` folder
(see [From the ontology repository](#from-the-ontology-repository)).
The queries are plain SPARQL 1.1 and the look uses CSS syntax. The views files are the UI map: they add no
RDF vocabulary, they only say which queries draw which view.

Three folders; the app combines every file in each:

```
queries/owl/*.rq        the OWL view: entities, lists, restrictions, expressions, kinds, labels, tree, chips, annotations, relations
queries/taxonomy/*.rq   the Taxonomy view (the class tree only)
queries/fairmat/*.rq    FAIRmat's own filters (NOMAD representation and signal): the only files with FAIRmat terms
views/*.json            the views (chips); 10-owl.json (default), 20-taxonomy.json, 30-fairmat.json
style/*.css             the look; 10-owl.css: one rule per kind (e.g. owl:Class) and relation (e.g. rdfs:subClassOf)
```

- **`queries/`**: SPARQL 1.1 queries (CONSTRUCT for the graph and details, SELECT for the tree and chips), each
  with its own `PREFIX` lines. A view names them by their path in `queries/` (`owl/labels.rq`). Open and run them
  in any SPARQL tool, or paste them into the playground's SPARQL panel.
- **`views/*.json`** are read in file-name order. A later file's view with the same `id` replaces the earlier one;
  `names` and `hierarchy` add up.
- **`style/*.css`** are joined in file-name order, so a later rule wins, as in CSS.
- The OWL and Taxonomy views use no FAIRmat terms, so they work on any ontology; a test keeps it so.

## `views/*.json`

```json
{ "views": [
  { "id": "owl", "title": "OWL", "description": "…", "default": true,
    "graph": ["owl/labels.rq", "owl/entities.rq", "owl/kinds.rq"],
    "tree": "owl/tree.rq", "chips": "owl/chips.rq", "details": "owl/annotations.rq", "relations": "owl/relations.rq" },
  { "id": "nomad", "title": "NOMAD",
    "graph": ["owl/labels.rq", "owl/entities.rq", "owl/kinds.rq", "fairmat/nomad-signal.rq"] },
  { "id": "flat", "title": "Flat", "hidden": true, "graph": ["owl/labels.rq", "taxonomy/taxonomy.rq"] } ],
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
- **`tree`**, **`chips`**, **`details`**, **`relations`**, **`deprecated`**, **`ontology`**, **`summary`**: one query file each for the side panels, the deprecated things, the ontology itself and the summary (see below). A view without
  its own uses the default view's.

Unknown keys, a missing file or a refused query are errors, and they name the view and the file.

## What the queries return

The graph is read from the queries' output alone (h r t), with no OWL logic:

- **Links:** a triple `h r t` is a link from h to t, named after r.
  - A labelled link is an `rdf:Statement` (`rdf:subject`, `rdf:predicate`, `rdf:object`, `rdfs:label`).
- **Node kind:** a node's kind is the CURIE of its `rdf:type` in the output (e.g. `owl:Class`, `skos:Concept`).
  - With several types, the first one listed in `"names"` wins.
  - A node without a type is an "Other resource".
- **Link kind:** a link's kind is the CURIE of its predicate (e.g. `rdfs:subClassOf`).
- The app itself knows no vocabulary: names, order and look of every kind come from `views/*.json` and `style/*.css`.
- **Names:** the output's `rdfs:label` literals (`owl/labels.rq` adds them), else the end of the IRI.
- **Legend names:** from `"names"` in `views/*.json` (by CURIE or IRI), else the type's or predicate's name:

  ```json
  "names": { "skos:Concept": "Concept", "skos:broader": "Broader" }
  ```
- **Types and vocabulary:**
  - `x rdf:type T` draws x. T, and the "type" link to it, are drawn only when T is a node of the view anyway
    (typed or linked).
  - Vocabulary IRIs (`rdf:`, `rdfs:`, `owl:`, `xsd:`) and literals are not nodes.
- **Blank nodes** are drawn smaller (`node[?blank]` in the style). `owl/labels.rq` names anonymous OWL expressions by
  their text, one level deep: "has part some atom", "A or B", "{a, b}", "not A", "decimal[>= 0]", "[instrument: spare]";
  a nested expression shows as "…". It runs first in the chain, so it sees the file as written (the later OWL
  queries flatten nested expressions).
- **External:** a node with no triples about it in the file (only pointed at) is drawn with a dashed outline
  (`node[?external]`).

So a view states what things are in its own output. The default OWL views do it with `owl/kinds.rq`, which
gives each entity its OWL 2 type: declared, or implied by its axioms. A test keeps the default graph from
changing unnoticed (`../rdf/presetBase.test.ts`). If the default view's queries fail, the error is shown and
nothing is drawn: the app has no graph of its own.

## The side panels

Each panel is one query, and its result variables are the contract:

| Panel | Query | Result |
|---|---|---|
| `/doc` tree (`tree`) | `SELECT ?item ?parent ?group ?label` | Items without `?group` at the top level, then one group per `?group` (in row order: use `ORDER BY`), each a tree along `?parent` (parents in the same group). A `/` nests groups: `"Axioms/Disjoint classes"` is a group inside the group "Axioms". |
| `/graph` chips (`chips`) | `SELECT ?item ?group ?label` | One chip group per `?group`, in row order. |
| Overview rows (`details`) | `CONSTRUCT { $this ?p ?o }` | One row per predicate, in output order (`ORDER BY`); `$this` is the selected IRI. A predicate's `rdfs:label` in the output names its row. |
| Deprecated things (`deprecated`) | `SELECT ?item` | These things are hidden from the graph, the tree and the chips unless "Show deprecated" is on (`node[?deprecated]` in the style). |
| The ontology itself (`ontology`) | `SELECT ?item ?label` | The summary's title, and what an issue is about when nothing is selected. Over the file alone. |
| Summary (`summary`) | `SELECT ?label ?count` | The "Contents" rows of the summary, in row order. Over the file alone (so it counts what the file says, not what the view infers). |
| Relations (`relations`) | `CONSTRUCT { $this ?p ?o . ?s ?q $this }` | The thing's own links by predicate, then the links pointing to it ("← name"), in `"names"` order. An anonymous value opens inline with what it says (its triples in the thing's `DESCRIBE`, blank nodes followed to the end); an RDF list shows as its items. |

- `?label` is optional: without it, the name is the item's name in the view's graph.
- The tree and chips queries run after the graph queries, in the same chain, so they also see what the view
  drew (e.g. the types from `owl/kinds.rq`). So does the deprecated query. The details query runs over the file alone.
- In the tree, a thing under several parents appears under each of them; a cycle is shown once and marked.
- The tree's Metadata group shows the ontology (the `ontology` query) and the file's namespaces. Imports, Axioms and
  Expressions are rows of `owl/tree.rq`; an item without a `?label` is named by the view's labels query.
- **Node pages** (the Overview's IRI, kind and lines), value links, issues and `/vocab` read the view and the file:
  a thing's name and kind come from the view's graph (its labels query, its kind's legend name), else from the
  file (`rdfs:label`, the CURIE of its `rdf:type`); its lines and what points at it come from the file.

## Look: `style/*.css`

A style sheet in CSS syntax with [Cytoscape.js style properties](https://js.cytoscape.org/#style):

```css
node[kind = "owl:Class"]           { background-color: #FFCC07; shape: ellipse; }
edge[relation = "rdfs:subClassOf"] { line-color: #424242; target-arrow-fill: hollow; }
edge[predicate = "https://taxonomy.fairmat-nfdi.eu/vocab/representation#HasSignal"] { width: 3; }
```

- **Node selectors** can use `kind` (a CURIE), `label`, `types`, `external`, `blank` and `deprecated`.
- **Link selectors** can use `relation` (a CURIE), `predicate` (an IRI) and `label`.
- **Without a rule**, a kind gets a neutral colour by its legend order and a rounded rectangle.
- **Kept**: only visual properties: colours, shapes, borders, line and arrow styles, labels and sizes.
- **Refused, with a warning**: at-rules (`@import`, `@media`) and anything that loads a URL.
- **Legend**: a rule for one whole kind or relation also updates its legend glyph.

## From the ontology repository

An ontology repository can bring its own views: a `presets/` folder next to the ontology file (`main.ttl`), on
the same branch. The app reads it at the same commit as the ontology, with one listing request (GitHub's trees
API), and puts it on top of its own files. It has the same three folders, and each one is optional:

```
presets/
  nomad-signal.rq          a lone query: enough on its own
  queries/**/*.rq          queries for the views below (or replacing the app's query of the same path)
  views/*.json             views: a view with an app view's id replaces it, others are added
  style/*.css              the look: joined after the app's, so its rules win
```

- **A query that no view names** becomes a view that adds to the default view. Its id and title come from the
  file name (`nomad-signal.rq` → `?view=nomad-signal`, "nomad signal"), and a first `# comment` line becomes its
  description.
- **A view's query** is looked up in the repository first, then in the app, so a repository view can reuse the
  app's queries (`owl/entities.rq`).
- **Same checks** as the app's files (see [Limits](#limits)). Files over 256 KB, and more than 100 files, are not read.
- **A bad file** gives a warning on the graph:
  - a lone query that is not allowed is skipped;
  - when the repository's views do not fit together (a missing or refused query, a second default view), none of
    the repository's files are used and the app's views stand.
- Signed out, the listing counts against GitHub's hourly limit for visitors (like the branch check); the files
  themselves come from raw.githubusercontent.com. Signed in, both go through the backend with the user's login.

## Limits

- Graph, details and relations queries must be CONSTRUCT queries; tree and chips queries must be SELECT queries.
- They may not use `SERVICE`, also not in comments or strings.
- The graph draws every IRI a graph query outputs: leave out what should not be a node yourself, e.g. the RDF / OWL
  vocabulary (`FILTER(!REGEX(STR(?x), "^http://www.w3.org/(1999/02/22-rdf-syntax-ns|2000/01/rdf-schema|2002/07/owl|2001/XMLSchema)#"))`).
- Each query may run for at most 20 s.
- A view may return at most 100,000 triples.

The same checks apply to the repository's files.
