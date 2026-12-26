# MCP Everything reference-server validation

## Snapshot

- Repository: https://github.com/modelcontextprotocol/servers
- Analyzed package: `src/everything`
- Commit: `aeb33c4a7f9761f1428760579209344cbb7cb997`
- Analyzer commit: `aa1770fe7ea99340b4e548556f3f6eade621ea82`
- Result: `incomplete`

Reproduce:

```bash
git clone https://github.com/modelcontextprotocol/servers.git /tmp/mcp-servers
git -C /tmp/mcp-servers checkout aeb33c4a7f9761f1428760579209344cbb7cb997
hbm --target /tmp/mcp-servers/src/everything --out /tmp/hbm-everything --no-svg
```

The analysis command returns exit code `2` because dynamic and unsupported constructs remain visible.

## Inventory summary

| Measure | Count |
| --- | ---: |
| Analyzed source files | 106 |
| Tool-registration findings | 26 |
| Network findings | 40 |
| State findings | 7 |
| Confirmed tool-effect capabilities | 0 |

All 26 registrations have dynamic names. The inventory also records 40 dynamic URLs, seven dynamic state keys, five dynamic methods, and one dynamic module specifier.

## Hand-checked samples

### `get-sum` — confirmed dynamic name

`tools/get-sum.ts:12` declares `name` as a constant. Line 40 passes that identifier to `server.registerTool` with an inline handler.

The analyzer marks the name `dynamic_tool_name` because the registration argument is not a string literal. This matches the closed recognition rule. The handler only calculates a sum, so the absence of a tool-effect capability is correct.

### `gzip-file-as-resource` — missed tool-to-effect link

`tools/gzip-file-as-resource.ts:129` declares the tool name as a constant. Line 164 registers it with an inline handler. The file's request helper calls `fetch(target, ...)` at line 281.

The analyzer detects the network effect and marks its URL dynamic. It does not attach that effect to the named tool because the registration name is unresolved. This is a missed relationship relative to the source and a documented limitation, not a false network finding.

## Outcome

The samples confirm that dynamic values remain visible instead of being guessed. They also show that constant identifiers currently prevent otherwise useful tool-to-effect linking. No incorrect positive relationship was found in the checked samples. These findings do not establish repository-wide precision or recall.
