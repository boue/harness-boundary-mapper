# Firecrawl MCP Server validation

## Snapshot

- Repository: https://github.com/firecrawl/firecrawl-mcp-server
- Commit: `1b5e22414e377e7f6f4b719fd02fd13f08434636`
- Analyzer commit: `aa1770fe7ea99340b4e548556f3f6eade621ea82`
- Result: `incomplete`

Reproduce:

```bash
git clone https://github.com/firecrawl/firecrawl-mcp-server.git /tmp/firecrawl-mcp-server
git -C /tmp/firecrawl-mcp-server checkout 1b5e22414e377e7f6f4b719fd02fd13f08434636
hbm --target /tmp/firecrawl-mcp-server --out /tmp/hbm-firecrawl --no-svg
```

The analysis command returns exit code `2` because dynamic and unsupported constructs remain visible.

## Inventory summary

| Measure | Count |
| --- | ---: |
| Analyzed source files | 125 |
| Tool-registration findings | 74 |
| Network findings | 68 |
| Process findings | 8 |
| State findings | 97 |
| Confirmed tool-effect capabilities | 11 |

The analyzer also records 39 dynamic tool names, 66 dynamic URLs, eight dynamic commands, two unresolved handlers, and 39 unresolved imports. These counts describe the pinned snapshot and should not be generalized to other revisions.

## Hand-checked samples

### `firecrawl_monitor_list` — confirmed

`src/monitor.ts:357` registers the tool with an inline `execute` handler. The handler calls `monitorRequest` at line 378. `monitorRequest` calls `fetch` at line 85 with a computed URL and a method selected at runtime.

The inventory reports this witness:

```text
src/monitor.ts#execute
  → src/monitor.ts#monitorRequest
  → networkCall (dynamic method, dynamic URL)
```

The registration, helper call, and effect match the source. The dynamic fields are correct because `api.apiUrl`, the request path, and `init.method` determine the final request at runtime.

### `firecrawl_monitor_create` — confirmed

`src/monitor.ts:308` registers the tool. Its inline handler calls `monitorRequest` at line 346. The request helper reaches the same `fetch` site.

The analyzer correctly links the tool to the helper and preserves the unresolved effective URL and method. Although the caller supplies `method: "POST"`, the shared helper also accepts other methods. The current analyzer does not propagate that argument into the helper, so it does not label the final request as a proven POST.

## Outcome

The two checked capabilities match the source. No false tool-effect relationship was found in these samples. The results demonstrate cross-function tracing with honest uncertainty at the network boundary. They do not establish repository-wide precision or recall.
