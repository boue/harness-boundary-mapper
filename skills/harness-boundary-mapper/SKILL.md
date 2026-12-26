---
name: harness-boundary-mapper
description: Review TypeScript agent capabilities before merging changes. Use when a pull request touches tool registrations, handlers, permissions, state access, network calls, or process execution; when a pull request is compared with its base branch; when a user asks what an agent can access; or when a capability audit needs source-backed evidence. Runs one Harness Boundary Mapper producer and explains its inventory, diffs, policies, and limitations.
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

## 2. Resolve the two trees

Do this step only when the user asks to compare two trees, or a pull request with its base. A review of one directory skips this step and continues at step 3.

This step is done when the base directory and the head directory are ready, or the comparison result is `not run`.

When the review already has two directories, those directories are the two targets. Record `directories`.

When the review is one checkout and the user asks for a pull request against its base branch:

1. Set `BASE_REF` to the base ref the user names. When the user names no base ref, stop. The comparison result is `not run`.

2. Set `HEAD_REF` to the head ref the user names. When the user names no head ref, set `HEAD_REF` to `HEAD`. Resolve both refs to commits that are already local:

```bash
BASE_TIP=$(git -C "$REPO" rev-parse --verify --end-of-options "$BASE_REF^{commit}")
HEAD_COMMIT=$(git -C "$REPO" rev-parse --verify --end-of-options "$HEAD_REF^{commit}")
COMPARED_BASE=$(git -C "$REPO" merge-base "$BASE_TIP" "$HEAD_COMMIT")
```

3. Create two empty directories outside the checkout. Extract the compared base and the head commit:

```bash
set -o pipefail
git -C "$REPO" archive --format=tar "$COMPARED_BASE" | tar -x -C "$BASE_REPO"
git -C "$REPO" archive --format=tar "$HEAD_COMMIT" | tar -x -C "$HEAD_REPO"
```

Record `archive`, `COMPARED_BASE`, and `HEAD_COMMIT`.

When the user asks to include uncommitted files, use the live checkout as the head target only when `HEAD_COMMIT` equals this commit:

```bash
git -C "$REPO" rev-parse --verify --end-of-options HEAD
```

The base target is the archive of `COMPARED_BASE`. Record `live`. The report says the two trees differ in kind. When `HEAD_COMMIT` is a different commit, stop. The comparison result is `not run`.

The tree commands are `git rev-parse`, `git merge-base`, and `git archive`. The checkout stays unchanged.

A failed resolve, a failed `merge-base`, or a failed archive ends the comparison as `not run`. The Changes section names no pull-request capabilities. A one-directory analysis, when the user also asked for it, is a separate result.

Pass the two directories to the next step as `/path/to/base-repo` and `/path/to/head-repo`.

## 3. Analyze

Write each output directory outside the repository under review and outside both trees. Use the same command for every run. Repeat each `--root` on both runs, or pass `--root` on neither. For a pull-request comparison, leave `--allow-incomplete` off so exit `2` stays visible.

```bash
<command> --target /path/to/base-repo --out /tmp/hbm-base --no-svg
<command> --target /path/to/head-repo --out /tmp/hbm-head --no-svg
```

For one repository, analyze that checkout only. Add `--root <path>` for an extra entry file or directory.

Read `inventory.json`. Stdout is `complete` or `incomplete`. Exit `2` means the inventory is incomplete. Exit `0` with stdout `incomplete` has that same status. Exit `1` with no inventory ends the review as `not run`.

When stderr contains `output_inside_target`, choose a new output directory outside the repository and run that command once more.

This step is done when each requested inventory exists, or the result is `not run`.

## 4. Compare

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

## 5. Explain the evidence

Read `<runner>/COVERAGE.md` for what the producer recognizes. Apply these limits:

- Inventory status `incomplete` stays in the summary.
- `enforcement: "not_established"` means a check was seen. It does not establish that the check always runs.
- A tool exposure can make an existing effect reachable from a tool.
- A resolution change is a static value replacing a dynamic one.
- `indeterminate` is not a confirmed removal.
- Unknown findings keep their reason and their source evidence.
- Policy status is separate from inventory status.
- Absence of a finding is not proof of absence outside the supported recognition matrix.
- "No semantic capability changes." with status `incomplete` is not a capability-neutral pull request.

Give priority to new process execution, new network hosts, new state writes, effects with no observed permission, and incomplete coverage.

## 6. Report

```text
Result: complete | incomplete | not run
Policy: passed | failed | not run
Producer: checkout | installed | clone ; version ; commit or path
Trees: [base commit or directory] [head commit or directory] [directories | archive | live]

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

When the trees are `archive` or `live`, the Limitations section names `export-ignore`, `export-subst`, Git LFS pointer text, missing submodules, and absent `node_modules`. When `archive` is recorded and `git -C "$REPO" status --porcelain` is non-empty, say that uncommitted files were left out.

Account for every semantic delta and every policy violation. When the result is `not run` because no producer is available, or because a requested comparison did not resolve, the Changes section names no capabilities. A separate one-directory result keeps its own findings.
