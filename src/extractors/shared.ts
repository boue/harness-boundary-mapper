import type { Node, SourceFile } from "ts-morph";
import { evidenceOf, locationOf } from "../ast.js";
import type { FileBindings } from "../bindings.js";
import { findingId, unknownId } from "../identity.js";
import type { Finding, FindingCategory, SourceLocation, UnknownFinding, UnknownReason } from "../types.js";

export interface ExtractorContext {
  repoRoot: string;
  sourceFile: SourceFile;
  bindings: FileBindings;
  rootFiles: Set<string>;
  packageJson: Record<string, unknown> | undefined;
}

export interface ExtractorOutput {
  findings: Finding[];
  unknowns: UnknownFinding[];
}

/**
 * Creates a category finding with a stable id.
 */
export function makeFinding(input: {
  category: FindingCategory;
  kind: string;
  status: Finding["status"];
  location: SourceLocation;
  evidence: string;
  symbol?: string | null;
  fields: Finding["fields"];
}): Finding {
  return {
    id: findingId(input),
    category: input.category,
    kind: input.kind,
    status: input.status,
    location: input.location,
    evidence: input.evidence,
    symbol: input.symbol ?? null,
    fields: input.fields,
  };
}

/**
 * Creates an unknown finding for a node.
 */
export function makeUnknown(input: {
  reason: UnknownReason;
  category: FindingCategory;
  node: Node;
  repoRoot: string;
  relatedFindingId?: string | null;
}): UnknownFinding {
  const location = locationOf(input.node, input.repoRoot);
  const evidence = evidenceOf(input.node);
  return {
    id: unknownId({
      reason: input.reason,
      category: input.category,
      location,
      evidence,
    }),
    reason: input.reason,
    category: input.category,
    location,
    evidence,
    relatedFindingId: input.relatedFindingId ?? null,
  };
}

/**
 * Creates a finding from a node.
 */
export function findingFromNode(input: {
  category: FindingCategory;
  kind: string;
  status: Finding["status"];
  node: Node;
  repoRoot: string;
  symbol?: string | null;
  fields: Finding["fields"];
}): Finding {
  return makeFinding({
    category: input.category,
    kind: input.kind,
    status: input.status,
    location: locationOf(input.node, input.repoRoot),
    evidence: evidenceOf(input.node),
    symbol: input.symbol,
    fields: input.fields,
  });
}
