# Skill install plan

Direct install of `skills/harness-boundary-mapper` for Claude Code, Codex, Grok Build, and the other harnesses that read the same skill folder. The source stays one folder. Each harness install is a link or a copy into the directory that harness reads.

Branch: `feat/skill-install`, from local `main` at `43c6b51`. No push.

Status: complete on this branch.

- Task 1 is commit `04a79e5`.
- Task 2 is commit `eea98bc`. `npm test` passed.
- Task 3 is commit `a6f0e4c`. `claude plugin validate --strict .` passed with source `./skills/harness-boundary-mapper`. `npx skills add . --list` found one skill, `harness-boundary-mapper`.
- Task 4 is commit `dd87148`. `npm test` passed, 52 tests. `npm run test:package` passed on that tree. After that commit, `npx skills add . --list` still found one skill.
- Task 5 is the commit that records this status.

## Goal

A person can install the skill with the skills CLI, with Codex `$skill-installer`, with Claude Code's marketplace, from an already installed npm package, or by copying the folder. The README states the command and the directory for each way. `npm test` locks the folder contract, the marketplace entry, and those README commands.

## Out of scope

- No edit to the skill procedure in `SKILL.md`. The skill stays a review procedure.
- No second skill folder under `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, or `.codex/skills/` in this repository. Those directories are install targets.
- No producer SHA in the README skill section.
- No `npx` of `@boue/harness-boundary-mapper`, no `.npmrc`, and no package token inside the skill.
- No `agents/openai.yaml`.
- No CI job that runs the skills CLI. That CLI needs Node.js 22.20, and CI also runs Node.js 20.
- No `claude plugin marketplace add`. That command writes user settings. Validation uses `claude plugin validate`.
- No version bump and no publish.

## Tasks

### 1. Record this plan

Done. Commit `plan.md`.

Proof: the file is the only change.

### 2. Lock the install contract

Done.

`tests/skill.test.ts` checks all of these:

- Frontmatter `name` is `harness-boundary-mapper` and matches the parent directory.
- `description` is one non-empty line of at most 1024 characters.
- `package.json` `files` includes `skills`.
- This repository has no install-target skill directory.

Proof: `npm test`.

### 3. Add the Claude Code marketplace

Done. The source stayed `./skills/harness-boundary-mapper`.

Add `.claude-plugin/marketplace.json`.

- Marketplace `name` is `boue-harness-boundary-mapper`.
- `owner.name` is `Germain Boue`.
- One plugin, `name` `harness-boundary-mapper`.
- `source` is `./skills/harness-boundary-mapper`, the directory whose root is `SKILL.md`.

`tests/skill.test.ts` checks those fields and that `SKILL.md` is in the source directory.

Proof: `npm test`, `npx skills add . --list` still reports one skill, and `claude plugin validate .` passes. If validate rejects a plugin root that is only `SKILL.md`, switch `source` to `./` and set `skills` to `["./skills/harness-boundary-mapper"]`, then repeat the three checks.

### 4. Document each harness in the README

Done.

Replace the single copy sentence under `## Agent skill` with the install ways below. Keep the two sentences that describe the review and the pinned producer. Do not add the producer SHA.

1. Skills CLI, Node.js 22.20 or newer:

   `npx skills add boue/harness-boundary-mapper --skill harness-boundary-mapper -a claude-code -a codex -a grok`

   `-g` installs for every project. Omit `-g` for the current project.

2. Directories:
   - Claude Code: `.claude/skills/` and `~/.claude/skills/`. Flag `-a claude-code`. Command `/harness-boundary-mapper`.
   - Codex, Grok Build, Cursor, Gemini CLI, GitHub Copilot, and OpenCode: `.agents/skills/` and `~/.agents/skills/`. Codex also reads `.agents/skills` in parent directories up to the repository root. Commands use `$harness-boundary-mapper` in Codex.
   - Link the skills CLI agent table for any other `--agent` name.

3. Update: `npx skills update harness-boundary-mapper`.

4. Codex `$skill-installer` URL for `skills/harness-boundary-mapper` on `main`. That installer writes `$CODEX_HOME/skills`, default `~/.codex/skills`. Point readers who want the scanned directories to the skills CLI with `-a codex`. From Codex CLI 0.176, the initial list shows the name and the path.

5. Claude Code marketplace:

   `claude plugin marketplace add boue/harness-boundary-mapper`

   `claude plugin install harness-boundary-mapper@boue-harness-boundary-mapper`

   The plugin skill command is `/harness-boundary-mapper:harness-boundary-mapper`.

6. Package sync, after the npm package is installed: `npx skills sync -a claude-code -a codex -a grok`. The public path remains the GitHub repository.

7. Manual copy of `skills/harness-boundary-mapper` into the directory from the table. The folder name stays `harness-boundary-mapper`.

`tests/skill.test.ts` asserts those commands and paths, and asserts the README has no `72d4b12`.

Proof: `npm test`, then `npx skills add . --list` still reports one skill.

### 5. Mark this plan complete

Done. Check the tasks in this file after 2, 3, and 4 are on the branch.

Proof: `npm run test:package` once, after the README commit. The package already ships `skills/` and `README.md`. The marketplace file stays out of the npm package.

## Landing order

1. Plan file.
2. Contract test.
3. Marketplace and its test.
4. README and its test.
5. Checked plan, after the package smoke test.

Each commit stands on the one before it. Task 4 names the marketplace from task 3. Task 2 does not depend on task 3.
