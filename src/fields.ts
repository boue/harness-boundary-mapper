import type { ResolvedField, ResolutionStatus, UnknownReason } from "./types.js";

/**
 * Creates a known resolved field.
 */
export function knownField(value: string): ResolvedField {
  return { status: "known", value };
}

/**
 * Creates an unknown resolved field with a closed reason code.
 */
export function unknownField(reason: UnknownReason): ResolvedField {
  return { status: "unknown", value: null, reason };
}

/**
 * Returns known when every field is known, otherwise unknown.
 */
export function statusFromFields(fields: Record<string, ResolvedField>): ResolutionStatus {
  return Object.values(fields).every((field) => field.status === "known") ? "known" : "unknown";
}

/**
 * Collapses source text into a single-line excerpt.
 */
export function excerpt(text: string, limit = 200): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= limit) return collapsed;
  return `${collapsed.slice(0, limit - 1)}…`;
}
