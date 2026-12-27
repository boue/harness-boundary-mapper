import type { HostName, HostScope } from "./matrix.js";

export class HostAbortError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "HostAbortError";
  }
}

export type FieldStatus = "known" | "unknown" | "not_applicable";

export interface StringField {
  status: FieldStatus;
  value?: string;
}

export interface StringListField {
  status: FieldStatus;
  value?: string[];
}

export interface BoolField {
  status: FieldStatus;
  value?: boolean;
}

export interface UrlField {
  status: FieldStatus;
  value?: string;
  stripped?: boolean;
}

export interface TransportField {
  status: "known" | "unknown";
  value?: "stdio" | "http";
}

export interface HostSlotRecord {
  id: string;
  host: HostName;
  scope: HostScope;
  outcome: "read" | "absent" | "unresolved";
  code?: string;
}

export interface HostDeclaration {
  id: string;
  host: HostName;
  scope: HostScope;
  slotId: string;
  name: string;
  evidence: { slotId: string; pointer: string };
  transport: TransportField;
  command: StringField;
  arguments: StringListField;
  url: UrlField;
  envKeys: StringListField;
  declaredEnabled: BoolField;
  pathCheck: "not_requested" | "path_in_repo" | "no_path_in_repo";
}

export interface HostGroup {
  id: string;
  memberIds: string[];
  label: "same published command and arguments";
}

export interface HostCensus {
  schemaVersion: "1.0.0";
  hostMatrixVersion: string;
  projectPath: string;
  status: "complete" | "incomplete";
  summary: "zero declarations in scanned slots" | "declarations found";
  limitations: string[];
  notScanned: string[];
  slots: HostSlotRecord[];
  declarations: HostDeclaration[];
  groups: HostGroup[];
}

export interface HostDiffChange {
  id: string;
  class: "added" | "removed" | "changed" | "resolution-changed" | "indeterminate";
  fields: string[];
}

export interface HostDiff {
  schemaVersion: "1.0.0";
  status: "complete" | "incomplete";
  base: { hostMatrixVersion: string; projectPath: string };
  head: { hostMatrixVersion: string; projectPath: string };
  slots: Array<{ id: string; base: HostSlotRecord["outcome"]; head: HostSlotRecord["outcome"] }>;
  changes: HostDiffChange[];
  limitations: string[];
}

export const CENSUS_LIMITATIONS = [
  "Declarations in the scanned slots are not the servers an editor loads.",
  "Files are read one after another. This census is not one instant.",
  "Environment values, headers, and other withheld fields are omitted. A change only in those fields is not shown.",
  "The same published command and arguments are not a shared failure.",
];

export function declarationId(host: string, scope: string, slotId: string, name: string): string {
  return [host, scope, slotId, name].map((part) => `${part.length}:${part}`).join("/");
}

export function entryUnresolved(entry: HostDeclaration): boolean {
  return [entry.transport, entry.command, entry.arguments, entry.url, entry.envKeys, entry.declaredEnabled].some(
    (field) => field.status === "unknown",
  );
}
