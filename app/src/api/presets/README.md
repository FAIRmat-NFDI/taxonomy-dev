# Graph views: queries, UI map, style

How the playground draws every ontology's graphs (`/graph` and the graph on `/doc`). These files belong
to the app and are reviewed like its code. An ontology repository can add its own in a `presets/` folder
(see [From the ontology repository](#from-the-ontology-repository)).
The queries are plain SPARQL 1.1 and the look uses CSS syntax. The views files are the UI map: they add no
RDF vocabulary, they only say which queries draw which view.

Two ideas: a **base** shows the whole ontology one way (OWL, Taxonomy, RDF; one at a time), and **filters** are
switched on or off on top of it (any number, each naming the bases it fits). A filter either **adds** queries
(HasRepresentation, HasSignal) or **hides** things (Hide deprecated).

A base is global: its chain and **one output**, its draw query's rows in the spec below
([What the queries return](#what-the-queries-return-h-r-t)). The app builds every global widget from those rows: the
graph, the `/doc` tree, the `/graph` chips and the names. So they never disagree, and what a filter adds or hides
reaches all of them. A base's queries may do anything SPARQL can; only the shape of its output is fixed. The node
pages' panels are queries about one thing (`$this`) over the file.

```
base/owl/*.rq           the OWL base: entities, lists, restrictions, expressions, kinds, labels, draw (with the tree's folders), annotations, relations, uml, graphol, axiom-notes
base/taxonomy/*.rq      the Taxonomy base: the class tree only (its chain and its draw: classes, no axioms)
base/rdf/*.rq           the RDF base: every triple as it is, no rules; its draw puts subjects in a folder per rdf:type
filters/owl/*.rq        Hide deprecated (owl:deprecated true)
filters/fairmat/*.rq    FAIRmat's own filters (NOMAD representation and signal): the only files with FAIRmat terms
views/*.json            the bases and filters; 10-owl.json (default), 20-taxonomy.json, 30-fairmat.json, 40-rdf.json
style/*.css             the look; owl.css: one rule per kind (e.g. owl:Class) and relation (e.g. rdfs:subClassOf); uml.css, graphol.css: the panels'
```

- **`.rq` files**: SPARQL 1.1 queries (CONSTRUCT for a view's chain, SELECT for everything shown), each
  with its own `PREFIX` lines: the app adds none (the SPARQL panel neither). The views files name them by their path
  from this folder (`base/owl/labels.rq`). Open and run them in any SPARQL tool, or paste them into the playground's
  SPARQL panel.
- **`views/*.json`** are read in file-name order. A later base or filter with the same `id` replaces the earlier one.
- **`style/*.css`** are joined in file-name order, so a later rule wins, as in CSS. A base or filter names its own
  (`"style": ["owl.css"]`); a file no entry names applies to every view.
- The OWL and Taxonomy bases use no FAIRmat terms, so they work on any ontology; a test keeps it so.
- These files are used alone unless **`VITE_USE_DEFAULT_PRESET=false`**: then the ontology repository's `presets/` come first
  (see [From the ontology repository](#from-the-ontology-repository)), and these are the fallback.

## `views/*.json`

```json
{ "bases": [
    { "id": "owl", "title": "OWL", "description": "…", "default": true, "style": ["owl.css"],
      "graph": ["base/owl/labels.rq", "base/owl/entities.rq", "base/owl/kinds.rq"],
      "draw": "base/owl/draw.rq", "details": "base/owl/annotations.rq",
      "panels": [ { "title": "Relations", "as": "rows", "query": "base/owl/relations.rq" },
                  { "title": "UML", "as": "uml", "query": "base/owl/uml.rq", "style": ["uml.css"] },
                  { "title": "Graph", "as": "graph" },
                  { "title": "Graphol", "as": "graph", "query": "base/owl/graphol.rq", "style": ["graphol.css"] } ] },
    { "id": "taxonomy", "title": "Taxonomy", "graph": ["base/owl/labels.rq", "base/taxonomy/taxonomy.rq"] } ],
  "filters": [
    { "id": "signal", "title": "HasSignal", "description": "…",
      "graph": ["filters/fairmat/nomad-signal.rq"], "requires": ["owl"] } ] }
```

A file may hold either list or both. **Bases:**

- **`id`**: the base's name in the URL (`?view=taxonomy`; none = the default base).
- **`title`**: the chip label in the Filters dialog's "Base" group, and the legend's "View: …" line.
- **`description`**: the tooltip.
- **`default: true`**: the base shown when none is selected. Exactly one base has it.
- **`hidden: true`**: the base is listed after the others in the Filters dialog.
- **`show`**: the node kinds the legend starts with (e.g. `["owl:Class"]`); without it, every kind is shown.
- **`graph`**: the query files, run in order as one chain (`[]`: none, as the RDF base). Each query also sees the triples of the queries
  before it.
- **`draw`**: the SELECT that turns the chain's output into nodes and links (h r t rows, see below). The default
  base needs one.
- **`style`** (optional): the style files of this base. A base without its own uses the default base's.
- **`map`** (optional): which of the draw query's columns gives which part of the picture, e.g.
  `{ "label": "name", "legend": "kindName" }`. Keys: `label`, `kind`, `legend`, `order`, `stack`, `flags`, `from`, `group`, `drawn`;
  each defaults to the column of the table below. A base that draws with the default base's query uses its map.
- **`details`**, **`ontology`**, **`summary`**: one query file each for the Overview rows of the selected thing, the
  ontology itself and the summary (see below). A base without its own uses the default base's. The tree, the chips
  and the names have no query of their own: they are the draw rows (old views files with `labels`, `tree` or `chips`
  get an error saying so).
- **`panels`**: the node page's sections under the Overview, in order (see [Node page panels](#node-page-panels)).
  A base without its own uses the default base's; `[]` = none.
**Filters** (the dialog's "Filters" group; the URL keeps the ones on: `?with=no-deprecated,signal`, `?with=` for
none, absent for the defaults):

```json
{ "filters": [
    { "id": "no-deprecated", "title": "Hide deprecated", "hides": "filters/owl/deprecated.rq", "default": true },
    { "id": "signal", "title": "HasSignal", "graph": ["filters/fairmat/nomad-signal.rq"], "requires": ["owl"] } ] }
```

- **`id`**, **`title`**, **`description`**: as for a base.
- One of:
  - **`graph`** (adds): CONSTRUCT query files run after the base's chain, so they see what it made. Switching it
    runs the view again.
  - **`hides`**: one SELECT `?item` query (with optional `?group ?label` marks), run with the view, on or off. The
    filter on drops its items from every widget; switching it runs nothing again (see
    [Narrowing](#narrowing-data-flows-one-way)).
- **`requires`**: the bases it fits (ids). With another base it is shown greyed out and has no effect, and it is
  on again when its base is back.
- **`default: true`** (optional): on when the URL names none.
- **`style`** (optional): style files added while the filter is on.

The view drawn is the base plus the filters that add, e.g. "OWL + HasRepresentation + HasSignal".

Unknown keys, a missing file or a refused query are errors, and they name the views file, the base or filter and
the query file.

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
| `?group` | its `/doc` tree folder (none = the top level; `"Axioms/Disjoint classes"` is folder "Disjoint classes" in folder "Axioms"); one row per folder | |
| `?drawn` | `false`: the row only lists the thing (tree, names): a thing with no other rows and no links is not drawn | |

- Several rows for one node: the one with the lowest `?order` names it (its kind, label).
- **The tree**: every thing with a node row, once per `?group` (in the order of each folder's first row: use
  `ORDER BY`), under what its `up` links point at in the same folder. A thing with listing rows (`?drawn false`) goes
  where those say, else where its other node rows say. `base/owl/draw.rq` lists the ontology and its imports
  (Metadata), the axioms and the expressions the view draws as links (Expressions) this way.
- **The chips**: the named things drawn (not blank, not external), by their first folder, else their kind's name.
- **The names**: each drawn or listed thing's label and kind name, for node pages, value links and issues.
- One link per triple and name: two links of one triple with different names stay two.
- **External:** a node with no triples about it in the file (only pointed at) is drawn with a dashed outline
  (`node[?external]`); **blank** nodes are drawn smaller (`node[?blank]`).
- The graph draws every IRI the draw query outputs: leave out what should not be a node yourself.

The OWL base's `base/owl/draw.rq` draws every triple of the output (`rdf:Statement` = a labelled link; `x a T` only when T
is drawn anyway) and names the kinds with a table (`VALUES`): edit that table to rename a kind or change the legend
order. `base/owl/labels.rq` names anonymous OWL expressions by their text, one level deep ("has part some atom",
"A or B", "{a, b}", "not A"; nested = "…"); `base/owl/kinds.rq` gives each entity its OWL 2 type, declared or implied.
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
  `STRBEFORE(STRAFTER(STR(?g), "urn:line:"), "#")` is the line (`base/owl/relations.rq` does this for `?line`).
- A triple written twice is in both places' graphs. A test checks that every link of every built-in view resolves to
  file lines that write it (`../rdf/presetBase.test.ts`).

## Narrowing: data flows one way

The Filters dialog (account menu, and the link in every graph legend) shows `(title – chips) × n`: the bases, the
filters, then the languages. Nothing travels back into a query (the only parameter is `$this`): the UI picks among
the rows the queries gave. The base and filters are in the URL (`?view=`, `?with=`), the language in a cookie
(`tp_lang`).

- **A `hides` filter**: its query runs with the view whether it is on or not, so switching it changes what every
  widget shows at once, without running a query again. `filters/owl/deprecated.rq` gives the deprecated things, on
  at first; a thing hidden at first is struck through in the tree when the filter is off. Its `?group ?label` mark
  the things: a node flag in the style (`node[?Deprecated]`) and a row on the thing's node page (`Status: Deprecated`).
- **The language**: a query that names things in several languages gives one row per language, with a `?lang`
  column (the OWL base's labels, draw, details, relations and uml queries do). Rows alike in `item`, `parent`,
  `group`, `h`, `r` and `t` are about one thing, and one language is kept per thing: the one picked, else the rows
  without a language, else the first row's. The dialog lists the languages found when there are two or more; the
  one at first is the most common in the names. Names the queries compose (e.g. "has part some Atom") use English
  or no language.
- **The names**: Annotated (at first) or Technical, in a cookie (`tp_names`). Technical shows a row's `?r`, else
  its `?item`, else its `?h`, as a short IRI by the file's own prefixes (`skos:prefLabel`, `rdfs:subClassOf`,
  `rep:Vector`), in every widget. A row without a name, a blank node or an IRI outside the file's prefixes keeps its
  label.

## The side panels

Each panel is one query, and its result variables are the contract:

| Panel | Query | Result |
|---|---|---|
| Overview rows (`details`) | `SELECT ?h ?r ?t ?value ?lang ?label` | One row per `?r`, in row order (`ORDER BY`), named by `?label`; `$this` is the selected IRI. A value is a node (`?t`) or a literal (`?value`, with `?lang`). |
| A filter's `hides` | `SELECT ?item ?group ?label` | The things the filter on hides from the graphs, the tree, the chips and the node pages' rows; `?group ?label` (optional) mark them: a node flag in the style (`node[?Deprecated]`) and a row on the thing's node page (`Status: Deprecated`). |
| The ontology itself (`ontology`) | `SELECT ?item ?label` | The summary's title, and what an issue is about when nothing is selected. Over the file alone. |
| Summary (`summary`) | `SELECT ?label ?count` | The "Contents" rows of the summary, in row order. Over the file alone (so it counts what the file says, not what the view infers). |
| A `rows` panel (Relations) | `SELECT ?h ?r ?t ?value ?lang ?label ?order ?line` | Rows with `?h = $this`: its own links, by `?r` in row order, each at its `?line`; a literal is `?value`. Rows about a blank `?t`: what that anonymous value says, opened inline. Rows with `?t = $this`: the links pointing to it ("← label"). `base/owl/relations.rq` follows blank nodes 4 levels deep and RDF lists as their items. |

- `?label` is optional: without it, the name is the item's name in the view's graph.
- The draw and hides queries run after the graph queries, in the same chain, so they also see what the view made
  (e.g. the types from `base/owl/kinds.rq`). The details and panel queries run over the file alone.
- In the tree, a thing under several parents appears under each of them; a cycle is shown once and marked.
- **Node pages** (the Overview's IRI, kind and lines), value links, issues and `/vocab` read the view and the file:
  a thing's name and kind come from the view's draw rows, else it shows its IRI; its
  lines and what points at it come from the file.

## Node page panels

Each panel of a base's `panels` list is one section of the node page, under the Overview, in list order: on `/doc`
all of them, beside the `/graph` graph all but `graph`; the ontology's own page shows only `graph`.

- **`title`**: the section's heading.
- **`as`**: the renderer:
  - `rows`: nested rows (the Relations table above);
  - `graph`: a graph around the thing: the view's own, or, with a `query`, the rows of that draw query (h r t, like
    `draw`, run at the end of the view's chain, with the same filters and language), e.g. Graphol (below);
  - `uml`: a class diagram (below).
- **`query`**: for `rows` and `uml` a SELECT with `$this`, over the file alone; for `graph` its draw query. Its rows
  are narrowed like every widget's.
- **`style`** (optional): style files for a drawn panel (`uml`, `graph` with a `query`); a file a panel names is that
  panel's look only.
- **`group`** (optional): panels with the same group are one section titled by the group, with a menu (Σ) that
  chooses among them, at the place of the first; the first is shown at first, the choice stays while the page changes.
  The OWL base groups Relations, UML style and Graphol style as "Axioms & relations".
- **`layout`** (optional, drawn panels): `force` (default: live forces, nodes can be dragged) or `tree` (fixed, left to
  right from the thing: each node one column further than the one that reached it; `curve-style: taxi` in the style
  gives right-angled lines).
- **`labels`** (optional, drawn panels): `short` (default: names shortened to fit the node) or `whole` (each named
  node a box sized to its whole name, like Graphol's; unnamed constructs keep their size from the style).
- **`hint`** (optional): how to read it, shown above it; **`badge`** (optional): a mark after the title (`experimental`).
- **`scope`** (optional, `graph` panels): a SELECT `?item` with `$this` over the file: the panel draws only those things
  and the links between them, as given by its draw query (no degree control). The Graphol panel's scope,
  `base/owl/own-axioms.rq`, is the entry's own axioms; without a scope a graph panel draws the neighbourhood. Items
  with `?own` true write the axioms: then only their links are drawn (a link's `?from`, else its source), not one
  another entry writes between the same things (e.g. a filler's super class).
- **`notes`** (optional, `graph` and `uml` panels): a rows query (`SELECT ?h ?r ?t ?label` with `$this`) shown as
  text under the drawing. The Graphol panel's notes, `base/owl/axiom-notes.rq`, are "Disjoint with" (`owl:disjointWith`
  either way, `owl:AllDisjointClasses`) and "Used in" (the classes and properties whose axioms name the entry inside an
  expression).
- A base without its own `panels` has the default base's. Taxonomy has only its Graph; RDF its Triples (rows) and
  Graph, so neither shows the OWL axioms.

Double-clicking a node in the view's graph (a `graph` panel without its own query) opens that node's page, blank
nodes too. In a diagram (UML, Graphol) it centres that panel on the node ("Back to …" returns); the page's thing stays.

**`uml`** rows (`base/owl/uml.rq`: `SELECT ?h ?r ?t ?value ?label ?name ?note ?lang ?up`):

| Row | Drawn as |
|---|---|
| `?h ?r ?t` with `?up` | a generalization (hollow triangle in `style/uml.css`) from `?h` to `?t` |
| `?h ?r ?t` | an association: `?name` above the line, `?note` (`{some}`, `{only}`, `1..*`) below it |
| `?h ?r ?value` (no `?t`) | an attribute line of `?h`'s box, under a line below its name: "`?label`: `?value`" (just `?label` when `?value` is empty) |

Each box is named like everywhere else (the view's names) and sized to its text; at most 40 boxes, the thing first.
`style/uml.css` draws them as the prototype did: white boxes outlined in the class colour, grey lines, the page's class
like the others (a style sheet's own `node.root` rule wins).
`base/owl/uml.rq` gives a class's named super and sub classes, the classes its object properties (domain / range,
or a restriction) lead to or come from, and its data properties with their type.

**Graphol** is config only: a `graph` panel whose draw query, `base/owl/graphol.rq`, gives the OWL 2 constructs
Graphol kinds (`?kind`), and whose look, `style/graphol.css`, gives each kind its Graphol shape:

| Kind | Drawn as |
|---|---|
| `graphol:Concept`, `Role`, `Attribute`, `Individual`, `ValueDomain` | rectangle, diamond, small circle (name above it), octagon, rounded rectangle; a literal value (hasValue, oneOf) is an octagon, `urn:graphol:value:…` |
| `graphol:Exists`, `Forall`, `Cardinality` | a small box ("exists", "forall", "(n,m)") per restriction |
| `graphol:Union`, `Intersection`, `Complement`, `Enumeration`, `DatatypeRestriction` | a blank hexagon ("or", "and", "not", "oneOf", "data"); Graphol keeps a solid one for a disjoint union |
| `graphol:Domain`, `Range` | a box per property's domain / range (white / black), `urn:graphol:domain:…` |
| `graphol:Inclusion` (`?up`), `Equivalence`, `Membership` | the axioms as the file writes them; `A disjointWith B` as Graphol draws it, A included in a "not" with B as its input (`urn:graphol:not:…`; Graphol has no disjointness link) |
| `graphol:Input` | dashed: a restriction's property and filler, an operator's operands, a property into its domain / range box |

A restriction's and an operator's inputs are the ones the file writes on that node: the copies `expressions.rq` makes
for the other panels are skipped, so nested expressions stay a tree.

Links the file does not write as such (inputs, the domain / range boxes) name their file node in `?from`, so the
reverse lookup shows where they are written; a test checks every link of the sample ontology.

## Look: `style/*.css`

A style sheet in CSS syntax with [Cytoscape.js style properties](https://js.cytoscape.org/#style):

```css
node[kind = "owl:Class"]           { background-color: #FFCC07; shape: ellipse; }
edge[relation = "rdfs:subClassOf"] { line-color: #424242; target-arrow-fill: hollow; }
edge[predicate = "https://taxonomy.fairmat-nfdi.eu/vocab/representation#HasSignal"] { width: 3; }
```

- **Node selectors** can use `kind` (the draw query's `?kind`), `label`, `external`, `blank`, the query's `?flags`
  and the thing's marks from the hides filters (e.g. `node[?Deprecated]`).
- **Link selectors** can use `relation` (`?kind`, else the predicate IRI), `predicate` (`?r`) and `label`.
- **Without a rule**, a kind gets a neutral colour by its legend order and a rounded rectangle.
- **Kept**: only visual properties: colours, shapes, borders, line and arrow styles, labels and sizes.
- **Refused, with a warning**: at-rules (`@import`, `@media`) and anything that loads a URL.
- **Legend**: a rule for one whole kind or relation also updates its legend glyph.

## From the ontology repository

An ontology repository can bring its own views: a `presets/` folder next to the ontology file (`main.ttl`), on
the same branch. The app reads it at the same commit as the ontology, with one listing request (GitHub's trees
API), and puts it on top of its own files. It has the same layout, and each part is optional:

```
presets/
  nomad-signal.rq          a lone query: enough on its own
  base/**/*.rq, filters/**/*.rq   queries for the views below (or replacing the app's query of the same path)
  views/*.json             bases and filters: one with an app id replaces it, others are added
  style/*.css              the look: joined after the app's, so its rules win
```

- **A query that no views file names** becomes a filter for the default base. Its id and title come from the
  file name (`nomad-signal.rq` → `?with=nomad-signal`, "nomad signal"), and a first `# comment` line becomes its
  description.
- **A query path** is looked up in the repository first, then in the app, so a repository view can reuse the
  app's queries (`base/owl/entities.rq`).
- **Only with `VITE_USE_DEFAULT_PRESET=false`**: unset or `true` skips the repository's files (it is not listed, so it
  gives no warning either).
- **Same checks** as the app's files (see [Limits](#limits)). Files over 256 KB, and more than 100 files, are not read.
- **A bad file** gives a warning on the graph:
  - a lone query that is not allowed is skipped;
  - when the repository's files do not fit together (a missing or refused query, a second default base), none of
    them are used and the app's views stand.
- Signed out, the listing counts against GitHub's hourly limit for visitors (like the branch check); the files
  themselves come from raw.githubusercontent.com. Signed in, both go through the backend with the user's login.

## Limits

- `graph` queries (of bases and filters) must be CONSTRUCT queries; all other queries must be SELECT queries.
- They may not use `SERVICE`, also not in comments or strings.
- The graph draws every IRI the draw query outputs: leave out what should not be a node yourself, e.g. the RDF / OWL
  vocabulary (`FILTER(!REGEX(STR(?x), "^http://www.w3.org/(1999/02/22-rdf-syntax-ns|2000/01/rdf-schema|2002/07/owl|2001/XMLSchema)#"))`).
- Each query may run for at most 20 s.
- A view may return at most 100,000 triples.

The same checks apply to the repository's files.
