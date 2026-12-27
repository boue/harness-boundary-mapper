import type { HostCensus } from "./types.js";

/**
 * One node per declaration and one node per similarity group.
 * Edges go from a member to its group.
 */
export function renderHostsDot(census: HostCensus): string {
  const lines = ["digraph host_census {", "  rankdir=LR;", "  node [shape=box];"];
  const declarations = [...census.declarations].sort((left, right) => left.id.localeCompare(right.id));
  for (const declaration of declarations) {
    const label = `${declaration.host} ${declaration.scope} ${declaration.name}`;
    lines.push(`  "${escapeHostDot(declaration.id)}" [label="${escapeHostDot(label)}"];`);
  }
  const groups = [...census.groups].sort((left, right) => left.id.localeCompare(right.id));
  for (const group of groups) {
    lines.push(`  "${escapeHostDot(group.id)}" [label="${escapeHostDot(group.label)}"];`);
    for (const memberId of group.memberIds) {
      lines.push(`  "${escapeHostDot(memberId)}" -> "${escapeHostDot(group.id)}";`);
    }
  }
  lines.push("}");
  return `${lines.join("\n")}\n`;
}

function escapeHostDot(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replaceAll("\\", "\\\\")
    .replaceAll("\"", "\\\"");
}
