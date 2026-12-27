export { analyzeRepository } from "./analyze.js";
export { compareRepositories } from "./compare.js";
export type { CompareManifest, CompareOptions, CompareResult } from "./compare.js";
export { emitDot } from "./graph.js";
export { assertValidCapabilityDiff, DIFF_SCHEMA_VERSION, IDENTITY_VERSION, diffInventories, renderCapabilityDiff } from "./diff.js";
export type { CapabilityDelta, CapabilityDiff, SemanticEffect } from "./diff.js";
export { evaluatePolicy, loadPolicyFile } from "./policy.js";
export type { PolicyFile, PolicyResult, PolicyRule, PolicyViolation } from "./policy.js";
export { inventorySchemaErrors, assertValidInventory } from "./validate.js";
export { collectHostCensus } from "./hosts/collect.js";
export { diffHostCensuses, renderHostDiff } from "./hosts/diff.js";
export type { CollectHostsOptions, CollectResult } from "./hosts/collect.js";
export type { HostCensus, HostDiff } from "./hosts/types.js";
export { HOST_MATRIX_VERSION } from "./hosts/matrix.js";
export { AnalyzerAbortError, PRODUCER_VERSION, RECOGNITION_VERSION, SCHEMA_VERSION, UNKNOWN_REASONS } from "./types.js";
export type {
  AnalyzeOptions,
  AnalyzeResult,
  Finding,
  Inventory,
  ToolCapability,
  UnknownFinding,
  UnknownReason,
} from "./types.js";
