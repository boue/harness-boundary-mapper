import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { Ajv } from "ajv";
import { assertValidInventory } from "./validate.js";
import { AnalyzerAbortError, type Finding, type Inventory, type ResolvedField, type ToolCapability } from "./types.js";

export const DIFF_SCHEMA_VERSION = "1.0.0";
export const IDENTITY_VERSION = "semantic-v1";

export interface SemanticEffect {
  category: "stateAccess" | "networkCall" | "processExecution";
  operation: ResolvedField;
  target: ResolvedField;
  client?: string;
  store?: string;
  arguments?: ResolvedField;
  shell?: ResolvedField;
  fingerprint?: string;
}

export interface SemanticCapabilityView {
  effect: SemanticEffect;
  occurrenceIds: string[];
  traceStatus?: "complete" | "partial";
  permission?: ToolCapability["permission"];
}

export interface CapabilityDelta {
  key: string;
  change: "added" | "removed" | "changed" | "resolution-changed" | "indeterminate";
  kind: "tool-exposure" | "repository-effect";
  toolName?: string;
  base?: SemanticCapabilityView;
  head?: SemanticCapabilityView;
  changedFields: string[];
}

export interface CapabilityDiff {
  diffSchemaVersion: typeof DIFF_SCHEMA_VERSION;
  identityVersion: typeof IDENTITY_VERSION;
  recognitionVersion: string;
  status: "complete" | "incomplete";
  base: { schemaVersion: string; status: Inventory["status"] };
  head: { schemaVersion: string; status: Inventory["status"] };
  changes: CapabilityDelta[];
  limitations: Array<{ side: "base" | "head"; reason: "incomplete_inventory" }>;
  policy?: import("./policy.js").PolicyResult;
}

interface ProjectedCapability extends SemanticCapabilityView {
  key: string;
  kind: "tool-exposure" | "repository-effect";
  toolName?: string;
}

const require = createRequire(import.meta.url);
const schema = require("../schema/capability-diff.schema.json") as object;
const ajv = new Ajv({ allErrors: true, strict: false });
const validateDiff = ajv.compile(schema);

function known(value: string): ResolvedField {
  return { status: "known", value };
}

function normalizedTarget(finding: Finding, value: string): string {
  if (finding.category !== "networkCall") return value;
  try {
    return new URL(value).toString();
  } catch {
    return value;
  }
}

function effectOf(finding: Finding): SemanticEffect {
  const operation = finding.category === "stateAccess"
    ? finding.fields.access ?? known(finding.kind)
    : finding.category === "processExecution"
      ? finding.fields.operation ?? known(finding.kind)
      : finding.fields.method ?? known("dynamic");
  const targetField = finding.category === "stateAccess"
    ? finding.fields.key
    : finding.category === "processExecution"
      ? finding.fields.command
      : finding.fields.url;
  const target = targetField ?? { status: "unknown" as const, value: null };
  const effect: SemanticEffect = {
    category: finding.category as SemanticEffect["category"],
    operation,
    target: target.status === "known" && target.value
      ? known(normalizedTarget(finding, target.value))
      : target,
  };
  if (finding.category === "networkCall" && finding.fields.client?.value) effect.client = finding.fields.client.value;
  if (finding.category === "stateAccess" && finding.fields.store?.value) effect.store = finding.fields.store.value;
  if (finding.category === "processExecution") {
    effect.arguments = finding.fields.arguments;
    effect.shell = finding.fields.shell;
  }
  if ([operation, target, effect.arguments, effect.shell].some((field) => field?.status === "unknown")) {
    effect.fingerprint = createHash("sha256")
      .update(finding.evidence.replace(/\s+/g, " ").trim())
      .digest("hex")
      .slice(0, 16);
  }
  return effect;
}

function semanticKey(kind: ProjectedCapability["kind"], toolName: string | undefined, effect: SemanticEffect): string {
  const canonical = JSON.stringify({
    identityVersion: IDENTITY_VERSION,
    kind,
    toolName,
    category: effect.category,
    operation: effect.operation,
    target: effect.target,
    store: effect.store,
    arguments: effect.arguments,
    shell: effect.shell,
    fingerprint: effect.fingerprint,
  });
  return `semantic:${createHash("sha256").update(canonical).digest("hex").slice(0, 24)}`;
}

function mergeView(base: SemanticCapabilityView, head: SemanticCapabilityView): SemanticCapabilityView {
  const merged: SemanticCapabilityView = {
    effect: base.effect,
    occurrenceIds: [...new Set([...base.occurrenceIds, ...head.occurrenceIds])].sort(),
  };
  if (base.traceStatus || head.traceStatus) {
    merged.traceStatus = base.traceStatus === "partial" || head.traceStatus === "partial" ? "partial" : "complete";
  }
  if (base.permission || head.permission) {
    const left = base.permission;
    const right = head.permission;
    merged.permission = {
      presence: left && right && left.presence === right.presence ? left.presence : "unknown",
      enforcement: left && right && left.enforcement === right.enforcement ? left.enforcement : "unknown",
      checkFindingIds: [...new Set([...(left?.checkFindingIds ?? []), ...(right?.checkFindingIds ?? [])])].sort(),
    };
  }
  return merged;
}

function project(inventory: Inventory): Map<string, ProjectedCapability> {
  const result = new Map<string, ProjectedCapability>();
  const findings = [...inventory.stateAccesses, ...inventory.networkCalls, ...inventory.processExecutions];
  const byId = new Map(findings.map((finding) => [finding.id, finding]));

  function add(kind: ProjectedCapability["kind"], toolName: string | undefined, finding: Finding, occurrenceId: string, capability?: ToolCapability): void {
    const effect = effectOf(finding);
    const key = semanticKey(kind, toolName, effect);
    const view: SemanticCapabilityView = {
      effect,
      occurrenceIds: [occurrenceId],
      traceStatus: capability?.traceStatus,
      permission: capability?.permission,
    };
    const existing = result.get(key);
    if (existing) {
      const merged = mergeView(existing, view);
      existing.occurrenceIds = merged.occurrenceIds;
      existing.traceStatus = merged.traceStatus;
      existing.permission = merged.permission;
      return;
    }
    result.set(key, { key, kind, toolName, ...view });
  }

  for (const capability of inventory.capabilities) {
    const finding = byId.get(capability.effectFindingId);
    if (finding) add("tool-exposure", capability.toolName, finding, capability.id, capability);
  }
  for (const finding of findings) add("repository-effect", undefined, finding, finding.id);
  return result;
}

function viewOf(capability: ProjectedCapability): SemanticCapabilityView {
  return {
    effect: capability.effect,
    occurrenceIds: capability.occurrenceIds,
    traceStatus: capability.traceStatus,
    permission: capability.permission,
  };
}

function permissionSignature(permission: ToolCapability["permission"] | undefined): string {
  return JSON.stringify({
    presence: permission?.presence,
    enforcement: permission?.enforcement,
  });
}

function sameSubject(delta: CapabilityDelta, candidate: CapabilityDelta): boolean {
  return delta.kind === candidate.kind &&
    delta.toolName === candidate.toolName &&
    delta.base?.effect.category === candidate.head?.effect.category &&
    JSON.stringify(delta.base?.effect.operation) === JSON.stringify(candidate.head?.effect.operation);
}

function pairTargetChanges(
  baseOnly: CapabilityDelta[],
  headOnly: CapabilityDelta[],
): Array<{ base: CapabilityDelta; head: CapabilityDelta; change: "changed" | "resolution-changed" }> {
  const pairs: Array<{ base: CapabilityDelta; head: CapabilityDelta; change: "changed" | "resolution-changed" }> = [];
  const usedHead = new Set<number>();
  for (const base of baseOnly) {
    const candidates = headOnly.filter((head, index) => !usedHead.has(index) && sameSubject(base, head));
    if (candidates.length !== 1) continue;
    const head = candidates[0];
    const headIndex = headOnly.indexOf(head);
    usedHead.add(headIndex);
    const baseStatus = base.base?.effect.target.status;
    const headStatus = head.head?.effect.target.status;
    pairs.push({ base, head, change: baseStatus === headStatus ? "changed" : "resolution-changed" });
  }
  return pairs;
}

function sortChanges(changes: CapabilityDelta[]): CapabilityDelta[] {
  return changes.sort((left, right) => {
    const leftLabel = `${left.kind}:${left.toolName ?? ""}:${left.base?.effect.category ?? left.head?.effect.category}:${left.key}`;
    const rightLabel = `${right.kind}:${right.toolName ?? ""}:${right.base?.effect.category ?? right.head?.effect.category}:${right.key}`;
    return leftLabel.localeCompare(rightLabel) || left.change.localeCompare(right.change);
  });
}

export function assertValidCapabilityDiff(diff: CapabilityDiff): void {
  if (validateDiff(diff)) return;
  const details = (validateDiff.errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message ?? "invalid"}`).join("; ");
  throw new Error(`Capability diff failed JSON Schema validation: ${details}`);
}

export function diffInventories(base: Inventory, head: Inventory): CapabilityDiff {
  if (base.schemaVersion !== "2.0.0" || head.schemaVersion !== "2.0.0") {
    throw new AnalyzerAbortError("unsupported_inventory_schema", "Semantic diff requires two 2.0.0 inventories; regenerate the baseline and head.");
  }
  assertValidInventory(base);
  assertValidInventory(head);
  if (base.analyzer.recognitionVersion !== head.analyzer.recognitionVersion) {
    throw new AnalyzerAbortError("incompatible_inventories", "Semantic diff requires matching recognition versions; analyze base and head with the same recognizer.");
  }

  const baseProjected = project(base);
  const headProjected = project(head);
  const keys = [...new Set([...baseProjected.keys(), ...headProjected.keys()])].sort();
  const baseOnly: CapabilityDelta[] = [];
  const headOnly: CapabilityDelta[] = [];
  const changes: CapabilityDelta[] = [];

  for (const key of keys) {
    const left = baseProjected.get(key);
    const right = headProjected.get(key);
    if (left && right) {
      const changedFields: string[] = [];
      if (left.traceStatus !== right.traceStatus) changedFields.push("traceStatus");
      if (permissionSignature(left.permission) !== permissionSignature(right.permission)) changedFields.push("permission");
      if (changedFields.length > 0) {
        changes.push({ key, change: "changed", kind: left.kind, toolName: left.toolName, base: viewOf(left), head: viewOf(right), changedFields });
      }
      continue;
    }
    if (left) {
      baseOnly.push({
        key,
        change: head.status === "incomplete" ? "indeterminate" : "removed",
        kind: left.kind,
        toolName: left.toolName,
        base: viewOf(left),
        changedFields: [],
      });
    }
    if (right) {
      headOnly.push({ key, change: "added", kind: right.kind, toolName: right.toolName, head: viewOf(right), changedFields: [] });
    }
  }

  const paired = pairTargetChanges(baseOnly, headOnly);
  for (const { base: left, head: right, change } of paired) {
    changes.push({
      key: left.key,
      change,
      kind: left.kind,
      toolName: left.toolName,
      base: left.base,
      head: right.head,
      changedFields: ["effect"],
    });
    baseOnly.splice(baseOnly.indexOf(left), 1);
    headOnly.splice(headOnly.indexOf(right), 1);
  }
  changes.push(...baseOnly, ...headOnly);

  const limitations: CapabilityDiff["limitations"] = [];
  if (base.status === "incomplete") limitations.push({ side: "base", reason: "incomplete_inventory" });
  if (head.status === "incomplete") limitations.push({ side: "head", reason: "incomplete_inventory" });
  const status = limitations.length > 0 || changes.some((change) => change.change === "indeterminate") ? "incomplete" : "complete";
  const diff: CapabilityDiff = {
    diffSchemaVersion: DIFF_SCHEMA_VERSION,
    identityVersion: IDENTITY_VERSION,
    recognitionVersion: base.analyzer.recognitionVersion,
    status,
    base: { schemaVersion: base.schemaVersion, status: base.status },
    head: { schemaVersion: head.schemaVersion, status: head.status },
    changes: sortChanges(changes),
    limitations,
  };
  assertValidCapabilityDiff(diff);
  return diff;
}

function effectLabel(effect: SemanticEffect | undefined): string {
  if (!effect) return "unknown effect";
  const operation = effect.operation.value ?? effect.operation.reason ?? "unknown";
  const target = effect.target.value ?? effect.target.reason ?? "unknown";
  return `${effect.category} ${operation} ${target}`;
}

export function renderCapabilityDiff(diff: CapabilityDiff): string {
  const lines = [
    "# Capability diff",
    "",
    `Status: ${diff.status}`,
    `Recognition: ${diff.recognitionVersion}; identity: ${diff.identityVersion}`,
    "",
  ];
  if (diff.changes.length === 0) lines.push("No semantic capability changes.", "");
  for (const change of diff.changes) {
    const subject = change.toolName ?? "repository";
    lines.push(`## ${subject}`, "");
    lines.push(`- ${change.change.toUpperCase()} ${change.kind}`);
    if (change.base) lines.push(`  - Before: ${effectLabel(change.base.effect)}`);
    if (change.head) lines.push(`  - After: ${effectLabel(change.head.effect)}`);
    if (change.changedFields.length > 0) lines.push(`  - Changed fields: ${change.changedFields.join(", ")}`);
    lines.push("");
  }
  if (diff.policy) {
    lines.push("## Policy", "", `Status: ${diff.policy.status}`, "");
    for (const violation of diff.policy.violations) {
      lines.push(`- ${violation.ruleId}: ${violation.message} (${violation.toolName ?? "repository"})`);
    }
    lines.push("");
  }
  if (diff.limitations.length > 0) {
    lines.push("## Limitations", "");
    for (const limitation of diff.limitations) lines.push(`- ${limitation.side}: ${limitation.reason}`);
    lines.push("");
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}
