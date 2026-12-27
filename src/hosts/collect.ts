import fs from "node:fs";
import path from "node:path";
import { parse } from "smol-toml";
import { classifyDeclaration, jsonPointer } from "./entry.js";
import { buildGroups } from "./groups.js";
import { parseJsonStrict } from "./json-strict.js";
import {
  HOST_CENSUS_SCHEMA_VERSION,
  HOST_MATRIX_VERSION,
  MAX_CONFIG_BYTES,
  NOT_SCANNED,
  SLOT_SPECS,
  type SlotSpec,
} from "./matrix.js";
import {
  CENSUS_LIMITATIONS,
  entryUnresolved,
  type HostCensus,
  type HostDeclaration,
  type HostSlotRecord,
} from "./types.js";

export interface CollectHostsOptions {
  projectPath: string;
  homeDir: string;
  env: NodeJS.ProcessEnv;
  repoPath?: string;
  projectOnly?: boolean;
}

export interface CollectResult {
  census: HostCensus;
  readPaths: string[];
}

type ReadResult =
  | { kind: "absent" }
  | { kind: "text"; text: string }
  | { kind: "unresolved"; code: NonNullable<HostSlotRecord["code"]> };

type TableResult =
  | { ok: true; entries?: Record<string, unknown>; pointer: string[] }
  | { ok: false; code: "invalid_text" | "missing_table" };

/**
 * Reads the frozen slot list. Pass a fixture home and environment in tests.
 * This function does not read os.homedir or process.env.
 */
export function collectHostCensus(options: CollectHostsOptions): CollectResult {
  const projectPath = path.resolve(options.projectPath);
  const homeDir = path.resolve(options.homeDir);
  const specs = options.projectOnly ? SLOT_SPECS.filter((slot) => slot.place === "project") : SLOT_SPECS;
  const readPaths: string[] = [];
  const claudePath = claudeConfigPath(homeDir, options.env);
  let claudeText: ReadResult | undefined;
  const slots: HostSlotRecord[] = [];
  const declarations: HostDeclaration[] = [];

  for (const spec of specs) {
    if (spec.id === "codex-user" && codexHomeMissing(options.env)) {
      slots.push(slotRecord(spec, "unresolved", "codex_home_missing"));
      continue;
    }
    const read = spec.id === "claude-user" || spec.id === "claude-local"
      ? (claudeText ??= readConfig(claudePath, readPaths))
      : readConfig(slotPath(spec, projectPath, homeDir, options.env), readPaths);
    if (read.kind === "absent") {
      slots.push(slotRecord(spec, "absent"));
      continue;
    }
    if (read.kind === "unresolved") {
      slots.push(slotRecord(spec, "unresolved", read.code));
      continue;
    }
    const table = readTable(spec, read.text, projectPath);
    if (!table.ok) {
      slots.push(slotRecord(spec, "unresolved", table.code));
      continue;
    }
    slots.push(slotRecord(spec, "read"));
    for (const name of Object.keys(table.entries ?? {}).sort((left, right) => left.localeCompare(right))) {
      declarations.push(classifyDeclaration({
        spec,
        name,
        pointer: jsonPointer([...table.pointer, name]),
        raw: table.entries?.[name],
        projectPath,
        repoPath: options.repoPath,
      }));
    }
  }

  slots.sort((left, right) => left.id.localeCompare(right.id));
  declarations.sort((left, right) => left.id.localeCompare(right.id));
  const unresolved = slots.some((slot) => slot.outcome === "unresolved") || declarations.some(entryUnresolved);
  const census: HostCensus = {
    schemaVersion: HOST_CENSUS_SCHEMA_VERSION,
    hostMatrixVersion: HOST_MATRIX_VERSION,
    projectPath,
    status: unresolved ? "incomplete" : "complete",
    summary: declarations.length === 0 ? "zero declarations in scanned slots" : "declarations found",
    limitations: [...CENSUS_LIMITATIONS],
    notScanned: [...NOT_SCANNED],
    slots,
    declarations,
    groups: buildGroups(declarations),
  };
  return { census, readPaths };
}

function slotRecord(spec: SlotSpec, outcome: HostSlotRecord["outcome"], code?: HostSlotRecord["code"]): HostSlotRecord {
  return { id: spec.id, host: spec.host, scope: spec.scope, outcome, ...(code ? { code } : {}) };
}

function claudeConfigPath(homeDir: string, env: NodeJS.ProcessEnv): string {
  const override = env.CLAUDE_CONFIG_DIR;
  const dir = override !== undefined && override !== "" ? path.resolve(override) : homeDir;
  return path.join(dir, ".claude.json");
}

function codexHomeMissing(env: NodeJS.ProcessEnv): boolean {
  const override = env.CODEX_HOME;
  if (override === undefined || override === "") return false;
  try {
    return !fs.statSync(path.resolve(override)).isDirectory();
  } catch {
    return true;
  }
}

function slotPath(spec: SlotSpec, projectPath: string, homeDir: string, env: NodeJS.ProcessEnv): string {
  if (spec.id === "claude-project") return path.join(projectPath, ".mcp.json");
  if (spec.id === "cursor-project") return path.join(projectPath, ".cursor", "mcp.json");
  if (spec.id === "codex-project") return path.join(projectPath, ".codex", "config.toml");
  if (spec.id === "cursor-user") return path.join(homeDir, ".cursor", "mcp.json");
  if (spec.id === "codex-user") {
    const override = env.CODEX_HOME;
    const dir = override !== undefined && override !== "" ? path.resolve(override) : path.join(homeDir, ".codex");
    return path.join(dir, "config.toml");
  }
  return claudeConfigPath(homeDir, env);
}

function readConfig(filePath: string, readPaths: string[]): ReadResult {
  let listed: fs.Stats;
  try {
    listed = fs.lstatSync(filePath);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { kind: "absent" }
      : { kind: "unresolved", code: "unreadable" };
  }

  let realPath = filePath;
  let size = listed.size;
  if (listed.isSymbolicLink()) {
    let target: string;
    try {
      target = fs.realpathSync(filePath);
      const directory = fs.realpathSync(path.dirname(filePath));
      const relative = path.relative(directory, target);
      if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        return { kind: "unresolved", code: "symlink_escape" };
      }
    } catch {
      return { kind: "unresolved", code: "unreadable" };
    }
    realPath = target;
    let targetStat: fs.Stats;
    try {
      targetStat = fs.statSync(realPath);
    } catch {
      return { kind: "unresolved", code: "unreadable" };
    }
    if (!targetStat.isFile()) return { kind: "unresolved", code: "not_regular" };
    size = targetStat.size;
  } else if (!listed.isFile()) {
    return { kind: "unresolved", code: "not_regular" };
  }
  if (size > MAX_CONFIG_BYTES) return { kind: "unresolved", code: "too_large" };

  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(realPath);
  } catch {
    return { kind: "unresolved", code: "unreadable" };
  }
  if (!readPaths.includes(realPath)) readPaths.push(realPath);
  if (bytes.length > MAX_CONFIG_BYTES) return { kind: "unresolved", code: "too_large" };
  try {
    return { kind: "text", text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { kind: "unresolved", code: "invalid_text" };
  }
}

function readTable(spec: SlotSpec, text: string, projectPath: string): TableResult {
  if (text.trim() === "") return { ok: false, code: "invalid_text" };
  let document: unknown;
  try {
    document = spec.host === "codex" ? parse(text) : parseJsonStrict(text);
  } catch {
    return { ok: false, code: "invalid_text" };
  }
  if (!isRecord(document)) {
    return spec.kind === "dedicated" ? { ok: false, code: "missing_table" } : { ok: false, code: "invalid_text" };
  }
  if (spec.id === "claude-local") return claudeLocalTable(document, projectPath);
  const key = spec.host === "codex" ? "mcp_servers" : "mcpServers";
  if (!(key in document)) {
    return spec.kind === "dedicated" ? { ok: false, code: "missing_table" } : { ok: true, pointer: [key] };
  }
  if (!isRecord(document[key])) {
    return spec.kind === "dedicated" ? { ok: false, code: "missing_table" } : { ok: false, code: "invalid_text" };
  }
  return { ok: true, entries: document[key], pointer: [key] };
}

function claudeLocalTable(document: Record<string, unknown>, projectPath: string): TableResult {
  const pointer = ["projects", projectPath, "mcpServers"];
  const projects = document.projects;
  if (!isRecord(projects) || !isRecord(projects[projectPath])) return { ok: true, pointer };
  const project = projects[projectPath];
  if (!("mcpServers" in project)) return { ok: true, pointer };
  if (!isRecord(project.mcpServers)) return { ok: false, code: "invalid_text" };
  return { ok: true, entries: project.mcpServers, pointer };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
