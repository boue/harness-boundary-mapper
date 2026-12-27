# Host matrix `host-v1`

Checked on 2026-12-27. This list is the first-branch census. It is not every server an editor can load.

`hostMatrixVersion` covers these paths, the parse rules, the published fields, and declaration identity. A later host bumps the version.

## Slots

| Slot | Scope | File | Table | Missing table |
| --- | --- | --- | --- | --- |
| `claude-project` | project | `<project>/.mcp.json` | `mcpServers` | Dedicated file. A present file that is not a server table is unresolved. |
| `claude-user` | user | `$CLAUDE_CONFIG_DIR/.claude.json`, or `~/.claude.json` | root `mcpServers` | General file. No table means zero declarations. |
| `claude-local` | local | Same file as `claude-user` | `projects["<absolute project path>"].mcpServers` | No project entry means zero declarations. |
| `cursor-project` | project | `<project>/.cursor/mcp.json` | `mcpServers` | Dedicated file. |
| `cursor-user` | user | `~/.cursor/mcp.json` | `mcpServers` | Dedicated file. |
| `codex-project` | project | `<project>/.codex/config.toml` | `[mcp_servers.<name>]` | General file. No table means zero declarations. |
| `codex-user` | user | `$CODEX_HOME/config.toml`, or `~/.codex/config.toml` | `[mcp_servers.<name>]` | General file. |

`--project` is the workspace root the caller names. The census does not walk parent directories.

`CLAUDE_CONFIG_DIR` and `CODEX_HOME` are read from the environment passed to the collector. `CODEX_HOME` must already be a directory when Codex uses it. This census does not create it.

## Sources

- Claude scopes: https://code.claude.com/docs/en/mcp#mcp-installation-scopes
- Claude `CLAUDE_CONFIG_DIR`: https://code.claude.com/docs/en/claude-directory
- Cursor project and user `mcp.json`: https://cursor.com/docs/mcp
- Codex user and project `config.toml`: https://developers.openai.com/codex/config-basic
- Codex `[mcp_servers.<name>]` and `CODEX_HOME`: https://developers.openai.com/codex/mcp and https://developers.openai.com/codex/environment-variables

## Not scanned

Plugins, managed configuration, connectors, team or cloud distribution, extension registration, CLI-provided servers, remote executors, Codex parent directories, and Codex profiles.

Cursor UI toggles are not in `mcp.json`. Effective enablement stays `not_observed`.

## Identity

A declaration id is the host, the scope, the slot id, and the server name. Each part is prefixed with its length. A name that contains `/` stays one part.

A published HTTP URL omits the default port. `https://example.com:443/mcp` is stored as `https://example.com/mcp`.
