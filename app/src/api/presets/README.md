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

- **`queries/`**: SPARQL 1.1 queries (CONSTRUCT for a view's chain, SELECT for everything shown), each
  with its own `PREFIX` lines: the app adds none (the SPARQL panel neither). A view names them by their path in `queries/` (`owl/labels.rq`). Open and run them
  in any SPARQL tool, or paste them into the playground's SPARQL panel.
- **`views/*.json`** are read in file-name order. A later file's view with the same `id` replaces the earlier one.
- **`style/*.css`** are joined in file-name order, so a later rule wins, as in CSS.
- The OWL and Taxonomy views use no FAIRmat terms, so they work on any ontology; a test keeps it so.

## `views/*.json`

```json
{ "views": [
  { "id": "owl", "title": "OWL", "description": "…", "default": true,
    "graph": ["owl/labels.rq", "owl/entities.rq", "owl/kinds.rq"],
    "draw": "owl/draw.rq", "labels": "owl/names.rq",
    "tree": "owl/tree.rq", "chips": "owl/chips.rq", "details": "owl/annotations.rq", "relations": "owl/relations.rq" },
  { "id": "nomad", "title": "NOMAD",
    "graph": ["owl/labels.rq", "owl/entities.rq", "owl/kinds.rq", "fairmat/nomad-signal.rq"] },
  { "id": "flat", "title": "Flat", "hidden": true, "graph": ["owl/labels.rq", "taxonomy/taxonomy.rq"] } ] }
```

- **`id`**: the view's name in the URL (`?view=nomad`).
- **`title`**: the chip label in the Filters dialog's "View" group, and the legend's "View: …" line.
- **`description`**: the tooltip.
- **`default: true`**: the view shown when none is selected. Exactly one view has it.
- **`hidden: true`**: the view is listed after the others in the Filters dialog.
- **`show`**: the node kinds the legend starts with (e.g. `["owl:Class"]`); without it, every kind is shown.
- **`graph`**: the query files, run in order as one chain. Each query also sees the triples of the queries
  before it.
  - A view whose list starts with all of the default view's queries adds to the default view; the legend
    then starts with the default kinds plus what it adds.
  - Any other view replaces the default view.
- **`draw`**: the SELECT that turns the chain's output into nodes and links (h r t rows, see below). The default
  view needs one.
- **`map`** (optional): which of the draw query's columns gives which part of the picture, e.g.
  `{ "label": "name", "legend": "kindName" }`. Keys: `label`, `kind`, `legend`, `order`, `stack`, `flags`, `from`;
  each defaults to the column of the table below. A view that draws with the default view's query uses its map.
- **`labels`**, **`tree`**, **`chips`**, **`details`**, **`relations`**, **`facets`**, **`ontology`**, **`summary`**:
  one query file each for names and kinds, the side panels, the facets, the ontology itself and the summary
  (see below). A view without its own uses the default view's.
- **`facetsOff`** (optional): the facet chips that are off at first, e.g. `["Deprecated"]`.
- **`facetColumns`** (optional): row columns whose value varies per row, each a chip group of its own, e.g.
  `{ "lang": { "title": "Language", "varies": ["label", "value", "line"], "default": "en" } }`. `varies`: the
  columns that change with it; rows alike in every other column are one thing, and one value is picked per thing
  (the picked one, else the rows without a value, else the first row's). `default`: the value picked at first.
  A view without its own `facetsOff` or `facetColumns` uses the default view's.

Unknown keys, a missing file or a refused query are errors, and they name the view and the file.

## What the queries return: h r t

The app knows no vocabulary. A view's `graph` queries build its output (CONSTRUCT, one chain: each query sees the
file and what the queries before it made); then its SELECT queries read the file and that output. They see the
output alone as `GRAPH ?out { … }`. The graph is the rows of the `draw` query, raw: the app reads `?h ?r ?t` and
takes every other column through the view's `map` (defaults below):

| Variable | A node row (`?h` alone) | A link row (`?h ?r ?t`) |
|---|---|---|
| `?h` | the node (IRI or blank) | the source |
| `?r`, `?t` | | the predicate and the target, a node (leave literals out; self links are skipped) |
| `?label` | its name (else its IRI) | its name |
| `?kind` | its kind for the legend and style (`node[kind = "owl:Class"]`; else "resource") | its kind (else `?r`) |
| `?kindName`, `?order` | the kind's legend name and order | the same |
| `?up` | | `true`: points up a hierarchy, the layout stacks along it |
| `?flags` | words that style sheets select on (`"core draft"` → `node[?core]`) | |
| `?from` | | a link the view derived: the file node it came from (see below) |

- Several rows for one node: the one with the lowest `?order` names it (its kind, label).
- One link per triple and name: two links of one triple with different names stay two.
- **External:** a node with no triples about it in the file (only pointed at) is drawn with a dashed outline
  (`node[?external]`); **blank** nodes are drawn smaller (`node[?blank]`).
- The graph draws every IRI the draw query outputs: leave out what should not be a node yourself.

The OWL view's `owl/draw.rq` draws every triple of the output (`rdf:Statement` = a labelled link; `x a T` only when T
is drawn anyway) and names the kinds with a table (`VALUES`): edit that table to rename a kind or change the legend
order. `owl/labels.rq` names anonymous OWL expressions by their text, one level deep ("has part some atom",
"A or B", "{a, b}", "not A"; nested = "…"); `owl/kinds.rq` gives each entity its OWL 2 type, declared or implied.
A test keeps the default graph from changing unnoticed (`../rdf/presetBase.test.ts`). If the default view's queries
fail, the error is shown and nothing is drawn: the app has no graph of its own.

## Where the file writes it: the line graphs

The app loads the file into the SPARQL store twice over: every triple in the default graph (what every query reads),
and again in a named graph for where it is written, `urn:line:<line>#<block start>-<block end>` (the line that
completed it and its statement block). Node pages ("Defined at"), the Turtle tab, issues and links find their lines
by exact term in these graphs, never by a name:

- **A node:** its triples' places (an IRI's statement blocks; an anonymous node's lines, the anonymous nodes inside
  it included).
- **A link:** its triple's places. A link the view **derived** (a restriction drawn as "has part some B", a list's
  members, a flattened expression) is not a triple of the file: the rule that makes it says where it came from, as a
  statement, `[] rdf:subject ?h ; rdf:predicate ?r ; rdf:object ?t ; prov:wasDerivedFrom ?source`, and the draw query
  returns that `?source` as `?from`. The app then shows `?source`'s lines. A derived link without one has no lines.
- **A query** can read the places itself: `GRAPH ?g { $this ?p ?o } FILTER(STRSTARTS(STR(?g), "urn:line:"))`,
  `STRBEFORE(STRAFTER(STR(?g), "urn:line:"), "#")` is the line (`owl/relations.rq` does this for `?line`).
- A triple written twice is in both places' graphs. A test checks that every link of every built-in view resolves to
  file lines that write it (`../rdf/presetBase.test.ts`).

## Facets: data flows one way

The Filters dialog (account menu, and the link in every graph legend) shows `(title – chips) × n`: the views, then the
selected view's facets as its data gives them. A chip changes what every widget shows at once, from the rows the
queries already gave: no query runs again and nothing travels back into a query (the only parameter is `$this`).
The choice is kept in a cookie (`tp_facets`), the view in the URL (`?view=`).

- **Item facets**: the `facets` query's rows. `owl/facets.rq` gives deprecated things the chip "Status:
  Deprecated", off at first (`facetsOff`); a thing hidden at first is struck through in the tree when shown.
- **Column facets** (`facetColumns`): e.g. `?lang`. The OWL view's labels, names, draw, details and relations queries
  give a name or value in every language, one row each; the dialog lists the languages found when there are two or
  more. Names the queries compose (e.g. "has part some Atom") use English or no language.

## The side panels

Each panel is one query, and its result variables are the contract:

| Panel | Query | Result |
|---|---|---|
| `/doc` tree (`tree`) | `SELECT ?item ?parent ?group ?label` | Items without `?group` at the top level, then one group per `?group` (in row order: use `ORDER BY`), each a tree along `?parent` (parents in the same group). A `/` nests groups: `"Axioms/Disjoint classes"` is a group inside the group "Axioms". |
| `/graph` chips (`chips`) | `SELECT ?item ?group ?label` | One chip group per `?group`, in row order. |
| Names (`labels`) | `SELECT ?item ?label ?lang ?kind` | Names and kind names of things for node pages, value links and issues, also of things the graph does not draw. |
| Overview rows (`details`) | `SELECT ?h ?r ?t ?value ?lang ?label` | One row per `?r`, in row order (`ORDER BY`), named by `?label`; `$this` is the selected IRI. A value is a node (`?t`) or a literal (`?value`, with `?lang`). |
| Facets (`facets`) | `SELECT ?item ?group ?label` | One chip group per `?group` in the Filters dialog, one chip per `?label`. A chip switched off hides its things from the graphs, the tree, the chips and the node pages' rows; the chip is a node flag in the style (`node[?Deprecated]`) and a row on the thing's node page (`Status: Deprecated`). |
| The ontology itself (`ontology`) | `SELECT ?item ?label` | The summary's title, and what an issue is about when nothing is selected. Over the file alone. |
| Summary (`summary`) | `SELECT ?label ?count` | The "Contents" rows of the summary, in row order. Over the file alone (so it counts what the file says, not what the view infers). |
| Relations (`relations`) | `SELECT ?h ?r ?t ?value ?lang ?label ?order ?line` | Rows with `?h = $this`: its own links, by `?r` in row order, each at its `?line`; a literal is `?value`. Rows about a blank `?t`: what that anonymous value says, opened inline. Rows with `?t = $this`: the links pointing to it ("← label"). `owl/relations.rq` follows blank nodes 4 levels deep and RDF lists as their items. |

- `?label` is optional: without it, the name is the item's name in the view's graph.
- The draw, labels, tree, chips and facets queries run after the graph queries, in the same chain, so they also
  see what the view made (e.g. the types from `owl/kinds.rq`). The details and relations queries run over the file alone.
- In the tree, a thing under several parents appears under each of them; a cycle is shown once and marked.
- Every tree group is a row of `owl/tree.rq` (Metadata with the ontology and its imports, Axioms, Expressions); an
  item without a `?label` is named by the view's labels query.
- **Node pages** (the Overview's IRI, kind and lines), value links, issues and `/vocab` read the view and the file:
  a thing's name and kind come from the view (the draw query, else the labels query), else it shows its IRI; its
  lines and what points at it come from the file.

## Look: `style/*.css`

A style sheet in CSS syntax with [Cytoscape.js style properties](https://js.cytoscape.org/#style):

```css
node[kind = "owl:Class"]           { background-color: #FFCC07; shape: ellipse; }
edge[relation = "rdfs:subClassOf"] { line-color: #424242; target-arrow-fill: hollow; }
edge[predicate = "https://taxonomy.fairmat-nfdi.eu/vocab/representation#HasSignal"] { width: 3; }
```

- **Node selectors** can use `kind` (the draw query's `?kind`), `label`, `external`, `blank`, the query's `?flags`
  and the thing's facet chips (e.g. `node[?Deprecated]`).
- **Link selectors** can use `relation` (`?kind`, else the predicate IRI), `predicate` (`?r`) and `label`.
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

- A view's `graph` queries must be CONSTRUCT queries; all its other queries must be SELECT queries.
- They may not use `SERVICE`, also not in comments or strings.
- The graph draws every IRI the draw query outputs: leave out what should not be a node yourself, e.g. the RDF / OWL
  vocabulary (`FILTER(!REGEX(STR(?x), "^http://www.w3.org/(1999/02/22-rdf-syntax-ns|2000/01/rdf-schema|2002/07/owl|2001/XMLSchema)#"))`).
- Each query may run for at most 20 s.
- A view may return at most 100,000 triples.

The same checks apply to the repository's files.
