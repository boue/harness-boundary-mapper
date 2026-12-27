# Coverage, limitations, and unknown semantics

Copyright (c) 2026 Germain Boue

Harness Boundary Mapper uses a closed recognition matrix. Only the patterns below produce positive findings. Unrecognized frameworks are `unknown` when the analyzer can see an unresolved construct, and otherwise simply absent from the inventory. **Absence of a finding is not proof of absence outside this matrix.**

## Source-file coverage

### Roots

- `package.json` `main`, `module`, `bin`, `exports`, and `scripts` entries that resolve to TypeScript or JavaScript source
- `tsconfig.json` `files` roots and the project include set
- Explicit CLI `--root` files or directories
- Conventional files only when they exist: `src/index.ts`, `src/main.ts`, `src/cli.ts` and the matching `.js` names

### Traversal

Analysis starts from those roots and follows static `import`, `export … from`, `require()`, and `import()` whose specifier is a string literal that resolves inside the repository. Every `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, and `.cjs` file reached this way is included, plus every file matched by the TypeScript project include set.

A dynamic `import()` or `require()` with a non-literal specifier does not expand coverage. The inventory records a coverage diagnostic and an unknown finding with reason `dynamic_module_specifier`.

### Exclusions

- `node_modules`, `.git`, `.worktrees`, `.next`, `dist`, `build`, `out`, `coverage`
- Generated declaration files
- Files outside the repository root after path normalization
- Binary and non-source assets

Automatic routine exclusions remain visible as informational coverage diagnostics and do not make an inventory incomplete by themselves. Unreadable or unresolvable source, dynamic imports, and explicitly requested roots that are missing or excluded remain completion-affecting. Coverage is part of the inventory.

TypeScript configuration is parsed as JSONC, including chained `extends`, inherited `baseUrl`, and `paths`. Supported internal imports and path aliases use the same TypeScript module-resolution result for coverage and graph edges. Configuration errors that can hide source make the inventory incomplete.

## Partial analysis

The run aborts only when the target cannot be opened or the output contract cannot be written. Parse errors, unresolved imports, unsupported syntax, and extractor failures continue and mark the inventory `incomplete`.

## Supported-pattern matrix

### Entry points

Supported: package `bin` / `main` / `module` / `exports` targets; exported `main` / `cli` / `start`; `process.argv` CLI bootstrap in a root file; HTTP `createServer` or `listen` in a root file; explicit `--root` entries.

Negative examples: test files, story files, unused exported helpers, type-only exports.

### Tool registrations

Supported: object or array literals passed to `registerTool`, `addTool`, or `tools: [...]` whose elements have a static `name` and a handler identifier or function; MCP-style `.tool("name", …)` with a literal name; a direct `tool({ name, execute })` call that has a `name` property and a `handler`, `execute`, `run`, or `fn` property. The name may be a string literal or one same-file `const` whose initializer is a string literal, including a shorthand property.

Negative examples: generic plugin maps with no tool-shaped fields; comments or docs mentioning tools; a direct `tool(...)` call that is not that object shape. A `let` binding, a parameter, an import, a destructuring binding, and any other computed name stay `unknown` with reason `dynamic_tool_name`.

### State access

Supported: bound `fs` / `node:fs` read/write/append calls, including `fs.promises`, with a path argument; `localStorage` / `sessionStorage` get/set; `get` / `set` / `put` / `delete` on identifiers named as stores, caches, or databases when the callee is a static property access.

Negative examples: pure in-memory variables; logging; `JSON.parse` of a local string; ORM model class declarations with no call.

A known store with a computed key records the store and marks the key `unknown` with reason `dynamic_state_key`.

### Network calls

Supported: `fetch`, `axios`, `got`, `http.request`, `https.request`, and `undici` request calls. Method and URL are preserved independently when either is static.

Negative examples: URL construction with no request; type-only imports of HTTP clients; comments containing URLs.

A static method with a constructed URL records the method and marks the URL `unknown` with reason `dynamic_url`.

Supported HTTP clients are resolved through named, default, namespace, and CommonJS import bindings, including aliases. Same-file `axios.create()` instances support static `baseURL` values and request paths. A local function with a client-like name is not a network finding.

### Process execution

Supported: named, namespace, default, and CommonJS bindings for `child_process` / `node:child_process` `exec`, `execSync`, `spawn`, `spawnSync`, `execFile`, `execFileSync`, and `fork`, plus imported `execa`. Static command, argument, and shell values are preserved independently.

Negative examples: user-defined functions named `exec` or `spawn`, object methods with no supported import binding, and comments containing commands.

A recognized execution with a dynamic command, argument list, or shell value preserves the finding and records `dynamic_command`.

### Permission checks

Supported: `authorize`, `checkPermission`, `requirePermission`, `can`, `assertPermission`; comparisons against role or permission literals that gate a following call; middleware registration whose name is an authorization middleware identifier.

Negative examples: authentication-only login; feature flags unrelated to permission; generic `if` statements with no permission symbol.

## Unknown reason codes

- `dynamic_module_specifier`
- `unresolved_import`
- `missing_type_information`
- `unsupported_syntax`
- `parse_diagnostic`
- `extractor_failure`
- `dynamic_callee`
- `dynamic_url`
- `dynamic_method`
- `dynamic_command`
- `unresolved_tsconfig`
- `unresolved_handler`
- `ambiguous_tool_registration`
- `dynamic_state_key`
- `dynamic_tool_name`
- `dynamic_entry_target`
- `dynamic_permission_subject`
- `unrecognized_pattern`
- `uncertain_relationship`
- `conflicting_evidence`
- `file_unreadable`
- `coverage_skipped`

## Tool reachability and permission evidence

Capability tracing starts at statically named tool registrations and resolves imported, reexported, namespace-property, and inline handlers. It follows direct local, imported, and namespace-property function calls across files, including helper cycles. Each confirmed tool-effect pair includes one deterministic witness. Effects in uncalled functions are not attached to a tool.

Dynamic handlers and duplicate registrations of the same public tool name remain ambiguous and produce `unresolved_handler` or `ambiguous_tool_registration`. Computed callees make the affected trace partial without discarding effects confirmed on other paths.

`permission.presence` records checks observed in traced functions. `permission.enforcement` remains `not_established` because source ordering and check presence do not prove runtime authorization. Partial traces use `unknown` where unresolved behavior could change the assessment.

## Graph evidence rules

Category extractors emit findings only. The graph builder adds an edge only when an evidence rule matches.

- **start**: a root entry whose resolved module is a covered source file
- **call**: a static call or static import to a resolved function or module
- **registers**: a tool registration in a covered file
- **reaches**: a registered tool with a statically resolved handler and a direct-call path to a state, network, or process finding
- **resource-access**: a state, network, or process finding whose enclosing function or file is known
- **permission-gating**: a permission check and a later resource or tool finding in the same function, with the check span ending before the gated span
- **unknown**: an unresolved relationship; the missing endpoint is not guessed

## Semantic capability diff

`hbm compare --base-dir <repo> --head-dir <repo> --out <dir>` analyzes both directories in one process, then compares the inventories. `hbm diff --base <inventory.json> --head <inventory.json>` compares validated `2.0.0` inventories with matching recognition versions. Occurrence IDs remain source evidence; semantic keys instead use the public tool, effect category, operation, conservatively normalized target, and relevant process or store fields.

Tool-exposure changes are distinct from repository-effect changes. Exact semantic matches tolerate source movement and duplicate occurrences. Unique target replacements are `changed`, known-to-dynamic or dynamic-to-known transitions are `resolution-changed`, and ambiguous or unsupported pairings remain separate additions/removals. Unpaired disappearances under incomplete head coverage are `indeterminate`.

A successful comparison exits `0` even when capabilities change unless `--fail-on-change` is set. Incomplete inputs or indeterminate results exit `2` unless `--allow-incomplete` is set; invalid, unreadable, or incompatible inputs exit `1`. A `--fail-on-change` failure takes precedence over the incomplete-result exit. JSON and Markdown contain the same comparison semantics, and `schema/capability-diff.schema.json` defines the JSON contract.

## Policy rules

`hbm diff --policy <file>` evaluates versioned JSON rules against capability deltas. Rules can select additions or all forward changes, exposure kind, effect category, a case-sensitive target substring, and observed permission presence. Unchanged inventory entries are outside policy scope.

Violations are included in JSON and Markdown and return exit `1`, including when incomplete results are allowed. Invalid policy documents return exit `1`. `schema/policy.schema.json` defines the input contract, and `docs/examples/policy.json` demonstrates process and payment rules.

## Identity and ordering

Paths are repository-relative POSIX paths. Finding ids are derived from category, path, span, kind, and evidence. Two runs on the same repository emit identical JSON and DOT.

## Host census

`hbm hosts` is separate from the source recognition matrix. It reads the `host-v1` slot list in [docs/host-matrix.md](docs/host-matrix.md). A general settings file with no server table has zero declarations. A dedicated MCP file that is present and is not a server table is unresolved (`missing_table`). `ENOENT` is `absent`. Permission errors, dangling links, directories, and files larger than 1 MiB are unresolved.

JSON files are accepted by `JSON.parse` after a walk rejects duplicate keys. Codex files use `smol-toml`. Invalid text is unresolved. One bad entry stays unresolved. Sibling entries remain, and the slot outcome stays `read`.

The published URL is `protocol//hostname/pathname`. The URL class drops the default port. A query, fragment, or userinfo is removed and `stripped` is true. The command does not expand `$` or `%`. A command, argument, or URL that contains either character is `unknown`.

Files are read one after another. The census does not choose a winning scope. `notScanned` names plugins, managed configuration, connectors, team or cloud distribution, extension registration, CLI-provided servers, remote executors, Codex parent directories, and Codex profiles.

`hbm hosts diff` compares declaration fields. Path checks and similarity groups are not declaration changes. The diff requires the same `hostMatrixVersion`, the same project path, and the same slot ids.

## Package boundary

The analyzer is an independent development-time package. Consuming repositories own invocation and report retention; this package owns the recognition matrix, inventory schema, and analyzer fixtures. It has no dependency on a consuming application's runtime or framework.
