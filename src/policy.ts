import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { Ajv } from "ajv";
import type { CapabilityDelta, CapabilityDiff, SemanticEffect } from "./diff.js";
import { AnalyzerAbortError } from "./types.js";

export interface PolicyRule {
  id: string;
  message?: string;
  change: "added" | "any";
  kind?: "tool-exposure" | "repository-effect";
  effectCategory?: "stateAccess" | "networkCall" | "processExecution";
  targetIncludes?: string;
  requirePermission?: "observed";
}

export interface PolicyFile {
  version: "1.0.0";
  rules: PolicyRule[];
}

export interface PolicyViolation {
  ruleId: string;
  message: string;
  changeKey: string;
  kind: "tool-exposure" | "repository-effect";
  toolName?: string;
  effect: SemanticEffect;
}

export interface PolicyResult {
  status: "passed" | "failed";
  violations: PolicyViolation[];
}

const require = createRequire(import.meta.url);
const schema = require("../schema/policy.schema.json") as object;
const ajv = new Ajv({ allErrors: true, strict: false });
const validatePolicy = ajv.compile(schema);

export function loadPolicyFile(filePath: string): PolicyFile {
  let value: unknown;
  try {
    value = JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8"));
  } catch (error) {
    throw new AnalyzerAbortError("policy_unreadable", `Policy file cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!validatePolicy(value)) {
    const details = (validatePolicy.errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message ?? "invalid"}`).join("; ");
    throw new AnalyzerAbortError("policy_invalid", `Policy file is invalid: ${details}`);
  }
  return value as PolicyFile;
}

function matchesChange(rule: PolicyRule, delta: CapabilityDelta): boolean {
  if (rule.change === "added") return delta.change === "added";
  return delta.change === "added" || delta.change === "changed" || delta.change === "resolution-changed";
}

export function evaluatePolicy(diff: CapabilityDiff, policy: PolicyFile): PolicyResult {
  const violations: PolicyViolation[] = [];
  for (const rule of policy.rules) {
    for (const delta of diff.changes) {
      if (!matchesChange(rule, delta)) continue;
      if (rule.kind && delta.kind !== rule.kind) continue;
      const view = delta.head ?? delta.base;
      if (!view) continue;
      if (rule.effectCategory && view.effect.category !== rule.effectCategory) continue;
      if (rule.targetIncludes && !view.effect.target.value?.includes(rule.targetIncludes)) continue;
      if (rule.requirePermission && view.permission?.presence === rule.requirePermission) continue;
      violations.push({
        ruleId: rule.id,
        message: rule.message ?? `${rule.id} matched a prohibited capability change`,
        changeKey: delta.key,
        kind: delta.kind,
        toolName: delta.toolName,
        effect: view.effect,
      });
    }
  }
  return {
    status: violations.length > 0 ? "failed" : "passed",
    violations: violations.sort((left, right) => left.ruleId.localeCompare(right.ruleId) || left.changeKey.localeCompare(right.changeKey)),
  };
}
