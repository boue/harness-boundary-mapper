---
name: harness-boundary-mapper
description: Review TypeScript agent capabilities before merging changes. Use when a pull request touches tool registrations, handlers, permissions, state access, network calls, or process execution; when a user asks what an agent can access; or when a capability audit needs source-backed evidence. Runs one Harness Boundary Mapper producer and explains its inventory, diffs, policies, and limitations.
---

# Harness Boundary Mapper

Run one producer for the whole review. Read the files it writes. Leave the repository under review unchanged.

The producer pin is commit `72d4b12a651773b4e361f249da1b276ef7a2fe01`, version `1.0.1`.

Follow this file. A copy of this skill inside a cloned producer is an older procedure.

## 1. Resolve one producer

Stop at the first producer that passes its check. Record the kind, the command, the `--version` output, and `git rev-parse HEAD` when the producer is a git tree.

This step is done when that record exists, or when the result is `not run`.

1. **Checkout.** Use the directory that contains this file at `skills/harness-boundary-mapper/SKILL.md` and a `package.json` whose `name` is `@boue/harness-boundary-mapper`, when that directory is outside the repository under review. If `dist/cli.js` is missing, run `npm ci` there. The command is `node <checkout>/dist/cli.js`.
2. **Installed.** Use `hbm` when `hbm --version` prints `1.0.1`. Record the path from `command -v hbm`.
3. **Clone.** Create a directory outside the repository under review and run:

```bash
git clone https://github.com/boue/harness-boundary-mapper.git "$RUNNER"
git -C "$RUNNER" checkout --detach 72d4b12a651773b4e361f249da1b276ef7a2fe01
npm ci --prefix "$RUNNER"
node "$RUNNER/dist/cli.js" --version
```

The command is `node "$RUNNER/dist/cli.js"`. `--version` must print `1.0.1`.

When no producer is available, stop. The result is `not run`.

## 2. Analyze

Write each output directory outside the repository under review. Use the same command for every run.

```bash
<command> --target /path/to/base-repo --out /tmp/hbm-base --no-svg
<command> --target /path/to/head-repo --out /tmp/hbm-head --no-svg
```

For one repository, analyze that checkout only. Add `--root <path>` for an extra entry file or directory.

Read `inventory.json`. Stdout is `complete` or `incomplete`. Exit `2` means the inventory is incomplete. Exit `0` with stdout `incomplete` has that same status. Exit `1` with no inventory ends the review as `not run`.

When stderr contains `output_inside_target`, choose a new output directory outside the repository and run that command once more.

This step is done when each requested inventory exists, or the result is `not run`.

## 3. Compare

Compare only when both inventories came from the same command.

Use a policy file in the repository under review when the review has one. Otherwise use `<runner>/docs/examples/policy.json` when that file exists. Otherwise omit `--policy`.

```bash
<command> diff \
  --base /tmp/hbm-base/inventory.json \
  --head /tmp/hbm-head/inventory.json \
  --policy /path/to/policy.json \
  --format markdown \
  --out /tmp/hbm-capability-diff.md
```

Exit `1` after the diff file is written is a policy result. Read the file. Exit `1` with no diff file ends the review as `not run`.

This step is done when the diff file is read, or the review has only one inventory.

## 4. Explain the evidence

Read `<runner>/COVERAGE.md` for what the producer recognizes. Apply these limits:

- Inventory status `incomplete` stays in the summary.
- `enforcement: "not_established"` means a check was seen. It does not establish that the check always runs.
- A tool exposure can make an existing effect reachable from a tool.
- A resolution change is a static value replacing a dynamic one.
- `indeterminate` is not a confirmed removal.
- Unknown findings keep their reason and their source evidence.
- Policy status is separate from inventory status.
- Absence of a finding is not proof of absence outside the supported recognition matrix.

Give priority to new process execution, new network hosts, new state writes, effects with no observed permission, and incomplete coverage.

## 5. Report

```text
Result: complete | incomplete | not run
Policy: passed | failed | not run
Producer: checkout | installed | clone ; version ; commit or path

Changes:
- [tool or repository] [change type] [effect and target]
  Evidence: [source path and witness]
  Permission: [presence and enforcement limitation]
  Next action: [specific review or remediation]

Limitations:
- [unknown reason, affected path, and unresolved review question]

Validation:
- [command, exit code, inventory status, policy path]
```

Account for every semantic delta and every policy violation. When the result is `not run`, the Changes section names no capabilities.
