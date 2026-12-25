# Harness Boundary Mapper

Copyright (c) 2026 Germain Boue

Harness Boundary Mapper is a read-only static analyzer for one TypeScript agent repository. It inventories entry points, tool registrations, state access, network calls, and permission checks, then writes a JSON inventory and a Graphviz diagram. Unresolved dynamic behavior is recorded as `unknown`. The target agent is never executed.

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
