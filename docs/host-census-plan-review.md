# Host census plan review

## Verdict

The plan has a sound architectural boundary: host configuration stays separate from source inventory, policy, and source graphs. It is **not implementation-ready**. The largest problems are:

1. It mixes a **declared-configuration census** with language implying effective configuration and outage impact.
2. Claude Code's default `local` scope is missing.
3. Secret handling conflicts with storing commands, arguments, URLs, evidence, and launch keys.
4. Diff identity, comparability, and incomplete-base behavior are undefined.
5. "Complete" lacks a per-slot coverage model.
6. Source linking can over-attribute every repository tool to an arbitrary in-repo path.
7. Default SVG rendering contradicts the literal no-process statement.

The recommended correction is to define the feature as an **evidence ledger of declarations found in explicitly scanned slots**, with derived similarity groups and cautiously labelled source associations.

## Iteration log

- **Holistic scan:** Refined the model from "read MCP files" to "collect declarations with provenance," then to "compare compatible declaration ledgers." This exposed missing subject identity, per-slot coverage, reverse-join ownership, and collection provenance.
- **Logic and bugs:** Attacked false-complete and false-diff cases. This surfaced duplicate JSON keys, valid files without MCP tables, incomplete-base additions, redacted-value equality, stale inventories, symlink writes, and source-location ID churn.
- **Framework and repository standards:** Checked the current Node/TypeScript architecture. Host parsing cannot reuse permissive source CLI parsers; Graphviz starts subprocesses; source capability IDs embed location-sensitive finding IDs; new schemas require package exports and smoke coverage.
- **Optimization:** Refined the design toward bounded reads, allowlist projection, per-slot diagnostics, stable declaration IDs, derived groups, star-shaped graphs, deterministic ordering, and staged artifact publication.

## Convergence matrix

`C` = Constraint, `F` = Failure, `A` = Analogy, `O` = Ownership, `T` = Tradeoff.

| Decision | C | F | A | O | T | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Model declared configuration, not effective runtime state | yes | yes | yes | yes | yes | Consensus |
| Represent Claude `local` scope | yes | yes | yes | yes | yes | Consensus |
| Separate `withheld`, `unknown`, `not_observed`, and `not_applicable` | yes | yes | yes | yes | yes | Consensus |
| Maintain per-slot and per-entry coverage | yes | yes | yes | yes | yes | Consensus |
| Use allowlist-based publication rather than secret-pattern scrubbing | yes | yes | yes | yes | yes | Consensus |
| Pair entries by declaration identity, never launch key | yes | yes | yes | yes | yes | Consensus |
| Treat source links as bounded associations or assertions | yes | yes | yes | yes | yes | Consensus |
| Require comparable snapshot subjects | yes | yes | yes | yes | yes | Consensus |
| Version identity and normalization separately | yes | yes | yes | yes | yes | Consensus |
| Apply incompleteness symmetrically to additions and removals | - | yes | yes | yes | yes | Consensus |
| Publish artifacts transactionally | yes | yes | yes | yes | yes | Consensus |
| Bound input size and reject unsafe special files | yes | yes | yes | yes | yes | Consensus |
| Treat multi-file collection as non-atomic | - | yes | yes | yes | yes | Consensus |
| Existing nonempty file without an MCP table | adapter-specific | invalid | adapter-specific | adapter-specific | adapter-specific | Split, 4:1 |
| Reverse "source tool not configured" projection | - | - | - | yes | - | Unique insight |
| Default user-file access versus explicit scope opt-in | - | - | - | - | yes | Unique insight |
| Global matrix version versus per-host versions | - | - | - | - | yes | Unique insight |
| Content hashes and collection-event provenance | - | - | yes | - | - | Unique insight |
| Star-shaped shared-group graph nodes | - | - | - | - | yes | Unique insight |

For the split: use **adapter-specific missing-table behavior**. Ordinary Claude or Codex general configuration can validly contain no MCP table; a malformed table or a dedicated MCP file with the wrong structure is different.

## Consolidated findings

Line references below are to `docs/host-census-plan.md`.

### 1. Discovery and host semantics

1. **The recognition matrix is still a blocker.** Lines 58 and 140 defer exact paths, but paths alone are insufficient. Freeze formats, server-table locations, transport defaults, scopes, interpolation, working-directory bases, ignorable fields, supported operating systems, and vendor documentation versions too.

2. **Claude Code's default scope is omitted.** The two-value `user | project` model at lines 81 and 106 misses project-specific local entries stored under the project in `~/.claude.json`. This can omit the configuration Claude actually uses. See the [Claude MCP scope table](https://code.claude.com/docs/en/mcp#mcp-installation-scopes).

3. **Codex has more than one project layer.** Project files run from project root to the current directory, apply only to trusted projects, and interact with profiles, CLI overrides, user, cloud-managed, and system configuration. Lines 58 and 98 need a precise first-branch boundary. See [Codex configuration basics](https://developers.openai.com/codex/config-file/config-basic).

4. **A universal `enabled` field is not meaningful.** Codex has an entry-level declaration; Claude approvals and disable lists live elsewhere; Cursor UI toggles are not equivalent to an MCP-table property. Record `declaredEnabled` only where defined and keep effective enablement `not_observed`.

5. **Ignoring everything outside the server table is not semantics-preserving.** Line 140 excludes approvals, trust, profiles, plugin state, managed policy, and other fields that determine whether an entry loads. That is acceptable for a declaration ledger only if these surfaces are explicit limitations.

6. **Unsupported configuration sources need enumeration.** Plugins, managed configuration, connectors, team/cloud distribution, extension registration, CLI-provided servers, profiles, and remote executors can otherwise make "which servers are configured" sound broader than the scan.

7. **`--project` is undefined.** Specify whether it is the exact host workspace root, current working directory, repository root, or a directory from which parent discovery occurs. Cover monorepos, nested Codex layers, subdirectories, and multi-root workspaces.

8. **Location and host-surface assumptions are missing.** Define home-directory selection, documented location overrides, platform paths, remote containers/WSL, CLI versus IDE/desktop surfaces, and supported host versions. Honor the exact override semantics documented in the verification addendum.

9. **An all-absent result does not mean no servers exist.** It cannot distinguish an uninstalled application, wrong profile, unsupported cloud configuration, or genuinely empty configuration. User-facing output should say "zero declarations in scanned slots."

10. **Transport recognition is unspecified.** Define missing `type`, aliases such as `streamable-http`, WebSocket support, entries containing both `command` and `url`, entries containing neither, and valid-but-unsupported transports.

11. **Scope precedence is not universally a two-layer whole-entry winner.** Claude has three scopes; Codex has multiple layers and field-specific behavior. Lines 108 and 112 should avoid implying one generic precedence model.

12. **Matrix versioning is too narrow.** A path-table version does not cover parsing, redaction, normalization, grouping, or identity behavior that can change artifacts and diffs.

### 2. Parsing, evidence, and completeness

13. **Required parsers are absent.** Codex needs TOML; supported JSON/JSONC dialects need definition. `package.json:50-58` currently has no TOML or JSONC parser. Select maintained parsers and define strictness rather than implementing line-oriented parsing.

14. **Duplicate definitions are unaddressed.** Plain `JSON.parse` silently keeps the last duplicate key. Duplicate server names, `command`, `url`, `env`, or `enabled` properties must be rejected or represented as conflicting evidence, not silently resolved.

15. **The nonempty/no-table rule is wrong for general configuration.** Line 110 would mark ordinary Codex or Claude settings incomplete merely because they contain no MCP table. Distinguish missing optional table, empty table, wrong table type, malformed syntax, and invalid dedicated MCP files.

16. **Empty-input behavior is missing.** Specify empty, whitespace-only, BOM-only, comment-only, malformed, wrong-root-type, invalid UTF-8, and directory-in-place-of-file outcomes for each format.

17. **Unknown optional fields need forward-compatibility rules.** Rejecting every new vendor field causes perpetual incompleteness; ignoring every field can hide behavior affecting launch or enablement. Maintain a versioned list of safe-to-ignore fields and fail closed on unrecognized core structure.

18. **Partial salvage is undefined.** One bad entry should not erase valid siblings. Preserve an unresolved placeholder when host/scope/slot/name identity is available; otherwise record unclassified table coverage.

19. **`absent` needs exact filesystem semantics.** Only the expected `ENOENT` case should be clean absence. Permission denial, `ENOTDIR`, `EISDIR`, `ELOOP`, dangling links, and invalid path components are unresolved coverage.

20. **Field states are conflated.** Lines 43 and 106-110 mix unresolved values, deliberate withholding, runtime non-observation, absence, and transport-inapplicable fields. These states have different completeness and diff behavior.

21. **Credential values are not `not_observed`.** Parsing reads them into process memory. The public state should be `withheld` or `not_retained`.

22. **Secret omission conflicts with completeness.** Line 43 says a potentially secret-bearing field makes the entry unresolved; line 108 says credential values do not themselves make the census incomplete. Deliberate withholding should not make an otherwise readable entry incomplete.

23. **A global incomplete flag is too coarse.** One broken Cursor user file should not make an unrelated, fully observed Claude project removal indeterminate. Store slot-level and entry-level coverage.

24. **"Complete" needs a denominator.** Define it as "every slot in this matrix was read or cleanly classified as absent, and every recognized entry was classified," never as complete knowledge of everything the host can load.

25. **The scan is not an atomic machine snapshot.** Files are read sequentially and may change during collection. Record per-slot read state and provenance; optionally detect modification during reading.

26. **Evidence provenance is underspecified.** Use logical slot IDs, parser outcome, safe JSON Pointer/TOML paths, content digest, byte length, and matrix/parser versions. Keep absolute home paths and raw excerpts out of public evidence.

27. **Resource limits are missing.** Add file-size, nesting, entry-count, argument-count, and output-size limits. Reject directories, devices, and FIFOs; otherwise a discovered slot can block or exhaust the process.

28. **Input symlink policy is missing.** Dotfiles are commonly symlinked, but links can escape intended roots. Define allowed regular-file symlink behavior and containment rules.

29. **JSON Schema validation is insufficient by itself.** Also enforce unique IDs, valid slot/entry references, transport/field consistency, graph references, status/diagnostic consistency, and the absence of raw configuration objects.

30. **Deterministic output needs explicit rules.** Sort entries, slots, diagnostics, environment names, groups, graph elements, and changed fields. Define code-unit ordering, argument-order significance, path portability, and whether timestamps affect bytes or only provenance.

### 3. Redaction and privacy

31. **The redaction rule conflicts with the proposed fields.** Lines 43, 106, and 116 simultaneously require arguments, URLs, evidence, and launch keys while acknowledging that arbitrary strings may contain credentials.

32. **Secret-pattern detection cannot prove a string safe.** Tokens can appear in positional arguments, package names, paths, inline JSON, encoded data, or connection strings. Publish only explicitly classified safe representations.

33. **Withheld values make some changes invisible.** Two withheld values do not establish equality, and a secret-only rotation cannot be detected from a redacted artifact. State this limitation in JSON and Markdown.

34. **URL credential removal is not a complete algorithm.** Cover userinfo, query parameters, fragments, path-embedded tokens, signed URLs, percent encoding, default ports, trailing slashes, IDNs, and interpolation. Removing semantic parameters can merge distinct endpoints.

35. **Evidence can bypass redaction.** "Redacted evidence" must never mean a raw source substring with a few replacements. Use structural pointers and safe positions only.

36. **Diagnostics can leak secrets and paths.** Parser, filesystem, and AJV messages can contain source excerpts or values. Current `failCli` prints `error.message` verbatim at `src/cli.ts:158-164`; host errors need sanitized codes and logical slot IDs before reaching it.

37. **Every output channel needs the same boundary.** Cover JSON, DOT, SVG, Markdown, diff before/after views, stdout, stderr, and validation errors. Sanitizing only `host-census.json` is insufficient.

38. **Names and paths are also untrusted strings.** Server names, environment names, command paths, repository paths, and capability IDs can disclose internal information or contain newlines, terminal escapes, bidirectional controls, and markup.

39. **Additional secret channels are omitted.** Cover OAuth objects, headers, header helpers, `envFile`, interpolation defaults, Codex `env_vars`, `bearer_token_env_var`, `env_http_headers`, and helper commands. [Codex MCP configuration](https://developers.openai.com/codex/mcp) documents several of these fields.

40. **Environment-name coverage is undefined.** State whether the emitted list is complete for recognized direct references or partial because `envFile`, plugins, helpers, or unsupported interpolation may add names.

41. **Hashes are not automatically safe redaction.** A hash of a low-entropy token or URL permits dictionary correlation and stable credential tracking. Derive public group IDs from public member IDs, not raw launch strings.

42. **Output permissions are unspecified.** Commands, internal hostnames, environment names, and repository topology remain sensitive after credential removal. Consider restrictive file modes such as `0600`.

43. **Default home-directory reading needs an explicit privacy decision.** Decide whether `hbm hosts --project` implies consent to read user-level files, especially in CI, or whether user scope should be explicitly selectable.

44. **Diff input documents are untrusted.** Schema validation cannot prove that an imported census is redacted. Markdown rendering should not blindly copy arbitrary evidence from input files into a terminal.

### 4. Source linking and reverse joins

45. **The command-path rule contradicts itself.** Line 45 permits a full command path; line 114 mentions only a command argument. Decide whether the executable itself qualifies and which argument positions are eligible.

46. **The link vocabulary is inconsistent and overclaims.** `unlinked` at line 45 is absent from line 114. `not_in_repo` is stronger than static evidence supports; use statuses such as `linked`, `no_match_observed`, `ambiguous`, `unresolved`, and `not_requested`.

47. **The inventory is not bound to `--repo`.** `Inventory.repository.path` is always `"."` at `src/types.ts:160-164`. A valid inventory from another tree can produce plausible false links. Label repository association `caller_asserted`.

48. **Inventory freshness is unaddressed.** Record inventory schema, recognition version, status, and content digest. A stale but valid inventory must not appear to describe the current source revision.

49. **Optional link arguments are only half validated.** Reject `--repo` without `--inventory` as well as the reverse. Require schema/recognition compatibility and treat malformed inventory input as fatal exit `1`, not host-config incompleteness.

50. **Incomplete source coverage needs separate semantics.** Existing exact positive links can remain useful, but missing matches and complete tool lists cannot be asserted from an incomplete inventory. Host completeness and link completeness should remain separate.

51. **Any in-repo path is not proof of an MCP entry point.** An argument may name `config.json`, documentation, a shared utility, or the repository root. Attaching every repository tool and capability to that entry would be false attribution.

52. **A matching network URL is not proof of server implementation.** The repository may be a client of that endpoint. Treat this as a source association unless an explicit entry-point relationship exists.

53. **Multiple matches need precise rules.** Several capabilities can legitimately belong to one server; ambiguity should concern competing entry-point identifications, not simply multiple resulting capabilities.

54. **The promised reverse join has no owner.** Line 22 promises source tools not configured in scanned editors, but per-entry forward links do not define the source-derived unmatched-tool projection, deduplication, or limitations.

55. **Path resolution bases are missing.** Relative paths may depend on project root, config directory, entry `cwd`, user home, or process cwd. Cover `${workspaceFolder}`, environment interpolation, symlink containment, Windows paths, wrappers, and multiple in-repo arguments.

56. **URL canonicalization and matching are unspecified.** Define allowed schemes, default ports, host casing, trailing slashes, query ordering, fragments, duplicate findings, and behavior when redaction removes components needed for matching.

57. **Capability IDs are unstable host-diff inputs.** Capability IDs embed finding IDs at `src/reachability.ts:301-309`; finding IDs include paths, spans, and evidence at `src/identity.ts:11-27`. Source movement can therefore create host-diff churn without a host configuration change.

58. **Linked censuses need recognizer compatibility.** Equal host matrix versions do not establish that links were produced using equivalent source recognition rules.

### 5. Dependency groups and user-visible claims

59. **"What breaks" overstates the evidence.** Lines 34 and 136 support configuration similarity, not runtime dependency or outage impact. Rename the output to shared-configuration candidates or co-configured entries.

60. **Shared environment names do not imply shared credentials.** `PATH`, `HOME`, and `API_KEY` can refer to unrelated values in separate processes or remote environments. Define case handling and consider excluding generic names from high-signal groups.

61. **Launch keys omit semantics.** Working directory, transport, environment, wrapper behavior, PATH resolution, package version, and remote execution environment can distinguish identical command-plus-argument strings.

62. **Credential-stripped launch keys can merge distinct endpoints.** Redacted or unresolved components should make a launch group unresolved rather than collapsing entries into one group.

63. **Group membership rules are absent.** Define disabled entries, duplicate scopes, unresolved entries, singleton suppression, stable group IDs, and deterministic ordering.

64. **Declared-disabled and shadowed entries are not runtime dependents.** They may remain in the declaration ledger but must be labelled when included in similarity groups.

65. **Naive graphs can scale quadratically.** Connect entries to one launch/environment group node rather than connecting every group member to every other member.

### 6. Diff contract

66. **Entry identity is undefined.** Use a stable declaration key such as `host + scope + slotId + exact server name`. Specify rename, scope move, slot move, and duplicate-name behavior; launch values must not determine identity.

67. **Incomplete-base additions are missing.** Line 120 handles only removals under an incomplete head. A head-only entry is also indeterminate when the relevant base slot could not establish absence.

68. **Global incompleteness produces both false certainty and excessive uncertainty.** Use the relevant slot's coverage for pairing, with global status only as a fallback.

69. **`resolution-changed` has no host definition.** Classify known-to-unknown, unknown-to-known, known-to-withheld, withheld-to-known, not-applicable-to-known, transport changes, link-status changes, and redaction-policy changes explicitly.

70. **Equal matrix versions do not establish comparable subjects.** Different projects, users, machines, operating systems, or profiles can otherwise appear as mass additions/removals. Require compatible logical snapshot contexts or an explicit cross-context mode.

71. **Identity and normalization need separate versions.** URL fixes, path normalization, redaction policy, and pairing changes can create phantom diffs without a matrix-version change.

72. **The host diff schema exists only as a name.** Define change subjects, snapshots, `changedFields`, limitations, link/group treatment, stable ordering, references, and additional-property policy.

73. **Source-link and derived-group changes need separation.** Re-running analysis or regenerating groups must not silently become declaration changes. Prefer separate declaration and linkage projections.

74. **Collection metadata must not create semantic changes.** Timestamps, evidence offsets, content digests, and renderer diagnostics belong in provenance, not `changedFields`.

75. **`--fail-on-change` needs a precise definition.** State whether indeterminate changes, linkage-only changes, and group changes count. Current source behavior gives it precedence over incomplete exit `2` at `src/cli.ts:151-155`.

76. **`--allow-incomplete` should alter only the exit code.** The diff must retain incomplete status and all limitations.

77. **"No changes" needs bounded wording.** Use "No detected changes in comparable, unwithheld fields," with incomplete coverage and redaction limitations adjacent.

78. **Global versus per-host matrix compatibility is unresolved.** A single global version makes adding a future host invalidate all historical comparisons; per-host versions preserve comparability but complicate the contract.

### 7. CLI, output, and filesystem safety

79. **Unknown-option strictness is specified only for diff.** `hbm hosts` also needs strict handling of unknown flags, missing values, repeated singleton flags, positional arguments, `--`, and paths beginning with `-`.

80. **Existing permissive parsers cannot be reused.** Analyze and source diff ignore unknown tokens at `src/cli.ts:19-47` and `src/cli.ts:61-88`. Use a separate strict nested parser and route `hosts diff` before `hosts`.

81. **Nested help needs integration.** Global `argv.includes("--help")` at `src/cli.ts:223-227` currently intercepts every command; define `hbm hosts --help` and `hbm hosts diff --help`.

82. **Invalid-input categories are ambiguous.** Separate malformed host configuration, invalid source inventory, invalid census diff input, unreadable project/repo roots, unavailable home directory, and output failures.

83. **The no-process statement conflicts with default SVG.** Lines 32 and 98 imply no subprocesses while default rendering probes and launches Graphviz at `src/output.ts:19-26` and `src/output.ts:63-65`. Either make SVG opt-in or narrow the guarantee to "no configured MCP command or helper."

84. **The output-inside-config rule can ban normal paths.** If the parent of `~/.claude.json` counts as a config directory, every output under home is forbidden. Distinguish exact file collisions, protected vendor directories, and unrelated descendants.

85. **Lexical output checks are insufficient.** Existing artifact symlinks can redirect `host-census.json` or `hosts.svg` into an editor config. Canonicalize existing ancestors and reject final-output symlinks and input aliases.

86. **Partial and stale artifacts are unspecified.** Define temporary writes, validation before publication, completion ordering, failure cleanup, stale `hosts.svg` removal under `--no-svg`, and diff output aliasing `--base` or `--head`.

87. **The artifact contract is incomplete.** Name `hosts.svg`, census stdout/status behavior, Markdown default/output behavior, diagnostics destination, renderer-failure semantics, and parent-directory creation.

88. **The host DOT model is absent.** Define node and edge kinds, unresolved entries, source-link display, group representation, disabled entries, IDs, and labels.

89. **Existing DOT escaping is insufficient for arbitrary host strings.** `src/graph.ts:385-387` handles only backslashes and quotes. Host DOT and Markdown also need control-character, newline, markup, and terminal-escape handling.

### 8. Packaging, documentation, and verification

90. **Schema and package work is missing.** Add census and host-diff schemas, `$id`s, TypeScript types, AJV validators, package export entries, and packed-package smoke tests. Existing exports at `package.json:23-37` cover only current schemas.

91. **The public library boundary is unstated.** Either export host collection/diff/validation functions through `src/index.ts` or explicitly make the feature CLI-only.

92. **Documentation work is not scheduled.** README and COVERAGE need user-file access, privacy, declared-versus-effective semantics, artifacts, limitations, schemas, CLI flags, and exit codes even if the agent skill stays unchanged.

93. **Release versioning is unaddressed.** Adding public commands and schemas requires a package/producer release decision. Changing `PRODUCER_VERSION` at `src/types.ts:3` also changes generated source inventory metadata and fixtures.

94. **Fixture isolation requires dependency injection.** Inject home, platform, environment overrides, filesystem, and renderer. Merely placing fixtures under `tests/` does not prevent production `os.homedir()` calls from reading real configuration.

95. **The test requirement lacks an adversarial matrix.** Add malformed and duplicate definitions, valid zero-server files, local/user/project collisions, nested Codex layers, incomplete base/head permutations, redaction collisions, symlink attacks, output failures, and source movement.

96. **Secret canaries must cover every channel.** Test arguments, URLs, headers, OAuth values, helpers, environment files, malformed input, diagnostics, JSON, DOT, SVG, Markdown, stdout, and stderr.

97. **No-execution and no-network tests need sentinels.** Cover configured MCP commands, header helpers, credential helpers, and package scripts. With `--no-svg`, also assert that Graphviz is not invoked.

98. **Cross-platform behavior has no CI coverage.** `.github/workflows/ci.yml:8-21` runs only Ubuntu. At minimum add platform-specific unit fixtures for Windows drive/UNC/case/separator behavior and environment-name casing.

99. **Packed end-to-end coverage must include both new commands.** Extend `scripts/smoke-package.mjs` to execute `hbm hosts` and `hbm hosts diff` against fixture homes and import both new schemas.

100. **Implementation sequencing stops too early.** Line 140 covers only path discovery. Add explicit tasks for schemas, parsers, redaction, coverage, linking, graph/output, diff, CLI, packaging, documentation, and failure-injection tests.

## Assumptions requiring an explicit decision

1. Invoking `hbm hosts` constitutes consent to read current-user configuration outside `--project`.
2. The target is the local CLI/IDE configuration of the current process user, not another profile, account, container, or remote host.
3. `--project` identifies the exact host workspace whose declarations should be collected.
4. A declaration-only census is useful even when effective enablement is unknown.
5. Server names, selected command data, environment names, and source IDs are acceptable disclosures after classification.
6. Exact static path/URL associations provide enough value despite weak server identity.
7. The caller supplies the correct, sufficiently fresh inventory for `--repo`.
8. Server names are stable identities within a slot; duplicates are invalid rather than last-write-wins.
9. Base and head censuses describe the same logical user/project subject.
10. Withheld values are intentionally outside semantic diffing.
11. Completeness over a frozen slot matrix is an acceptable meaning of `complete`.
12. Graphviz is an acceptable subprocess exception, or SVG will become opt-in.
13. One global host matrix version is preferable to per-host compatibility versions.
14. Deterministic semantic artifacts are more important than embedding collection timestamps in diffed content.
15. New JSONC/TOML runtime dependencies are acceptable.
16. The feature warrants a coordinated minor package/producer release.
17. Restrictive artifact permissions are appropriate for configuration topology.
18. Configuration files are expected to be bounded regular files, with violations detected and reported rather than trusted.

## Final polished plan contract

The plan should be revised around these concrete commitments:

- **Purpose:** inventory direct MCP declarations in frozen slots; do not infer effective configuration or outage causality.
- **Coverage:** include Claude `local`, define Codex layer boundaries, record every slot's outcome, and scope `complete` to that matrix.
- **Fields:** distinguish `known`, `unknown`, `withheld`, `not_observed`, and `not_applicable`.
- **Privacy:** use allowlist projection at the raw-to-public boundary and structural evidence only.
- **Identity:** pair declarations by host/scope/slot/name; version identity and normalization independently.
- **Links:** label repository association caller-asserted, separate host/link completeness, and avoid attributing all repository tools without entry-point evidence.
- **Groups:** derive configuration-similarity groups from entries; never treat them as server identity or proof of shared failure domains.
- **Diff:** require comparable subjects, apply incomplete coverage symmetrically and per slot, and separate declaration changes from linkage/provenance changes.
- **Output:** sanitize every channel, prevent symlink/collision writes, publish a consistent artifact set, and clarify Graphviz execution.
- **Delivery:** specify both schemas, strict nested CLI parsing, package exports, documentation, adversarial fixtures, and packed end-to-end tests before calling the branch implementable.

## Verification addendum

The following points were separately verified against authoritative vendor documentation and the actual repository.

### Configuration-home overrides

Claude Code's `CLAUDE_CONFIG_DIR` relocates `.claude.json`, including local/user MCP declarations. Use `$CLAUDE_CONFIG_DIR/.claude.json` instead of the default `~/.claude.json`. The [Claude directory reference](https://code.claude.com/docs/en/claude-directory) explicitly includes `.claude.json` among the files relocated by this override.

Codex uses `$CODEX_HOME/config.toml` instead of the default `~/.codex/config.toml`. The [Codex advanced configuration](https://developers.openai.com/codex/config-file/config-advanced) documents `CODEX_HOME`, defaulting to `~/.codex`, as the root for local state including `config.toml`.

The host matrix must honor both overrides rather than treating the home-directory paths as unconditional locations.

### Cursor source authority and enablement

The current [Cursor MCP documentation](https://cursor.com/docs/mcp) uses "Grok Build" product wording across the official site. It confirms:

- Project configuration at `.cursor/mcp.json`.
- Global configuration at `~/.cursor/mcp.json`.
- UI enable/disable toggles in Customize.
- Extension registration through `vscode.cursor.mcp.registerServer()` without modifying `mcp.json`.
- Team/cloud MCP distribution outside the user's global file.
- Interpolation in `command`, `args`, `env`, `url`, and `headers`, with static-OAuth values supporting interpolation.
- `envFile` for STDIO servers.

The documentation does not establish where or in what format UI toggle state is stored. No concrete state path or key should be asserted; effective enablement remains `not_observed` in the first branch.

### Producer-version fixture coupling

Changing `PRODUCER_VERSION` changes generated inventory metadata and requires deliberate fixture updates:

- `src/types.ts:3` defines `PRODUCER_VERSION = "1.1.0"`.
- `src/analyze.ts:301-306` assigns it to `inventory.analyzer.producerVersion`.
- `src/analyze.ts:335-341` serializes the inventory to `inventory.json`.
- `tests/analyze.test.ts:322-329` compares five generated inventories against checked-in expected inventories.
- `tests/helpers.ts:19-37` loads each expected `header.json` for that comparison.

The hard-coded producer version appears at line 4 of:

- `fixtures/static-agent/expected/header.json`
- `fixtures/customer-ops-agent/expected/header.json`
- `fixtures/mixed-agent/expected/header.json`
- `fixtures/negative-agent/expected/header.json`
- `fixtures/coverage-agent/expected/header.json`

No test source file directly hard-codes `1.1.0`; the five expected inventory files do.
