# Host census plan

Status: implemented on `feat/host-census`. Revised after `docs/host-census-plan-review.md`. The branch is not merged.

Copyright (c) 2026 Germain Boue

This plan records how Harness Boundary Mapper can use one idea from a local multi-agent MCP map, without copying that product's code. The idea is: read the MCP configs of many AI agents, Claude Code, Cursor, and Codex among them, into one local map.

The source product for the idea is the public description of [zz-plant/ambit](https://github.com/zz-plant/ambit). This repository does not take its code, path table, schema, or wording.

## What the census is

The census is a ledger of MCP server declarations found in a frozen list of slots. It is not the set of servers the editor will load. It is not an outage map.

- The source inventory says what one TypeScript repository can touch. It stays schema `2.0.0`. The recognition version is the source matrix version.
- The host census says which declarations were found in the scanned slots.
- A path check can say that a command or argument points inside a repository the caller names. It does not attach that repository's tools to the declaration.

A reviewer can see:

- A declaration in a scanned editor slot.
- The same published command and arguments on more than one declaration.
- A command or argument whose path is inside `--repo`.

The census does not say that a server answers, that a tool is absent from an editor, or that removing one server breaks another.

`complete` means every slot in this matrix was read or was cleanly absent, and every recognized entry was classified. It does not mean every server on the machine is known. Zero declarations are reported as "zero declarations in scanned slots."

## How the questions land

| Question | First branch |
| --- | --- |
| Which servers are declared in the scanned slots? | Read those files. |
| Which servers does the editor load? | Not observed. Approvals, trust, plugins, UI toggles, managed policy, and other files are not read. |
| Which servers answer? | Not observed. The command does not start a configured server, helper, or network connection. |
| How much context does each one use? | Not observed. No token count. |
| What is shared? | Declarations whose published command and arguments are the same. This is not a shared failure. |

## Field states

Use these words and no others.

| State | Meaning | Makes the census incomplete? |
| --- | --- | --- |
| `known` | Classified and published. | No |
| `unknown` | The field was present and could not be classified. | Yes |
| `withheld` | The value was read and is not published. | No |
| `not_observed` | This command did not look. | No |
| `not_applicable` | This host or transport has no such field. | No |

Credential values are `withheld`. They are not `not_observed`. Withholding does not make an entry incomplete.

`not_observed` covers liveness, context size, runtime failure, effective enablement, tool allow-lists, and which scope wins.

## Public fields

Publish only these fields. Do not scrub strings for secret shapes. Do not publish raw excerpts, parser text, headers, OAuth objects, `envFile` contents, bearer tokens, or helper commands. Do not read `envFile`.

- Host, scope, slot id, and server name.
- Transport.
- Command and arguments, when they are known strings.
- URL scheme, host, port, and path.
- Environment-key names from that entry's `env` object only.
- `declaredEnabled` when the server entry itself has that field. Otherwise `not_applicable`.

Command, arguments, URL path, server name, and environment-key names can still contain a secret or a private path. The census publishes them because they are the declaration. A secret-only change in a withheld field is not visible in a diff. Say that in the JSON limitations and in the Markdown report.

If a URL has userinfo, a query, or a fragment, drop those parts from the published URL. Do not put that entry in a URL similarity group. Stripped URLs can hide a difference between two endpoints.

Environment-key names are labels on one entry. Do not group entries by those names. `PATH` and `API_KEY` are not evidence of a shared credential.

## Consensus that still holds

- Leave `inventory.json` alone. Host facts go in `host-census.json`.
- Add a new subcommand with its own parser. `analyze` and `diff` ignore unknown tokens. `hbm hosts` and `hbm hosts diff` reject unknown flags, missing values, and unexpected positionals.
- Route `hosts diff` before `hosts`. Subcommand help must work. The global help check must not swallow it.
- Start with Claude Code, Cursor, and Codex. Do not promise 16 agents.
- One `hostMatrixVersion` covers the path list, the parse rules, the public fields, and the declaration identity. A diff requires an equal version. Adding a host later bumps that version. Do not add a second version field in this branch.
- Do not edit editor configs.
- Tests pass a fixture home directory and a fixture environment into the collector. Tests do not call `os.homedir()` on the developer machine.
- The agent skill stays unchanged.
- Do not change `PRODUCER_VERSION`. Source fixtures stay `1.1.0`. A package release is a later commit.

## Slots

`--project` is the workspace root the caller names. The command does not walk parent directories, does not merge profiles, and does not discover monorepo packages.

Running `hbm hosts` reads the current user's Claude, Cursor, and Codex files. `--project-only` skips user files. The help text says this. The command does not read another account, a container, or a remote host.

Honor `CLAUDE_CONFIG_DIR` for Claude and `CODEX_HOME` for Codex when they are set. Otherwise use the current user's home. The exact paths are locked from current vendor docs before `hostMatrixVersion` is frozen. This plan does not copy another project's path table.

First-branch boundary:

- Claude Code: project file, plus user and `local` declarations. `local` is a scope, not a second product. Claude stores project-specific local entries in the user file. See the [Claude MCP scope table](https://code.claude.com/docs/en/mcp#mcp-installation-scopes) and [Claude directory reference](https://code.claude.com/docs/en/claude-directory).
- Cursor: project `.cursor/mcp.json` and user `~/.cursor/mcp.json`, as documented. UI toggles, extension registration, and team or cloud distribution are not scanned. Effective enablement stays `not_observed`.
- Codex: one user `config.toml` and one project file at the `--project` root. No parent walk, no profile, no cloud, and no system layer. See [Codex configuration](https://developers.openai.com/codex/config-file/config-basic).

Not scanned, and named as such in the report: plugins, managed configuration, connectors, team or cloud distribution, extension registration, CLI-provided servers, and remote executors.

`absent` means the expected path returned `ENOENT`. Permission errors, wrong file types, loops, and dangling links are unresolved. The slot is then incomplete.

A general settings file that parses and has no server table has zero declarations. A dedicated MCP file that is present but is not a server table makes that slot incomplete. An empty table is zero declarations.

Duplicate server names, or duplicate keys that `JSON.parse` would collapse, make that slot incomplete. Do not keep the last key.

One bad entry stays unresolved. Sibling entries are kept. The slot is incomplete.

Unknown keys inside a server entry are ignored. The table must still be an object, and each entry must be an object. Ignored keys can affect launch. That effect is `not_observed`.

JSON files use `JSON.parse`. Codex uses one maintained TOML library. A parse failure, a wrong root type, or invalid text makes that slot incomplete. Do not write a parser.

Read regular files only. A file larger than 1 MiB is unresolved. Follow a symlink only when its target is a regular file in the same config directory. Otherwise the slot is unresolved.

Files are read one after another. The census is not one instant.

The command does not choose a winning scope. Claude has `local`, `project`, and `user`. Codex has layers this branch does not read. There is no generic two-layer precedence rule.

## Transports

- `stdio` when the entry has a command and no URL.
- `http` when the entry has a URL and no command.
- Any other shape, including both, neither, or an unsupported type, is `unknown`. That entry is unresolved and the slot is incomplete.

Do not expand `${...}` or environment variables. A command, argument, or URL that contains `$` or `%` interpolation is `unknown`.

Relative paths resolve against `--project` only.

## Path check

`--repo` is optional. There is no `--inventory` flag in this branch. An inventory from another tree cannot be tied to `--repo`, and capability ids change when source moves.

When `--repo` is set, a known command or a known argument that normalizes to a path inside that directory is `path_in_repo`. Otherwise it is `no_path_in_repo`. Without `--repo` the status is `not_requested`.

`path_in_repo` does not mean the repository implements that server. It does not list tools or capabilities. A URL is not matched to source network findings. The reverse claim, "a source tool is not configured," is not part of this branch.

## Similarity groups

A group is two or more declarations with the same known command and the same known arguments. Disabled entries stay in the ledger and stay out of groups. Unresolved entries, withheld commands, and URLs that dropped a query, fragment, or userinfo are not grouped.

The group id is the sorted declaration ids. Do not hash the raw command.

The report calls these groups "same published command and arguments." It does not say that one failure breaks the others. Working directory, `PATH`, package version, and remote environment can still differ.

## Census document

`host-census.json` has its own schema. `additionalProperties` is false. `diffInventories` does not read it.

Each slot records its id and its outcome: `read`, `absent`, or `unresolved`.

Each declaration id is `host + scope + slot id + server name`. The launch command is not part of the id.

Evidence is the slot id and a JSON pointer or TOML path. No absolute home path. No raw substring. No timestamp in the body.

Sort slots, entries, environment-key names, diagnostics, and groups by code unit. Keep argument order.

Write `host-census.json` with mode `0600`. Write it to a temporary file in `--out`, then rename it into place. Refuse a destination that is a symlink or that is one of the files just read. Do not forbid the rest of the home directory.

Stdout is one status line. Host errors print a code and a slot id. They do not print the raw parser message. The same public fields are the only strings in JSON, DOT, Markdown, stdout, and stderr.

## Diff

`hbm hosts diff` compares declaration fields only. Path-check results and groups are not declaration changes.

Exit 1 when the matrix versions differ, the `--project` paths differ, the slot-id sets differ, or the input is invalid. This does not prove both files came from the same machine. User-scope edits across machines look like changes.

Pair entries by declaration id.

- A head-only entry is `added` only when the base slot was `read` or `absent`.
- A base-only entry is `removed` only when the head slot was `read` or `absent`.
- Otherwise that pair is `indeterminate`.
- A published field that moves between `known` and `unknown` is `resolution-changed`.
- A transport change is `changed`.
- Withheld fields are outside the diff.

`--fail-on-change` counts declaration changes and returns 1 before the incomplete exit 2. That matches source `diff`. Indeterminate results with no declaration change still exit 2. `--allow-incomplete` changes only the exit code. The report still says the diff is incomplete.

An empty change list is "no detected declaration changes," with the slot coverage and the withheld-field limit beside it.

The diff schema records the two matrix versions, the two project paths, and the changes. Each change has the declaration id, the class, and the field names. `additionalProperties` is false.

## Graph

`hosts.dot` is separate from the source `graph.dot`. One node per declaration. One node per similarity group. An edge goes from a member to its group node, not from member to member. The label is host, scope, and server name. Escape control characters.

SVG is off unless the user passes `--svg`. `--svg` may run Graphviz. Without `--svg`, do not run Graphviz, and delete a stale `hosts.svg` in `--out` if one is present.

## Command shape

```bash
hbm hosts --project <dir> --out <dir> [--repo <dir>] [--project-only] [--svg] [--allow-incomplete]
hbm hosts diff --base <host-census.json> --head <host-census.json> [--format json|markdown] [--out <file>] [--allow-incomplete] [--fail-on-change]
```

Exit 1: bad flags, unreadable `--project` or `--repo`, unwritable `--out`, output collision, or invalid diff input.

Exit 2: a slot or entry is unresolved, unless `--allow-incomplete` is set. The JSON is still written.

Exit 0: every slot is `read` or `absent`, and every entry is classified.

## Tasks

1. Lock paths, file formats, server-table keys, scopes, and the two environment overrides from current vendor docs. Freeze `hostMatrixVersion` after that list is written.
2. Add the census schema, the diff schema, the TypeScript types, and the package export entries.
3. Read the slots. Apply the allowlist. Record per-slot status.
4. Build similarity groups and `hosts.dot`.
5. Diff two census files by declaration id and slot coverage.
6. Add the strict `hosts` parser, help, and exit codes.
7. Export the collect and diff functions from the library.
8. Test the cases below. Extend the package smoke test to run both commands and to import both schemas.
9. Document the command, the privacy boundary, and the limits in `README.md` and `COVERAGE.md`.

Tests, at minimum:

- A general settings file with no server table has zero declarations.
- A dedicated MCP file with a bad table is incomplete.
- Duplicate keys are incomplete.
- `ENOENT` is `absent`. A permission error is unresolved.
- Env values, headers, and raw excerpts appear in no output channel.
- `--project-only` does not read the home fixture.
- The fixture server command is not executed.
- Without `--svg`, Graphviz is not started.
- A symlink destination is refused.
- An incomplete base slot makes a head-only entry `indeterminate`.

## Customer-ops example

The source map still shows `lookup_order` behind `orders.read`, and `issue_refund` with the payment call, the audit file, and the dynamic webhook.

The census can show that a scanned slot declares a server whose command path is inside that repository. It does not attach `issue_refund` to that declaration. It does not say the server is up. It does not say another editor breaks when this declaration is removed.

## Later branch

A second branch can add an opt-in probe as its own file. Default `hbm hosts` still does not run it.

- The probe may list tools. It does not call them.
- Schema size is the byte length of that list, or `unknown`.
- A token figure is allowed only when the tokenizer is named.
- Starting a stdio command from a config file runs that command as the user. That branch needs its own safety review.

That probe is not part of `feat/host-census`.

## What this plan refuses

- Copying another project's source, parsers, or path table.
- Folding host facts into `inventory.json` or `graph.dot`.
- Treating a configured command as a source `processExecution` finding.
- A capability-policy file for host declarations.
- Publishing one integer as the context cost of a server.
- Grouping by environment-key name.
- Linking an inventory, or listing repository tools on a declaration.
- Scanning every account on the machine.
- A Windows CI job in this branch. Tests use fixture paths.
- Content hashes of raw config files, a second matrix version, and a safe-field registry.
- Editing agent config files.
