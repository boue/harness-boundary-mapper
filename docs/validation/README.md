# Open-source validation results

These reports record hand-checked samples from three public TypeScript MCP projects. Analyzer commit: `aa1770fe7ea99340b4e548556f3f6eade621ea82`.

Each report pins the upstream commit and gives a reproduction command. The samples test specific registrations and effects. They are not repository-wide precision or recall estimates. `incomplete` is an expected result when source contains unsupported or dynamic constructs.

| Project | Upstream commit | Analyzer result | Hand-checked finding |
| --- | --- | --- | --- |
| [Firecrawl MCP](firecrawl-mcp-server.md) | `1b5e22414e377e7f6f4b719fd02fd13f08434636` | 11 confirmed tool-effect capabilities | Two monitor traces match the source call chain and preserve dynamic request fields |
| [Supabase MCP](supabase-mcp.md) | `f3e9cf1d11165998acdf5bc9b54a62ea2008cbd1` | No tool registrations or capabilities | A real `tool({...})` factory registration is outside the supported matrix |
| [MCP Everything reference server](mcp-everything.md) | `aeb33c4a7f9761f1428760579209344cbb7cb997` | 26 registrations, all with dynamic names; no capabilities | A constant name is correctly unresolved and prevents a fetch-to-tool link |

## Review standard

For each sample, the reviewer checked the registration, handler, helper calls, and effect site against `inventory.json`. Reports distinguish three outcomes:

- **Confirmed:** the emitted record matches source evidence.
- **Missed:** source contains a tool or relationship outside the supported matrix.
- **Incorrect:** the emitted record contradicts source evidence.

The samples produced confirmed and missed outcomes. No incorrect outcome was found in the checked samples.
