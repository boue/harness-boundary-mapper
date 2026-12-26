# Supabase MCP validation

## Snapshot

- Repository: https://github.com/supabase/mcp
- Analyzed package: `packages/mcp-server-supabase`
- Commit: `f3e9cf1d11165998acdf5bc9b54a62ea2008cbd1`
- Analyzer commit: `aa1770fe7ea99340b4e548556f3f6eade621ea82`
- Result: `incomplete`

Reproduce:

```bash
git clone https://github.com/supabase/mcp.git /tmp/supabase-mcp
git -C /tmp/supabase-mcp checkout f3e9cf1d11165998acdf5bc9b54a62ea2008cbd1
hbm --target /tmp/supabase-mcp/packages/mcp-server-supabase --out /tmp/hbm-supabase --no-svg
```

The analysis command returns exit code `2` because dynamic and unsupported constructs remain visible.

## Inventory summary

| Measure | Count |
| --- | ---: |
| Analyzed source files | 126 |
| Tool-registration findings | 0 |
| Network findings | 8 |
| Process findings | 2 |
| State findings | 5 |
| Confirmed tool-effect capabilities | 0 |

The inventory records eight dynamic URLs, two dynamic commands, four dynamic state keys, and nine unresolved imports. Zero registrations and capabilities do not mean the package has no tools.

## Hand-checked sample

### `list_organizations` — missed registration

`src/tools/account-tools.ts:285` defines `list_organizations` through the imported `tool({...})` factory. Its inline `execute` handler calls `account.listOrganizations()` at line 288.

`src/server.ts:375` assembles tools through feature-gated factories such as `getAccountTools` and `getDatabaseTools`. This differs from the supported `registerTool`, `addTool`, `.tool(...)`, and static `tools: [...]` registration shapes.

The source contains a real tool registration, but the analyzer emits no registration or capability for it. This is a false negative relative to the source and an explicit limitation of the current recognition matrix. The report does not treat the zero count as evidence of absence.

## Outcome

The sample identifies a registration pattern to support in future work. It also demonstrates why downstream policy should respect incomplete inventory status: a clean capability diff cannot compensate for tools the analyzer did not recognize. No incorrect positive finding was identified in the checked sample.
