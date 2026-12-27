import { entryUnresolved, type HostDeclaration, type HostGroup } from "./types.js";

const GROUP_LABEL = "same published command and arguments";

/**
 * Groups declarations that publish the same command and arguments.
 * A group is not a shared failure.
 */
export function buildGroups(declarations: readonly HostDeclaration[]): HostGroup[] {
  const buckets = new Map<string, string[]>();
  for (const declaration of declarations) {
    if (!canGroup(declaration)) continue;
    const key = JSON.stringify([declaration.command.value, declaration.arguments.value]);
    const members = buckets.get(key) ?? [];
    members.push(declaration.id);
    buckets.set(key, members);
  }

  const groups: HostGroup[] = [];
  for (const members of buckets.values()) {
    if (members.length < 2) continue;
    const memberIds = [...members].sort((left, right) => left.localeCompare(right));
    groups.push({
      id: memberIds.map((id) => `${id.length}:${id}`).join("/"),
      memberIds,
      label: GROUP_LABEL,
    });
  }
  groups.sort((left, right) => left.id.localeCompare(right.id));
  return groups;
}

function canGroup(declaration: HostDeclaration): boolean {
  if (entryUnresolved(declaration)) return false;
  if (declaration.declaredEnabled.status === "known" && declaration.declaredEnabled.value === false) return false;
  if (declaration.command.status !== "known" || declaration.arguments.status !== "known") return false;
  if (declaration.url.stripped === true) return false;
  return true;
}
