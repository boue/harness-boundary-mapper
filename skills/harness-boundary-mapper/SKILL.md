---
name: harness-boundary-mapper
description: Review TypeScript agent capabilities before merging changes. Use when a pull request touches tool registrations, handlers, permissions, state access, network calls, or process execution; when a user asks what an agent can access; or when a capability audit needs source-backed evidence. Runs Harness Boundary Mapper and explains its inventory, traces, diffs, policies, and limitations.
---

# Harness Boundary Mapper

Use the analyzer to produce evidence. Keep target code unexecuted and base every conclusion on generated artifacts and their source references.

## Procedure

### 1. Establish the review inputs

For a capability diff, identify base and head checkouts. Use the same Harness Boundary Mapper version for both. Keep every output directory outside its target repository.

Choose a pinned version, such as `1.0.1`. Install `@boue/harness-boundary-mapper` from GitHub Packages. The project `.npmrc` must map `@boue` to `https://npm.pkg.github.com`, and npm must authenticate there with a token that has `read:packages`. Use `npx --yes @boue/harness-boundary-mapper@1.0.1` when the package is not installed. Use `hbm` when it is installed.

Record each command's exit code:

- `0`: complete result, or an allowed incomplete result.
- `2`: incomplete result that needs targeted review.
- `1`: operational failure, invalid input, or a policy failure.

### 2. Analyze base and head

```bash
npx --yes @boue/harness-boundary-mapper@1.0.1 \
  --target /path/to/base-repo \
  --out /tmp/hbm-base \
  --no-svg

npx --yes @boue/harness-boundary-mapper@1.0.1 \
  --target /path/to/head-repo \
  --out /tmp/hbm-head \
  --no-svg
```

Add `--root <path>` for extra entry files or directories. Add `--allow-incomplete` only when the workflow accepts incomplete evidence and the report will preserve that status.

For a single-repository audit, analyze only the current checkout and inspect `inventory.json` and `graph.dot`.

### 3. Compare the inventories

```bash
npx --yes @boue/harness-boundary-mapper@1.0.1 diff \
  --base /tmp/hbm-base/inventory.json \
  --head /tmp/hbm-head/inventory.json \
  --format markdown \
  --out /tmp/hbm-capability-diff.md
```

Add `--fail-on-change` when any semantic change should return exit `1`. Keep JSON output for automation.

### 4. Apply policy when the review has explicit requirements

Use the repository's policy file or start with `docs/examples/policy.json` from the Harness Boundary Mapper repository.

```bash
hbm diff \
  --base /tmp/hbm-base/inventory.json \
  --head /tmp/hbm-head/inventory.json \
  --policy /path/to/policy.json \
  --format markdown \
  --out /tmp/hbm-capability-diff.md
```

Report every violation by rule ID. A policy failure returns exit `1`, including when incomplete results are allowed.

### 5. Inspect evidence and limitations

Read the diff and the underlying inventory findings for each reported change.

- **Inventory status:** `incomplete` identifies unresolved behavior or coverage. Treat it as a review lead.
- **Capabilities:** read `toolName`, `effectCategory`, `witness`, and the effect's source location. A witness shows static reachability.
- **Permission evidence:** `presence` records observed checks. `enforcement: "not_established"` limits the conclusion to presence.
- **Tool exposures:** an existing effect can become newly reachable from a tool without becoming a new repository effect.
- **Resolution changes:** a dynamic value becoming static improves resolution without proving a new runtime destination.
- **Indeterminate changes:** incomplete head coverage prevents a confirmed removal.
- **Unknown findings:** preserve their reason codes and source evidence. Unrecognized patterns leave gaps in coverage.
- **Policy results:** report `passed` or `failed` separately from inventory completeness.

Absence of a finding is not proof of absence outside the supported recognition matrix.

### 6. Prioritize actionable findings

Give priority to:

1. New process execution, especially static commands and changed arguments.
2. New network hosts or tool exposures to existing hosts.
3. New state writes or broader access modes.
4. Effects with `not_observed` or `unknown` permission presence.
5. Unresolved handlers, dynamic targets, duplicate registrations, and partial traces.
6. Incomplete coverage that could conceal additional effects.

For payment-related effects, check `requirePermission: "observed"` policy rules and then inspect the actual enforcement path. For each issue, name the smallest useful next action: inspect middleware, add authorization, constrain a host, add an allowlist, or resolve a coverage gap.

### 7. Report for a human

Use this structure:

```text
Result: complete | incomplete; policy passed | failed | not run

Changes:
- [tool or repository] [change type] [effect and target]
  Evidence: [source path and witness]
  Permission: [presence and enforcement limitation]
  Next action: [specific review or remediation]

Limitations:
- [unknown reason, affected path, and unresolved review question]

Validation:
- [analyzer and diff commands, exit codes, and policy file]
```

Account for every semantic delta and every policy violation. Group repeated occurrences without dropping their semantic meaning. Preserve incomplete status in the summary. Finish with concrete next actions and evidence links.
