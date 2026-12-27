/**
 * Frozen host-census slot list. hostMatrixVersion covers these paths,
 * the parse rules, the public fields, and declaration identity.
 * Checked against vendor docs on 2026-12-27. Do not copy another project's path table.
 *
 * Claude Code: https://code.claude.com/docs/en/mcp#mcp-installation-scopes
 * and https://code.claude.com/docs/en/claude-directory (CLAUDE_CONFIG_DIR).
 * Cursor: https://cursor.com/docs/mcp project `.cursor/mcp.json` and user `~/.cursor/mcp.json`.
 * Codex: https://developers.openai.com/codex/config-basic and https://developers.openai.com/codex/mcp
 * (`~/.codex/config.toml`, `.codex/config.toml`, `$CODEX_HOME`, `[mcp_servers.<name>]`).
 */

export const HOST_MATRIX_VERSION = "host-v1";

export const HOST_CENSUS_SCHEMA_VERSION = "1.0.0";

export const HOST_DIFF_SCHEMA_VERSION = "1.0.0";

export const MAX_CONFIG_BYTES = 1_048_576;

export const NOT_SCANNED = [
  "plugins",
  "managed configuration",
  "connectors",
  "team or cloud distribution",
  "extension registration",
  "CLI-provided servers",
  "remote executors",
  "Codex parent directories",
  "Codex profiles",
] as const;

export type HostName = "claude" | "cursor" | "codex";

export type HostScope = "local" | "project" | "user";

export type SlotKind = "dedicated" | "general";

export interface SlotSpec {
  id: string;
  host: HostName;
  scope: HostScope;
  kind: SlotKind;
  place: "project" | "user";
}

export const SLOT_SPECS: readonly SlotSpec[] = [
  { id: "claude-project", host: "claude", scope: "project", kind: "dedicated", place: "project" },
  { id: "claude-user", host: "claude", scope: "user", kind: "general", place: "user" },
  { id: "claude-local", host: "claude", scope: "local", kind: "general", place: "user" },
  { id: "cursor-project", host: "cursor", scope: "project", kind: "dedicated", place: "project" },
  { id: "cursor-user", host: "cursor", scope: "user", kind: "dedicated", place: "user" },
  { id: "codex-project", host: "codex", scope: "project", kind: "general", place: "project" },
  { id: "codex-user", host: "codex", scope: "user", kind: "general", place: "user" },
];

export const USER_SLOT_IDS = SLOT_SPECS.filter((slot) => slot.place === "user").map((slot) => slot.id);
