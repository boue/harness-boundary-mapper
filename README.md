# Harness Boundary Mapper

Copyright (c) 2026 Germain Boue

Harness Boundary Mapper is a read-only static analyzer for one TypeScript agent repository. It inventories entry points, tool registrations, state access, network calls, and permission checks, then writes a JSON inventory and a Graphviz diagram. Unresolved dynamic behavior is recorded as `unknown`. The target agent is never executed.

## Why agentic projects use it

Agentic projects connect model-driven decisions to tools that can read files, change state, and call external services. A small registration or import change can therefore expand the agent's effective capabilities. Harness Boundary Mapper makes those capabilities visible as source-linked, reviewable artifacts before the agent runs.

Use the inventory and graph to:

- **Onboard and plan changes:** locate entry points, capability-bearing modules, tool registrations, and external effects without manually tracing every import.
- **Review capability changes:** diff the deterministic JSON or DOT between revisions to spot added tools, new state or network access, and changed relationships.
- **Audit permission evidence:** find checks that gate later tool, state, or network findings in the same function, and focus review on capabilities whose expected gate is not visible in the graph.
- **Guide coding and review agents:** provide `inventory.json` as scoped context with stable IDs, source locations, and evidence excerpts, so an agent can inspect the relevant code instead of inferring the harness from file names.
- **Check analysis coverage in CI:** retain the generated artifacts and use exit code `2` to surface unresolved behavior or incomplete coverage for human review.

## Philosophy

- **Map capability boundaries.** The important questions are where execution starts, which tools become available, what state they touch, which services they contact, and what permission evidence surrounds those effects.
- **Prefer evidence over inference.** Findings come from a closed recognition matrix. Each one points back to source, and graph edges are added only when a documented relationship rule matches.
- **Treat uncertainty as output.** Dynamic names, URLs, callees, and keys become explicit `unknown` findings. An incomplete map invites targeted review; it does not fill gaps with plausible guesses.
- **Make inspection safe and repeatable.** Analysis does not execute the target, and identical source produces identical JSON and DOT. Teams can review, diff, and automate the results without granting the target code execution.

## Requirements

- Node.js 20 or newer
- Graphviz `dot` on `PATH` if you want a rendered SVG. JSON and DOT are always written.

## Install

Install a pinned commit while the package is distributed from GitHub:

```bash
npm install --save-dev github:boue/harness-boundary-mapper#COMMIT_SHA
```

For development in this repository, run `npm ci`.

## Run

```bash
npm exec -- harness-boundary-mapper --target /path/to/agent-repo --out /tmp/hbm-out
```

Optional `--root` flags add extra entry files or directories.

Outputs in the designated directory:

- `inventory.json` — schema-validated inventory
- `graph.dot` — Graphviz source of truth
- `graph.svg` — rendered diagram when `dot` is available

## Example Graphviz diagram

From this repository, generate the diagram for the included static-agent fixture:

```bash
npm run analyze -- --target fixtures/static-agent --out /tmp/hbm-static-agent
```

The command analyzes the fixture without executing it and writes `inventory.json`, `graph.dot`, and `graph.svg` to `/tmp/hbm-static-agent`. The resulting SVG looks like this:

![Graphviz diagram of the static-agent fixture, showing entry points, module imports, a registered search tool, file and network access, and permission-gating edges](docs/images/static-agent-graph.svg)

Each box is labeled with its node kind and readable name. This example shows:

- `start` edges from entry points to modules and `import` edges between modules.
- A `registers` edge from `src/tools.ts` to the `search` tool.
- `read` and `fetch` edges from `src/agent.ts#start` to `config.json` and the example API.
- `permission-gating` edges from `tools.search` to the file and network findings.

The DOT file retains stable node and edge identities even though the diagram displays their readable labels. When a relationship or value cannot be resolved statically, the diagram includes an `unknown` node labeled with its reason, such as `dynamic_url` or `uncertain_relationship`.

Exit codes:

- `0` — complete inventory
- `2` — successful but incomplete inventory (`unknown` findings or coverage diagnostics)
- `1` — abort (missing target, unloadable project, or unwritable output)

The analyzer writes only to `--out`, which must be outside the target repository. It parses source and project metadata. It does not install, compile, or run the target.

## Inventory categories

| Category | Meaning |
| --- | --- |
| Entry points | Package `main` / `module` / `bin` / `exports`, root files, exported `main` / `cli` / `start`, `process.argv` bootstrap, and HTTP listen/setup in a root file |
| Tool registrations | `registerTool`, `addTool`, `tools: [...]`, and MCP-style `.tool("name", ...)` with statically visible names and handlers |
| State access | `fs` read/write, `localStorage` / `sessionStorage`, and `get` / `set` / `put` / `delete` on identifiers named as stores, caches, or databases |
| Network calls | `fetch`, `axios`, `got`, `http.request`, `https.request`, and `undici` request calls |
| Permission checks | `authorize`, `checkPermission`, `requirePermission`, `can`, `assertPermission`, permission-literal guards, and authorization middleware identifiers |

Each finding carries a stable id, source location, evidence excerpt, and `known` or `unknown` status.

## Unknown findings

`unknown` is a recorded result. The analyzer does not guess dynamic names, URLs, callees, keys, or permission subjects.

A completed run with any unknown finding or coverage diagnostic has `status: "incomplete"`. Absence of a finding is not proof that a boundary does not exist outside the supported pattern matrix.

Read `COVERAGE.md` for roots, traversal, exclusions, the closed pattern matrix, negative examples, and unknown reason codes.

## Tests

```bash
npm test
npm run test:package
```

The package smoke test packs the library, installs it into a temporary consumer, and checks the executable, library exports, schema export, and generated artifacts.
