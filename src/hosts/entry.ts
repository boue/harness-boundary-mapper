import path from "node:path";
import type { SlotSpec } from "./matrix.js";
import {
  declarationId,
  type BoolField,
  type HostDeclaration,
  type StringField,
  type StringListField,
  type TransportField,
  type UrlField,
} from "./types.js";

const NOT_APPLICABLE_STRING: StringField = { status: "not_applicable" };
const NOT_APPLICABLE_LIST: StringListField = { status: "not_applicable" };

/**
 * Copies the allowlisted keys from one server entry.
 * Other keys are withheld and are not read into the result.
 */
export function classifyDeclaration(input: {
  spec: SlotSpec;
  name: string;
  pointer: string;
  raw: unknown;
  projectPath: string;
  repoPath?: string;
}): HostDeclaration {
  const record = isRecord(input.raw) ? input.raw : null;
  const kind = transportKind(record);
  const command = publishCommand(record, kind);
  const args = publishArguments(record, kind);
  return {
    id: declarationId(input.spec.host, input.spec.scope, input.spec.id, input.name),
    host: input.spec.host,
    scope: input.spec.scope,
    slotId: input.spec.id,
    name: input.name,
    evidence: { slotId: input.spec.id, pointer: input.pointer },
    transport: publishTransport(kind),
    command,
    arguments: args,
    url: publishUrl(record, kind),
    envKeys: publishEnv(record),
    declaredEnabled: publishEnabled(record),
    pathCheck: pathStatus(command, args, input.projectPath, input.repoPath),
  };
}

export function jsonPointer(segments: string[]): string {
  const encoded = segments.map((segment) => segment.replaceAll("~", "~0").replaceAll("/", "~1"));
  return `/${encoded.join("/")}`;
}

type Kind = "stdio" | "http" | "unknown";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasInterpolation(value: string): boolean {
  return value.includes("$") || value.includes("%");
}

function transportKind(record: Record<string, unknown> | null): Kind {
  if (!record) return "unknown";
  const type = record.type;
  const hint = type === undefined ? "none"
    : type === "stdio" ? "stdio"
    : type === "http" || type === "streamable-http" ? "http"
    : "bad";
  const hasCommand = "command" in record;
  const hasUrl = "url" in record;
  if (hint === "bad" || (hasCommand && hasUrl) || (!hasCommand && !hasUrl)) return "unknown";
  if (hasCommand && hint === "http") return "unknown";
  if (hasUrl && hint === "stdio") return "unknown";
  if (hasCommand) return "stdio";
  const url = record.url;
  if (typeof url !== "string" || hasInterpolation(url) || !isHttpUrl(url)) return "unknown";
  return "http";
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function publishTransport(kind: Kind): TransportField {
  if (kind === "stdio") return { status: "known", value: "stdio" };
  if (kind === "http") return { status: "known", value: "http" };
  return { status: "unknown" };
}

function publishCommand(record: Record<string, unknown> | null, kind: Kind): StringField {
  if (kind === "http" || !record || !("command" in record)) return NOT_APPLICABLE_STRING;
  const command = record.command;
  if (typeof command !== "string" || command === "" || hasInterpolation(command)) return { status: "unknown" };
  return { status: "known", value: command };
}

function publishArguments(record: Record<string, unknown> | null, kind: Kind): StringListField {
  if (kind === "http") return NOT_APPLICABLE_LIST;
  if (!record || !("args" in record)) return { status: "known", value: [] };
  const args = record.args;
  if (!Array.isArray(args) || args.some((item) => typeof item !== "string")) return { status: "unknown" };
  if (args.some((item) => hasInterpolation(item))) return { status: "unknown" };
  return { status: "known", value: [...args] };
}

function publishUrl(record: Record<string, unknown> | null, kind: Kind): UrlField {
  if (kind === "stdio" || !record || !("url" in record)) return { status: "not_applicable" };
  const url = record.url;
  if (typeof url !== "string" || hasInterpolation(url)) return { status: "unknown" };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { status: "unknown" };
  }
  const port = parsed.port === "" ? "" : `:${parsed.port}`;
  const value = `${parsed.protocol}//${parsed.hostname}${port}${parsed.pathname}`;
  const stripped = parsed.username !== "" || parsed.password !== "" || parsed.search !== "" || parsed.hash !== "";
  return stripped ? { status: "known", value, stripped: true } : { status: "known", value };
}

function publishEnv(record: Record<string, unknown> | null): StringListField {
  if (!record || !("env" in record)) return { status: "known", value: [] };
  const env = record.env;
  if (!isRecord(env)) return { status: "unknown" };
  const names: string[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (typeof value !== "string") return { status: "unknown" };
    names.push(name);
  }
  names.sort((left, right) => left.localeCompare(right));
  return { status: "known", value: names };
}

function publishEnabled(record: Record<string, unknown> | null): BoolField {
  if (!record) return { status: "not_applicable" };
  const hasEnabled = "enabled" in record;
  const hasDisabled = "disabled" in record;
  if (hasEnabled && hasDisabled) return { status: "unknown" };
  if (hasEnabled) {
    return typeof record.enabled === "boolean" ? { status: "known", value: record.enabled } : { status: "unknown" };
  }
  if (hasDisabled) {
    return typeof record.disabled === "boolean" ? { status: "known", value: !record.disabled } : { status: "unknown" };
  }
  return { status: "not_applicable" };
}

function pathStatus(
  command: StringField,
  args: StringListField,
  projectPath: string,
  repoPath: string | undefined,
): HostDeclaration["pathCheck"] {
  if (!repoPath) return "not_requested";
  const repo = path.resolve(repoPath);
  const values = [
    ...(command.status === "known" && command.value !== undefined ? [command.value] : []),
    ...(args.status === "known" && args.value ? args.value : []),
  ];
  for (const value of values) {
    if (value.includes("://")) continue;
    const relative = path.relative(repo, path.resolve(projectPath, value));
    const inside = relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
    if (inside) return "path_in_repo";
  }
  return "no_path_in_repo";
}
