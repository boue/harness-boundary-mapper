# Harness Boundary Mapper

[![ci](https://github.com/boue/harness-boundary-mapper/actions/workflows/ci.yml/badge.svg)](https://github.com/boue/harness-boundary-mapper/actions/workflows/ci.yml)

Copyright (c) 2026 Germain Boue

**Check a repository before its pull request merges.**

Harness Boundary Mapper is read-only. It checks the TypeScript repository you point it at.

It maps entry points, tool registrations, state access, network calls, process execution, and permission checks. It writes a source-linked JSON inventory and a Graphviz diagram. Dynamic behavior is recorded as `unknown`. The target agent is never executed.

`compare` reads two revisions of that repository. The example policy fails the job when the code gains a visible process call. An unknown name or destination keeps the job at exit `2`.

`hbm hosts --project-only` reads the MCP files committed in that repository. It writes `host-census.json` and `hosts.dot`. It does not start those servers. The current user's Claude, Cursor, and Codex files are a machine snapshot. They are not part of this repository check. Declarations in the scanned slots are not the servers an editor loads.

## Quick start

Requires Node.js 20 or newer. Graphviz `dot` on `PATH` is optional. `analyze` and `compare` write an SVG when `dot` is available. `hosts` writes `hosts.svg` only with `--svg`. JSON and DOT are always written.

### 1. Try it

This command needs no GitHub token and no project install. The first run clones the public repository and builds the analyzer. Later runs use the npm cache.

```bash
npx --yes github:boue/harness-boundary-mapper -- --target /path/to/agent-repo --out /tmp/hbm-out
```

Put `--` before `--target`. npm then passes the analyzer flags through.

Optional `--root` flags add extra entry files or directories.

The analyzer writes only to `--out`, which must be outside the target repository. It parses source and project metadata without installing, compiling, or running the target.

### 2. Install into a project

To add the analyzer as a development dependency without a token:

```bash
npm install --save-dev github:boue/harness-boundary-mapper
```

Pin a commit when the revision must stay fixed:

```bash
npm install --save-dev github:boue/harness-boundary-mapper#COMMIT_SHA
```

Then run:

```bash
npm exec -- harness-boundary-mapper --target /path/to/agent-repo --out /tmp/hbm-out
```

Copy [docs/examples/capability-diff.yml](docs/examples/capability-diff.yml) to `.github/workflows/capability-diff.yml`. Keep [docs/examples/policy.json](docs/examples/policy.json) at that path. The job compares the pull request with its base. It exits `1` when the policy matches. It exits `2` when the inventory is incomplete.

To list the MCP files committed in the same repository, put `--` before `hosts` and pass `--project-only`:

```bash
npx --yes github:boue/harness-boundary-mapper -- hosts --project /path/to/agent-repo --out /tmp/hbm-hosts --project-only
```

It writes `host-census.json` and `hosts.dot` in mode `0600`. It does not start those servers. A project install also provides the `hbm` command:

```bash
npm exec -- harness-boundary-mapper hosts --project /path/to/agent-repo --out /tmp/hbm-hosts --project-only
```

The `npx` command from step 1 accepts the same subcommands after `--`. Without `--project-only`, `hosts` also reads the current user's Claude, Cursor, and Codex files. That read is a machine snapshot.

A registry install from GitHub Packages still needs a classic personal access token with `read:packages`. In the project that will use the package, add this `.npmrc`:

```text
@boue:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=TOKEN
```

```bash
npm install --save-dev @boue/harness-boundary-mapper
```

### 3. Inspect the boundaries

- `inventory.json` — schema-validated findings, evidence, coverage, and graph identities
- `graph.dot` — Graphviz source of truth
- `graph.svg` — rendered diagram when `dot` is available
- `host-census.json` — MCP declarations from the scanned slots, mode `0600`
- `hosts.dot` — Graphviz source for those declarations, mode `0600`
- `hosts.svg` — diagram written only when `hosts` runs with `--svg`

A complete run exits with `0`. An incomplete map exits with `2` so unresolved behavior can be reviewed instead of passing silently. See [Exit codes](#exit-codes).

### 4. Compare two inventories

Analyze base and head with the same recognizer, then compare their artifacts:

```bash
hbm diff \
  --base /tmp/hbm-base/inventory.json \
  --head /tmp/hbm-head/inventory.json \
  --format markdown \
  --out /tmp/capability-diff.md
```

The diff matches semantic capabilities across formatting and file moves. It distinguishes tool-exposure changes from effects that only exist elsewhere in the repository. JSON is the automation contract; Markdown is a review rendering.

When both directories already exist, one command analyzes them and writes the diff:

```bash
hbm compare \
  --base-dir /tmp/repo-base \
  --head-dir /tmp/repo-head \
  --out /tmp/hbm-compare \
  --no-svg \
  --format markdown
```

`compare` writes `base/inventory.json`, `head/inventory.json`, `capability-diff.json`, `capability-diff.md` when markdown is requested, and `compare.json` last. A directory without `compare.json` is not a finished comparison.

### 5. Read MCP files committed in the repository

`hbm hosts --project-only` reads the MCP files in the repository you name. It writes `host-census.json` and `hosts.dot`. It does not start those servers.

```bash
hbm hosts --project /path/to/agent-repo --out /tmp/hbm-hosts --project-only
```

`--project` is the repository root. The census lists declarations in those project files. Declarations in the scanned slots are not the servers an editor loads. Without `--project-only`, the command also reads the current user's Claude, Cursor, and Codex files. That read is a machine snapshot. See [Host census](#host-census).

## Agent skill

The included [Harness Boundary Mapper skill](skills/harness-boundary-mapper/SKILL.md) guides a coding agent through a capability review. It triggers on tool-registration, handler, permission, state, network, and process changes. The agent runs a checkout of this repository, or an `hbm` command already installed at the pinned version. It leaves the project under review unchanged, reads the inventory and the diff, and writes a summary a person can check.

The skill source is the folder `skills/harness-boundary-mapper/`. Install that folder into the directory the harness reads.

### Skills CLI

The [skills CLI](https://github.com/vercel-labs/skills) needs Node.js 22.20 or newer. From the project that should gain the skill:

```bash
npx skills add boue/harness-boundary-mapper --skill harness-boundary-mapper -a claude-code -a codex -a grok
```

Add `-g` to install the skill for every project on the machine. The current project is the default. After this repository changes, run:

```bash
npx skills update harness-boundary-mapper
```

| Harness | Flag | Project directory | User directory |
| --- | --- | --- | --- |
| Claude Code | `-a claude-code` | `.claude/skills/` | `~/.claude/skills/` |
| Codex, Grok Build, Cursor, Gemini CLI, GitHub Copilot, OpenCode | `-a codex`, `-a grok`, `-a cursor`, `-a gemini-cli`, `-a github-copilot`, `-a opencode` | `.agents/skills/` | `~/.agents/skills/` |

Codex also reads `.agents/skills` in each parent directory up to the repository root. Other `--agent` names are in the [skills CLI agent table](https://github.com/vercel-labs/skills/blob/main/docs/agents.md).

Claude Code calls the installed skill with `/harness-boundary-mapper`. Codex calls it with `$harness-boundary-mapper`. From Codex CLI 0.176, the initial skill list shows the name and the path.

### Codex skill installer

In Codex, ask for:

```text
$skill-installer install https://github.com/boue/harness-boundary-mapper/tree/main/skills/harness-boundary-mapper
```

The installer writes `$CODEX_HOME/skills/harness-boundary-mapper`. The default directory is `~/.codex/skills`. Codex reads `.agents/skills` and `~/.agents/skills`. Use the skills CLI with `-a codex` for those directories.

### Claude Code marketplace

```bash
claude plugin marketplace add boue/harness-boundary-mapper
claude plugin install harness-boundary-mapper@boue-harness-boundary-mapper
```

The marketplace file is `.claude-plugin/marketplace.json`. The plugin skill command is `/harness-boundary-mapper:harness-boundary-mapper`. A skill in `.claude/skills/` keeps the command `/harness-boundary-mapper`.

### npm package

When `@boue/harness-boundary-mapper` is already installed, sync the skill folder that the package ships:

```bash
npx skills sync -a claude-code -a codex -a grok
```

The package includes `skills/harness-boundary-mapper`. Installing the package from GitHub Packages needs a token with `read:packages`. `npx skills add boue/harness-boundary-mapper` uses the public GitHub repository and needs no package token.

### Copy the folder

Copy `skills/harness-boundary-mapper` into the project directory or the user directory from the table. Keep the folder name `harness-boundary-mapper`, with `SKILL.md` directly inside it.

## Why Harness Boundary Mapper exists

Agentic projects connect model-driven decisions to tools that can read files, change state, and call external services. Those capabilities are often spread across bootstrap code, registrations, handlers, and middleware, making the agent's effective boundary difficult to review.

### #1: The harness is hard to see

**The problem.** Understanding an agent means tracing entry points, imports, tool registrations, and external effects across the repository.

**The map.** The inventory and graph put those boundaries in one place, with source locations and evidence excerpts. Use them to onboard, plan changes, and locate capability-bearing code without manually tracing every import.

### #2: A small change can expand the agent's reach

**The problem.** Adding a registration or import can expose a new tool, state store, or external service as part of an otherwise ordinary pull request.

**The review.** Identical source produces identical JSON and DOT. Diff the artifacts between revisions to spot new capabilities and changed relationships, and retain them in CI for review.

### #3: Permission evidence is scattered

**The problem.** A tool's registration, implementation, side effects, and authorization checks can live in different functions or layers.

**The audit.** `permission-gating` edges show checks that precede later tool, state, or network findings in the same function. Capabilities without a visible gate become focused review leads; authorization could still exist in middleware or another layer.

### #4: Coding agents need boundary context

**The problem.** A coding or review agent can infer the wrong harness from file names or miss a side effect hidden behind a registration.

**The context.** Provide `inventory.json` as scoped input with stable IDs, source locations, and evidence excerpts. The agent can inspect the relevant implementation and explain its conclusions against concrete findings.

### Design principles

- **Map capability boundaries.** Show where execution starts, which tools become available, what state they touch, which services they contact, and what permission evidence surrounds those effects.
- **Prefer evidence over inference.** Findings come from a closed recognition matrix, and graph edges are added only when a documented relationship rule matches.
- **Treat uncertainty as output.** Dynamic names, URLs, callees, and keys become explicit `unknown` findings rather than plausible guesses.
- **Make inspection safe and repeatable.** Analysis never executes the target, and deterministic artifacts support reviews, diffs, and automation.

## Examples

The first two examples analyze included fixtures without executing them. Diagrams are embedded as PNG for consistent GitHub rendering, with SVG downloads for the vector originals. The third example reads the MCP config files in `fixtures/customer-ops-agent`. It does not start those servers.

### 1. Basic Graphviz diagram

Generate the diagram for the static-agent fixture:

```bash
npm run analyze -- --target fixtures/static-agent --out /tmp/hbm-static-agent
```

This complete run writes `inventory.json`, `graph.dot`, and `graph.svg` to `/tmp/hbm-static-agent`:

![Graphviz diagram of the static-agent fixture, showing entry points, module imports, a registered search tool, file and network access, and permission-gating edges](docs/images/static-agent-graph.png)

[Download the vector SVG](docs/images/static-agent-graph.svg)

The diagram shows:

- `start` edges from entry points to modules and `import` edges between modules.
- A `registers` edge from `src/tools.ts` to the `search` tool.
- `read` and `fetch` edges from `src/agent.ts#start` to `config.json` and the example API.
- `permission-gating` edges from `tools.search` to the file and network findings.

### 2. Reviewing a customer-operations agent

The `customer-ops-agent` fixture models a higher-impact scenario: an agent can look up orders and issue refunds. Its refund handler writes an audit file, calls a payment provider, and sends refund details to a caller-supplied webhook. This is the kind of change that deserves a capability review before deployment because a model-callable tool can move money and transmit customer data.

```bash
npm run analyze -- --target fixtures/customer-ops-agent --out /tmp/hbm-customer-ops
```

The expected result is `incomplete` with exit code `2` because the webhook destination is dynamic. Graphviz still renders the partial map, preserving both confirmed boundaries and the unresolved destination:

![Graphviz diagram of a customer-operations agent, contrasting a permission-gated order lookup with refund, audit-file, and dynamic-webhook side effects](docs/images/customer-ops-agent-graph.png)

[Download the vector SVG](docs/images/customer-ops-agent-graph.svg)

#### Insights from the graph

1. **The exposed capabilities are immediately visible.** `src/tools.ts` registers `lookup_order` and `issue_refund`. The inventory resolves their handlers as `lookupOrder` and `issueRefund`, and `reaches` edges connect each tool directly to its confirmed effects.
2. **The order lookup has visible authorization evidence.** `permission: orders.read` has `permission-gating` edges to both the order-cache write and the CRM lookup request. A reviewer can see which effects follow the check.
3. **The refund path needs authorization review.** `src/handlers.ts#issueRefund` has edges to the payment API, `refund-audit.log`, and a second network call, but none of those targets has a `permission-gating` edge. The analyzer found no later effect gated by a permission check in the same function.
4. **The second refund request has an unresolved destination.** The `network: fetch` node and separate `unknown: dynamic_url` node correspond to `fetch(webhookUrl, ...)`. The method and payload are visible in the source evidence, but the analyzer does not guess where customer refund data will be sent.
5. **Incomplete coverage is actionable.** Exit code `2` lets CI distinguish this result from a complete inventory. The graph and JSON identify a specific function and source span to investigate.

#### Recommended next actions

1. **Verify and enforce refund authorization.** Trace middleware and caller-side checks first. If centralized enforcement is absent, add a check such as `requirePermission("refunds.create")` before the payment and webhook calls, with tests for allowed and denied actors.
2. **Constrain webhook egress.** Replace the arbitrary `webhookUrl` with a fixed endpoint or validate it against an explicit HTTPS host allowlist before sending the refund payload. Include protection against redirects and internal-network destinations when the URL can be influenced by a user or model.
3. **Strengthen financial controls and auditability.** Add or verify order-ownership checks, refund limits, and idempotency keys. Record the actor, order, amount, and authorization decision in an access-controlled audit trail.
4. **Re-run and compare the artifacts.** A local authorization fix should add `permission-gating` edges for the refund effects. A fixed webhook should remove the `dynamic_url` unknown and allow a complete run. Review the JSON or DOT diff in the pull request so new capabilities and endpoints remain visible over time.

### 3. Declared MCP servers beside the customer-operations agent

Example 2 maps the TypeScript in `fixtures/customer-ops-agent`. This example reads the MCP config files in that same fixture. The command does not start those servers.

The project files declare these servers:

- `.mcp.json` declares `crm` as `node` with argument `servers/crm.js`, and `payments` as `https://payments.example.com/mcp`.
- `.cursor/mcp.json` declares that same `crm` command, and `notes` as `node` with argument `servers/notes.js`.
- `.codex/config.toml` declares that same `crm` command, and the same `payments` URL.

```bash
npm run analyze -- hosts --project fixtures/customer-ops-agent --out /tmp/hbm-customer-ops-hosts --project-only
```

The run is `complete` and exits `0`. The summary is `declarations found`. It writes `host-census.json` and `hosts.dot` in mode `0600`. `--project-only` skips the current user's files, so this diagram has only the three project slots. Add `--svg` when you want `hosts.svg` from the command. The picture below is rendered from `hosts.dot`:

![Graphviz diagram of the customer-ops MCP declarations. The three crm boxes point at one group labeled same published command and arguments. The payments and notes boxes have no group edge.](docs/images/customer-ops-hosts.png)

[Download the vector SVG](docs/images/customer-ops-hosts.svg)

The diagram shows:

- One box for each declaration. The label is the host, the scope, and the server name.
- `claude project crm`, `cursor project crm`, and `codex project crm` point at one group. Each entry publishes the command `node` and the argument `servers/crm.js`. The group label is `same published command and arguments`.
- `claude project payments` and `codex project payments` publish the same HTTPS URL. They have no group edge. An HTTP entry does not publish a command, so the census does not group it.
- `cursor project notes` publishes `node` with the argument `servers/notes.js`. No other entry publishes that argument list.
- The census records the command text. It does not check that `servers/crm.js` or `servers/notes.js` exists, and it does not start `node`.

The source graph in example 2 shows what this repository can reach. `lookup_order` calls `https://crm.example.com/v1/orders/lookup`. `issue_refund` calls `https://payments.example.com/v1/refunds` and a dynamic webhook. This census shows the servers the project files declare beside that code: one shared `crm` command, `https://payments.example.com/mcp` on Claude and Codex, and a `notes` command on Cursor. The census does not attach those declarations to the inventory tools. The two views together are the code boundary and the declaration ledger for the same workspace.

A run without `--project-only` also reads the current user's Claude, Cursor, and Codex files. That diagram can contain more boxes than this fixture. See [Host census](#host-census).

## Reference

### What the analyzer recognizes

| Category | Meaning |
| --- | --- |
| Entry points | Package `main` / `module` / `bin` / `exports`, root files, exported `main` / `cli` / `start`, `process.argv` bootstrap, and HTTP listen/setup in a root file |
| Tool registrations | `registerTool`, `addTool`, `tools: [...]`, MCP-style `.tool("name", ...)`, and a direct `tool({ name, execute })` call. A name is a string literal or one same-file `const` string. A computed name stays `unknown`. |
| State access | `fs` read/write, `localStorage` / `sessionStorage`, and `get` / `set` / `put` / `delete` on identifiers named as stores, caches, or databases |
| Network calls | `fetch`, `axios`, `got`, `http.request`, `https.request`, and `undici` request calls |
| Process execution | Bound `child_process` / `node:child_process` execution APIs and imported `execa`, with static command and argument evidence |
| Permission checks | `authorize`, `checkPermission`, `requirePermission`, `can`, `assertPermission`, permission-literal guards, and authorization middleware identifiers |

Each finding carries a stable ID, source location, evidence excerpt, and `known` or `unknown` status.

### Capability diffs

`hbm diff` validates two `2.0.0` inventories and requires matching `recognitionVersion` values. Regenerate legacy baselines and analyze both revisions with the same recognizer.

Semantic identity excludes source paths, offsets, excerpts, and occurrence IDs. Changes are classified as `added`, `removed`, `changed`, `resolution-changed`, or `indeterminate`. An existing effect newly reachable from a tool is a tool-exposure addition; an uncalled helper effect is only a repository-effect addition. Duplicate occurrences of an existing capability do not create a new capability.

Incomplete inputs remain visible in the diff. Confirmed additions and uniquely matched target changes are preserved, while an unpaired disappearance under incomplete head coverage is `indeterminate`. A dynamic destination becoming static is a resolution change rather than proof of a new runtime host.

Diff exit codes are `0` for a completed comparison, `2` for an incomplete or indeterminate comparison, and `1` for invalid or incompatible inputs. Capability changes do not force failure unless `--fail-on-change` is set. Use `--allow-incomplete` when incomplete evidence should be retained without producing exit `2`.

The JSON contract is available at `schema/capability-diff.schema.json`.

### Policy files

Pass `--policy <file>` to `hbm diff` to fail only when a rule matches a capability change:

```bash
hbm diff \
  --base /tmp/hbm-base/inventory.json \
  --head /tmp/hbm-head/inventory.json \
  --policy docs/examples/policy.json \
  --format markdown
```

The included [example policy](docs/examples/policy.json) rejects new process execution and changed payment exposures without permission evidence. A pull request can run that rule. Copy [docs/examples/capability-diff.yml](docs/examples/capability-diff.yml) to `.github/workflows/capability-diff.yml` and keep the policy file at `docs/examples/policy.json`. The job exits `1` when the policy matches. It exits `2` when the inventory is incomplete.

```json
{
  "version": "1.0.0",
  "rules": [
    {
      "id": "no-new-process-execution",
      "change": "added",
      "effectCategory": "processExecution"
    },
    {
      "id": "payment-requires-permission",
      "change": "any",
      "kind": "tool-exposure",
      "effectCategory": "networkCall",
      "targetIncludes": "payments",
      "requirePermission": "observed"
    }
  ]
}
```

Rules support these conditions:

| Field | Meaning |
| --- | --- |
| `change` | `added` matches additions only. `any` matches additions, changes, and resolution changes |
| `kind` | Optional `tool-exposure` or `repository-effect` filter |
| `effectCategory` | Optional `processExecution`, `networkCall`, or `stateAccess` filter |
| `targetIncludes` | Optional case-sensitive substring of the resolved target |
| `requirePermission` | Require `observed` permission presence for the changed exposure |
| `message` | Optional explanation included with a violation |

Policies evaluate diff changes, not unchanged inventory entries. JSON results include `policy.status` and violation details. Markdown includes a Policy section. A policy violation returns exit `1`, even with `--allow-incomplete`. The policy-file contract is available at `schema/policy.schema.json`.

### Tool capabilities

`inventory.json` includes confirmed tool-to-effect capabilities for statically resolved registrations and direct-call paths, including namespace-property handlers and calls. Each capability records the tool, effect, deterministic witness, trace status, and permission evidence. Uncalled helpers remain unscoped.

Permission presence is reported separately from enforcement. The analyzer does not treat a nearby check as proof of runtime authorization. Duplicate tool names, unresolved handlers, and computed callees remain explicit ambiguity or partial-trace results.

### Graph artifacts

Each box is labeled with its node kind and readable name. The DOT file retains stable node and edge identities even though the diagram displays readable labels.

Edges represent `start`, `call`, `registers`, `reaches`, `resource-access`, `permission-gating`, or `unknown` relationships. When a relationship or value cannot be resolved statically, the diagram includes an `unknown` node labeled with its reason, such as `dynamic_url` or `uncertain_relationship`. See the [graph evidence rules](COVERAGE.md#graph-evidence-rules).

### Unknown findings and coverage

`unknown` is a recorded result. The analyzer does not guess dynamic names, URLs, callees, keys, or permission subjects.

A completed run with any unknown finding or coverage diagnostic has `status: "incomplete"`. Absence of a finding is not proof that a boundary does not exist outside the supported pattern matrix.

Read [COVERAGE.md](COVERAGE.md) for roots, traversal, exclusions, the closed pattern matrix, negative examples, and unknown reason codes.

### Host census

`hbm hosts` reads the fixed Claude Code, Cursor, and Codex slot list `host-v1`. The paths are in [docs/host-matrix.md](docs/host-matrix.md).

```bash
hbm hosts --project <dir> --out <dir> [--repo <dir>] [--project-only] [--svg] [--allow-incomplete]
hbm hosts diff --base <host-census.json> --head <host-census.json> [--format json|markdown] [--out <file>] [--allow-incomplete] [--fail-on-change]
```

The command reads the current user's Claude, Cursor, and Codex files. `--project-only` skips those files. `CLAUDE_CONFIG_DIR` and `CODEX_HOME` select other directories when they are set.

`--out` receives `host-census.json` and `hosts.dot`. Both files use mode `0600`. `hosts.svg` is written only with `--svg`. Without `--svg`, the command does not start Graphviz, and it deletes a stale `hosts.svg`.

The census publishes the host, scope, slot id, server name, transport, command, arguments, URL scheme, host, port, and path, environment-key names, and `declaredEnabled` when the entry itself has that field. Environment values, headers, OAuth material, `envFile` contents, and bearer tokens are omitted. The command does not read `envFile`.

Command text, arguments, URL paths, server names, and environment-key names can still contain a secret. A change that exists only in an omitted field does not appear in `hbm hosts diff`.

A URL query, fragment, or userinfo is dropped before publication. The URL class also drops a default port, so `https://example.com:443/mcp` is stored as `https://example.com/mcp`.

`complete` means every scanned slot was read or was cleanly absent, and every entry was classified. Zero declarations use the summary `zero declarations in scanned slots`. Standard output is that status word.

`--repo` records whether a known command or argument points inside that directory. The check does not list the repository's tools.

A similarity group contains two or more declarations with the same published command and arguments. The DOT label is `same published command and arguments`.

`hbm hosts diff` pairs declarations by id. The id is the host, the scope, the slot id, and the server name. An added or removed entry counts when the other slot was read or absent. Otherwise the result is `indeterminate`. A field that moves between `known` and `unknown` is `resolution-changed`.

Exit `0` means every slot is read or absent and every entry is classified. Exit `2` means a slot or entry is unresolved. `--allow-incomplete` changes the exit code and leaves `status` as `incomplete`. Exit `1` means bad flags, an unreadable project, repo, or home, an unwritable output directory, a symlink at the output path, an output path that is a file just read, or an invalid diff. `--fail-on-change` returns `1` when a declaration changed. That result comes before exit `2`.

`schema/host-census.schema.json` and `schema/host-diff.schema.json` are the JSON contracts. This command leaves `inventory.json` and the source recognition version unchanged.

### CLI flags

| Scope | Flag | Effect |
| --- | --- | --- |
| Analyze and compare | `--no-svg` | Write JSON and DOT without invoking Graphviz or emitting a renderer diagnostic |
| Analyze, diff, and compare | `--allow-incomplete` | Return `0` for an incomplete analysis or comparison; the artifact retains `status: "incomplete"` |
| Diff and compare | `--fail-on-change` | Return `1` when the diff contains semantic changes, including an incomplete comparison with changes |
| Diff and compare | `--policy <file>` | Return `1` when a policy rule matches a capability change |
| Hosts | `--project-only` | Skip the current user's Claude, Cursor, and Codex files |
| Hosts | `--svg` | Write `hosts.svg`. Without this flag the command does not start Graphviz |
| Hosts | `--repo <dir>` | Record whether a known command or argument points inside this directory |
| Global | `--help`, `-h` | Print command usage and exit `0` |
| Global | `--version`, `-v` | Print the producer version and exit `0` |

Analyze and compare accept repeated `--root <path>` flags. Compare applies that list to both directories. Diff options include `--format json|markdown` and `--out <file>`; without `--out`, the diff is written to standard output. Compare `--out` is a directory, and `--format markdown` also writes `capability-diff.md` inside it.

### Exit codes

| Command | Code | Meaning |
| --- | --- | --- |
| Analyze | `0` | Complete inventory, or incomplete inventory with `--allow-incomplete` |
| Analyze | `2` | Successful but incomplete inventory without `--allow-incomplete` |
| Analyze | `1` | Abort (missing target, unloadable project, or unwritable output) |
| Diff | `1` | Invalid inputs, policy violations, or semantic changes with `--fail-on-change` |
| Diff | `2` | Incomplete or indeterminate comparison without `--allow-incomplete` and without a `--fail-on-change` failure |
| Diff | `0` | Complete comparison, or an allowed incomplete comparison without a `--fail-on-change` failure |
| Compare | `0`, `1`, `2` | Same meanings as diff. Exit `1` also covers nested directories, a write into either tree, and an aborted analysis |
| Hosts | `0` | Every scanned slot is read or absent, and every entry is classified |
| Hosts | `2` | A slot or entry is unresolved, unless `--allow-incomplete` is set |
| Hosts | `1` | Bad flags, unreadable project, repo, or home, unwritable output, symlink output, or output collision |
| Hosts diff | `0`, `1`, `2` | Same order as source diff. `--fail-on-change` returns `1` before the incomplete exit `2` |

### Open-source validation

Read the [hand-checked open-source results](docs/validation/README.md) for pinned analyses of Firecrawl MCP, Supabase MCP, and the MCP Everything reference server. The reports include reproduction commands, source-backed capability checks, and explicitly missed registration patterns.

### Development

For development in this repository, install dependencies with `npm ci`, then run:

```bash
npm test
npm run test:package
```

The package smoke test packs the library, installs it into a temporary consumer, and checks the executable, library exports, schema export, and generated artifacts.

`npm publish` sends the package to GitHub Packages at `https://npm.pkg.github.com`. Authenticate in your user `~/.npmrc` with a classic personal access token that has `write:packages`. Do not commit that token. The first published version is private until its visibility is changed in the package settings.

## License

Harness Boundary Mapper is available under the [MIT License](LICENSE).
