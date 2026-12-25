import { createHash } from "node:crypto";
import type { FindingCategory, GraphEdgeKind, GraphNodeKind, SourceLocation } from "./types.js";

function digest(parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 16);
}

/**
 * Builds a stable finding id from category, location, kind, and evidence.
 */
export function findingId(input: {
  category: FindingCategory;
  location: SourceLocation;
  kind: string;
  evidence: string;
  symbol?: string | null;
}): string {
  const hash = digest([
    input.category,
    input.location.path,
    String(input.location.start),
    String(input.location.end),
    input.kind,
    input.symbol ?? "",
    input.evidence,
  ]);
  return `${input.category}:${input.location.path}:${input.location.start}:${input.kind}:${hash}`;
}

/**
 * Builds a stable unknown-finding id.
 */
export function unknownId(input: {
  reason: string;
  category: FindingCategory;
  location: SourceLocation;
  evidence: string;
}): string {
  const hash = digest([
    "unknown",
    input.reason,
    input.category,
    input.location.path,
    String(input.location.start),
    String(input.location.end),
    input.evidence,
  ]);
  return `unknown:${input.category}:${input.location.path}:${input.location.start}:${input.reason}:${hash}`;
}

/**
 * Builds a stable diagnostic id.
 */
export function diagnosticId(input: { code: string; path?: string | null; message: string }): string {
  const hash = digest(["diagnostic", input.code, input.path ?? "", input.message]);
  return `diagnostic:${input.code}:${hash}`;
}

/**
 * Builds a stable graph node id.
 */
export function nodeId(input: {
  kind: GraphNodeKind;
  path?: string | null;
  key: string;
}): string {
  return `node:${input.kind}:${input.path ?? "."}:${input.key}`;
}

/**
 * Builds a stable graph edge id.
 */
export function edgeId(input: { kind: GraphEdgeKind; from: string; to: string; label?: string | null }): string {
  return `edge:${input.kind}:${input.from}:${input.to}:${input.label ?? ""}`;
}

/**
 * Deterministic comparison for inventory records.
 */
export function compareRecords(
  left: { category?: string; kind?: string; location?: SourceLocation; path?: string; id: string },
  right: { category?: string; kind?: string; location?: SourceLocation; path?: string; id: string },
): number {
  const leftGroup = left.category ?? left.kind ?? "";
  const rightGroup = right.category ?? right.kind ?? "";
  if (leftGroup !== rightGroup) return leftGroup.localeCompare(rightGroup);
  const leftPath = left.location?.path ?? left.path ?? "";
  const rightPath = right.location?.path ?? right.path ?? "";
  if (leftPath !== rightPath) return leftPath.localeCompare(rightPath);
  const leftStart = left.location?.start ?? 0;
  const rightStart = right.location?.start ?? 0;
  if (leftStart !== rightStart) return leftStart - rightStart;
  return left.id.localeCompare(right.id);
}
