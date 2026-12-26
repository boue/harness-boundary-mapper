export const SCHEMA_VERSION = "2.0.0";
export const RECOGNITION_VERSION = "ts-core-v1";
export const PRODUCER_VERSION = "1.0.1";

export const UNKNOWN_REASONS = [
  "dynamic_module_specifier",
  "unresolved_import",
  "missing_type_information",
  "unsupported_syntax",
  "parse_diagnostic",
  "extractor_failure",
  "dynamic_callee",
  "dynamic_url",
  "dynamic_method",
  "dynamic_command",
  "unresolved_tsconfig",
  "unresolved_handler",
  "ambiguous_tool_registration",
  "dynamic_state_key",
  "dynamic_tool_name",
  "dynamic_entry_target",
  "dynamic_permission_subject",
  "unrecognized_pattern",
  "uncertain_relationship",
  "conflicting_evidence",
  "file_unreadable",
  "coverage_skipped",
] as const;

export type UnknownReason = (typeof UNKNOWN_REASONS)[number];

export type ResolutionStatus = "known" | "unknown";

export type InventoryStatus = "complete" | "incomplete";

export type FindingCategory =
  | "entryPoint"
  | "toolRegistration"
  | "stateAccess"
  | "networkCall"
  | "processExecution"
  | "permissionCheck"
  | "coverage"
  | "graph";

export type GraphNodeKind =
  | "repository"
  | "module"
  | "function"
  | "entry"
  | "tool"
  | "state"
  | "network"
  | "process"
  | "permission"
  | "unknown";

export type GraphEdgeKind =
  | "start"
  | "registers"
  | "reaches"
  | "call"
  | "resource-access"
  | "permission-gating"
  | "unknown";

export interface SourceLocation {
  path: string;
  start: number;
  end: number;
}

export interface ResolvedField {
  status: ResolutionStatus;
  value?: string | null;
  reason?: UnknownReason;
}

export interface Finding {
  id: string;
  category: FindingCategory;
  kind: string;
  status: ResolutionStatus;
  location: SourceLocation;
  evidence: string;
  symbol?: string | null;
  fields: Record<string, ResolvedField>;
}

export interface UnknownFinding {
  id: string;
  reason: UnknownReason;
  category: FindingCategory;
  location: SourceLocation;
  evidence: string;
  relatedFindingId?: string | null;
}

export interface Diagnostic {
  id: string;
  code: string;
  message: string;
  path?: string | null;
  reason?: UnknownReason;
}

export interface CoverageRecord {
  path: string;
  reason: string;
}

export interface CoverageReport {
  roots: string[];
  analyzed: string[];
  excluded: CoverageRecord[];
  unresolved: CoverageRecord[];
}

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  status: ResolutionStatus;
  path?: string | null;
  findingId?: string | null;
  reason?: UnknownReason;
}

export interface GraphEdge {
  id: string;
  kind: GraphEdgeKind;
  from: string;
  to: string;
  label?: string | null;
  reason?: UnknownReason;
}

export interface ToolCapability {
  id: string;
  toolName: string;
  registrationFindingId: string;
  effectFindingId: string;
  effectCategory: "stateAccess" | "networkCall" | "processExecution";
  reachability: "confirmed";
  traceStatus: "complete" | "partial";
  witness: string[];
  permission: {
    presence: "observed" | "not_observed" | "unknown";
    enforcement: "not_established" | "unknown";
    checkFindingIds: string[];
  };
}

export interface Inventory {
  schemaVersion: typeof SCHEMA_VERSION;
  analyzer: {
    producerVersion: string;
    recognitionVersion: string;
  };
  status: InventoryStatus;
  repository: {
    name: string;
    path: ".";
  };
  coverage: CoverageReport;
  entryPoints: Finding[];
  toolRegistrations: Finding[];
  stateAccesses: Finding[];
  networkCalls: Finding[];
  processExecutions: Finding[];
  capabilities: ToolCapability[];
  permissionChecks: Finding[];
  unknowns: UnknownFinding[];
  diagnostics: Diagnostic[];
  graph: {
    nodes: GraphNode[];
    edges: GraphEdge[];
  };
}

export interface AnalyzeOptions {
  targetPath: string;
  outputDir: string;
  roots?: string[];
  renderSvg?: boolean;
}

export interface AnalyzeResult {
  inventory: Inventory;
  jsonPath: string;
  dotPath: string;
  renderedPath?: string;
}

export class AnalyzerAbortError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "AnalyzerAbortError";
    this.code = code;
  }
}
