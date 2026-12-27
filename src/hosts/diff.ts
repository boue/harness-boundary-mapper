import { hostCensusSchemaErrors } from "./validate.js";
import {
  CENSUS_LIMITATIONS,
  HostAbortError,
  type BoolField,
  type HostCensus,
  type HostDeclaration,
  type HostDiff,
  type HostDiffChange,
  type HostSlotRecord,
  type StringField,
  type StringListField,
  type TransportField,
  type UrlField,
} from "./types.js";

const FIELD_NAMES = ["transport", "command", "arguments", "url", "envKeys", "declaredEnabled"] as const;

type FieldName = (typeof FIELD_NAMES)[number];

type ComparedField = BoolField | StringField | StringListField | TransportField | UrlField;

/**
 * Compares declaration fields. Path checks and groups are not declaration changes.
 */
export function diffHostCensuses(baseInput: unknown, headInput: unknown): HostDiff {
  if (!isCensus(baseInput) || !isCensus(headInput)) throw new HostAbortError("host_diff_invalid");
  if (baseInput.hostMatrixVersion !== headInput.hostMatrixVersion) throw new HostAbortError("host_matrix_mismatch");
  if (baseInput.projectPath !== headInput.projectPath) throw new HostAbortError("host_project_mismatch");

  const baseSlots = slotMap(baseInput);
  const headSlots = slotMap(headInput);
  const baseSlotIds = [...baseSlots.keys()].sort(byCodeUnit);
  const headSlotIds = [...headSlots.keys()].sort(byCodeUnit);
  if (baseSlotIds.join("\0") !== headSlotIds.join("\0")) throw new HostAbortError("host_slot_set_mismatch");

  const baseDeclarations = declarationMap(baseInput, baseSlots);
  const headDeclarations = declarationMap(headInput, headSlots);
  const ids = [...new Set([...baseDeclarations.keys(), ...headDeclarations.keys()])].sort(byCodeUnit);
  const changes: HostDiffChange[] = [];
  for (const id of ids) {
    const change = compareDeclaration(
      id,
      baseDeclarations.get(id),
      headDeclarations.get(id),
      baseSlots,
      headSlots,
    );
    if (change) changes.push(change);
  }

  const slots = baseSlotIds.map((id) => ({
    id,
    base: baseSlots.get(id)!.outcome,
    head: headSlots.get(id)!.outcome,
  }));
  const incomplete = slots.some((slot) => slot.base === "unresolved" || slot.head === "unresolved")
    || changes.some((change) => change.class === "indeterminate");
  return {
    schemaVersion: "1.0.0",
    status: incomplete ? "incomplete" : "complete",
    base: { hostMatrixVersion: baseInput.hostMatrixVersion, projectPath: baseInput.projectPath },
    head: { hostMatrixVersion: headInput.hostMatrixVersion, projectPath: headInput.projectPath },
    slots,
    changes,
    limitations: [...CENSUS_LIMITATIONS],
  };
}

/**
 * Renders the diff. Control characters in declaration ids become spaces.
 */
export function renderHostDiff(diff: HostDiff): string {
  const lines = ["# Host census diff", "", `Status: ${diff.status}`, ""];
  if (diff.changes.length === 0) lines.push("No detected declaration changes.");
  else {
    for (const change of diff.changes) {
      const fields = change.fields.length > 0 ? ` (${change.fields.join(", ")})` : "";
      lines.push(`- ${change.class} ${visible(change.id)}${fields}`);
    }
  }
  lines.push("", "Slot coverage:");
  for (const slot of diff.slots) lines.push(`- ${slot.id}: base ${slot.base}, head ${slot.head}`);
  lines.push("");
  for (const limitation of diff.limitations) lines.push(limitation);
  return `${lines.join("\n")}\n`;
}

function isCensus(value: unknown): value is HostCensus {
  return hostCensusSchemaErrors(value).length === 0;
}

function slotMap(census: HostCensus): Map<string, HostSlotRecord> {
  const slots = new Map<string, HostSlotRecord>();
  for (const slot of census.slots) {
    if (slots.has(slot.id)) throw new HostAbortError("host_diff_invalid");
    slots.set(slot.id, slot);
  }
  return slots;
}

function declarationMap(census: HostCensus, slots: Map<string, HostSlotRecord>): Map<string, HostDeclaration> {
  const declarations = new Map<string, HostDeclaration>();
  for (const declaration of census.declarations) {
    if (declarations.has(declaration.id) || !slots.has(declaration.slotId)) throw new HostAbortError("host_diff_invalid");
    declarations.set(declaration.id, declaration);
  }
  return declarations;
}

function compareDeclaration(
  id: string,
  base: HostDeclaration | undefined,
  head: HostDeclaration | undefined,
  baseSlots: Map<string, HostSlotRecord>,
  headSlots: Map<string, HostSlotRecord>,
): HostDiffChange | undefined {
  if (base && head) {
    const fields = FIELD_NAMES.filter((name) => !sameField(base[name], head[name])).sort(byCodeUnit);
    if (fields.length === 0) return undefined;
    const resolution = fields.some((name) => base[name].status === "unknown" || head[name].status === "unknown");
    return { id, class: resolution ? "resolution-changed" : "changed", fields };
  }
  const present = head ?? base;
  if (!present) return undefined;
  const otherSlots = head ? baseSlots : headSlots;
  const other = otherSlots.get(present.slotId);
  if (!other) throw new HostAbortError("host_diff_invalid");
  const definite = other.outcome === "read" || other.outcome === "absent";
  return { id, class: definite ? (head ? "added" : "removed") : "indeterminate", fields: [] };
}

function sameField(left: ComparedField, right: ComparedField): boolean {
  const leftStripped = "stripped" in left ? left.stripped === true : false;
  const rightStripped = "stripped" in right ? right.stripped === true : false;
  return left.status === right.status
    && JSON.stringify(left.value) === JSON.stringify(right.value)
    && leftStripped === rightStripped;
}

function byCodeUnit(left: string, right: string): number {
  return left.localeCompare(right);
}

function visible(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, " ");
}
