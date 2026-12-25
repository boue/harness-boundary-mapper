import fs from "node:fs";
import path from "node:path";
import type { SourceFile } from "ts-morph";
import { EXCLUDED_DIR_NAMES } from "./paths.js";
import { locationOf, moduleSpecifiers } from "./ast.js";
import { diagnosticId, unknownId } from "./identity.js";
import {
  isDeclarationFile,
  isExcludedPath,
  isInsideRepo,
  isSourceFile,
  resolveInsideRepo,
  toRepoPath,
} from "./paths.js";
import type { LoadedProject } from "./load-project.js";
import type { CoverageRecord, CoverageReport, Diagnostic, UnknownFinding } from "./types.js";

const CONVENTIONAL_ENTRIES = ["src/index.ts", "src/main.ts", "src/cli.ts", "src/index.js", "src/main.js", "src/cli.js"];

export interface CoverageResult {
  report: CoverageReport;
  analyzedFiles: SourceFile[];
  rootFiles: string[];
  diagnostics: Diagnostic[];
  unknowns: UnknownFinding[];
}

function asStringArray(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return [];
}

function collectExportTargets(value: unknown, into: string[]): void {
  if (typeof value === "string") {
    into.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectExportTargets(item, into);
    return;
  }
  if (value && typeof value === "object") {
    for (const nested of Object.values(value as Record<string, unknown>)) {
      collectExportTargets(nested, into);
    }
  }
}

function resolveExistingSource(repoRoot: string, candidate: string): string | undefined {
  const cleaned = candidate.replace(/^\.\//, "");
  const absolute = resolveInsideRepo(repoRoot, cleaned);
  const possibilities = [
    absolute,
    `${absolute}.ts`,
    `${absolute}.tsx`,
    `${absolute}.js`,
    `${absolute}.mts`,
    `${absolute}.cts`,
    path.join(absolute, "index.ts"),
    path.join(absolute, "index.js"),
  ];

  for (const possibility of possibilities) {
    if (!fs.existsSync(possibility) || !fs.statSync(possibility).isFile()) continue;
    if (!isSourceFile(possibility) || isDeclarationFile(possibility)) continue;
    if (!isInsideRepo(repoRoot, possibility)) continue;
    return toRepoPath(repoRoot, possibility);
  }
  return undefined;
}

function scriptSourceCandidates(script: string): string[] {
  return script
    .split(/\s+/)
    .map((token) => token.replace(/^['"]|['"]$/g, ""))
    .filter((token) => isSourceFile(token) || token.startsWith("./") || token.startsWith("src/"));
}

function readTsconfigRoots(tsconfigPath: string | undefined, repoRoot: string): string[] {
  if (!tsconfigPath) return [];
  const raw = JSON.parse(fs.readFileSync(tsconfigPath, "utf8")) as {
    files?: string[];
    include?: string[];
  };
  const roots: string[] = [];
  for (const file of raw.files ?? []) {
    const resolved = resolveExistingSource(repoRoot, file);
    if (resolved) roots.push(resolved);
  }
  return roots;
}

function collectPackageRoots(packageJson: Record<string, unknown> | undefined, repoRoot: string): string[] {
  if (!packageJson) return [];
  const roots: string[] = [];
  const candidates: string[] = [];

  candidates.push(...asStringArray(packageJson.main));
  candidates.push(...asStringArray(packageJson.module));

  const bin = packageJson.bin;
  if (typeof bin === "string") candidates.push(bin);
  if (bin && typeof bin === "object") {
    candidates.push(...Object.values(bin as Record<string, unknown>).filter((item): item is string => typeof item === "string"));
  }

  collectExportTargets(packageJson.exports, candidates);

  const scripts = packageJson.scripts;
  if (scripts && typeof scripts === "object") {
    for (const script of Object.values(scripts as Record<string, unknown>)) {
      if (typeof script !== "string") continue;
      candidates.push(...scriptSourceCandidates(script));
    }
  }

  for (const candidate of candidates) {
    const resolved = resolveExistingSource(repoRoot, candidate);
    if (resolved) roots.push(resolved);
  }
  return roots;
}

function resolveSpecifier(fromFile: string, specifier: string, repoRoot: string): string | undefined {
  if (!specifier.startsWith(".") && !specifier.startsWith("/")) return undefined;
  const fromDir = path.dirname(resolveInsideRepo(repoRoot, fromFile));
  const absolute = path.resolve(fromDir, specifier);
  const rewritten = absolute.replace(/\.js$/, ".ts").replace(/\.mjs$/, ".mts").replace(/\.cjs$/, ".cts");
  return resolveExistingSource(repoRoot, rewritten) ?? resolveExistingSource(repoRoot, absolute);
}

/**
 * Discovers coverage roots, traverses static imports, and records skipped files.
 */
export function collectCoverage(loaded: LoadedProject, extraRoots: string[] = []): CoverageResult {
  const { repoRoot, project, packageJson, tsconfigPath } = loaded;
  const diagnostics: Diagnostic[] = [];
  const unknowns: UnknownFinding[] = [];
  const excluded: CoverageRecord[] = [];
  const unresolved: CoverageRecord[] = [];
  const rootSet = new Set<string>();
  collectExcludedFiles(repoRoot, repoRoot, excluded, diagnostics);

  for (const root of collectPackageRoots(packageJson, repoRoot)) rootSet.add(root);
  for (const root of readTsconfigRoots(tsconfigPath, repoRoot)) rootSet.add(root);

  for (const conventional of CONVENTIONAL_ENTRIES) {
    const absolute = path.join(repoRoot, conventional);
    if (fs.existsSync(absolute) && fs.statSync(absolute).isFile()) {
      rootSet.add(conventional);
    }
  }

  for (const extra of extraRoots) {
    const absolute = resolveInsideRepo(repoRoot, extra);
    if (!fs.existsSync(absolute)) {
      unresolved.push({ path: extra, reason: "root_missing" });
      diagnostics.push({
        id: diagnosticId({ code: "root_missing", path: extra, message: `CLI root does not exist: ${extra}` }),
        code: "root_missing",
        message: `CLI root does not exist: ${extra}`,
        path: extra,
        reason: "coverage_skipped",
      });
      continue;
    }
    const stats = fs.statSync(absolute);
    if (stats.isFile() && isSourceFile(absolute)) {
      rootSet.add(toRepoPath(repoRoot, absolute));
      continue;
    }
    if (stats.isDirectory()) {
      for (const sourceFile of project.getSourceFiles()) {
        const filePath = sourceFile.getFilePath();
        if (filePath.startsWith(absolute) && isInsideRepo(repoRoot, filePath)) {
          rootSet.add(toRepoPath(repoRoot, filePath));
        }
      }
    }
  }

  const analyzed = new Map<string, SourceFile>();
  const queue = [...rootSet];
  const visited = new Set<string>();

  for (const sourceFile of project.getSourceFiles()) {
    const filePath = sourceFile.getFilePath();
    const repoPath = toRepoPath(repoRoot, filePath);
    if (!isInsideRepo(repoRoot, filePath)) {
      excluded.push({ path: repoPath, reason: "outside_repository" });
      continue;
    }
    if (isExcludedPath(repoRoot, filePath) || sourceFile.isDeclarationFile() || isDeclarationFile(filePath)) {
      excluded.push({ path: repoPath, reason: "excluded_directory_or_declaration" });
      continue;
    }
    if (!isSourceFile(filePath)) continue;
    analyzed.set(repoPath, sourceFile);
  }

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || visited.has(current)) continue;
    visited.add(current);
    if (isExcludedPath(repoRoot, resolveInsideRepo(repoRoot, current))) continue;
    const sourceFile = analyzed.get(current) ?? project.getSourceFile(resolveInsideRepo(repoRoot, current));
    if (!sourceFile) {
      unresolved.push({ path: current, reason: "unresolved_root" });
      continue;
    }
    analyzed.set(current, sourceFile);

    for (const item of moduleSpecifiers(sourceFile)) {
      if (item.dynamic || !item.specifier) continue;
      if (!item.specifier.startsWith(".") && !item.specifier.startsWith("/")) continue;
      const resolved = resolveSpecifier(current, item.specifier, repoRoot);
      if (!resolved || visited.has(resolved) || queue.includes(resolved)) continue;
      const absolute = resolveInsideRepo(repoRoot, resolved);
      if (isExcludedPath(repoRoot, absolute)) continue;
      const resolvedFile = analyzed.get(resolved) ?? project.addSourceFileAtPathIfExists(absolute);
      if (resolvedFile) analyzed.set(resolved, resolvedFile);
      queue.push(resolved);
    }
  }

  for (const [current, sourceFile] of analyzed) {
    for (const item of moduleSpecifiers(sourceFile)) {
      if (item.dynamic) {
        const location = locationOf(item.node, repoRoot);
        unresolved.push({ path: location.path, reason: "dynamic_module_specifier" });
        diagnostics.push({
          id: diagnosticId({
            code: "dynamic_module_specifier",
            path: location.path,
            message: `Dynamic module specifier in ${location.path}`,
          }),
          code: "dynamic_module_specifier",
          message: `Dynamic module specifier in ${location.path}`,
          path: location.path,
          reason: "dynamic_module_specifier",
        });
        unknowns.push({
          id: unknownId({
            reason: "dynamic_module_specifier",
            category: "coverage",
            location,
            evidence: item.node.getText(),
          }),
          reason: "dynamic_module_specifier",
          category: "coverage",
          location,
          evidence: item.node.getText(),
        });
        continue;
      }

      if (!item.specifier) continue;
      if (!item.specifier.startsWith(".") && !item.specifier.startsWith("/")) continue;

      const resolved = resolveSpecifier(current, item.specifier, repoRoot);
      if (resolved) continue;

      const location = locationOf(item.node, repoRoot);
      unresolved.push({ path: `${location.path}:${item.specifier}`, reason: "unresolved_import" });
      diagnostics.push({
        id: diagnosticId({
          code: "unresolved_import",
          path: location.path,
          message: `Unresolved import ${item.specifier} from ${location.path}`,
        }),
        code: "unresolved_import",
        message: `Unresolved import ${item.specifier} from ${location.path}`,
        path: location.path,
        reason: "unresolved_import",
      });
      unknowns.push({
        id: unknownId({
          reason: "unresolved_import",
          category: "coverage",
          location,
          evidence: item.node.getText(),
        }),
        reason: "unresolved_import",
        category: "coverage",
        location,
        evidence: item.node.getText(),
      });
    }
  }

  const analyzedPaths = [...analyzed.keys()].sort((left, right) => left.localeCompare(right));
  const roots = [...rootSet].sort((left, right) => left.localeCompare(right));

  return {
    report: {
      roots,
      analyzed: analyzedPaths,
      excluded: uniqueRecords(excluded),
      unresolved: uniqueRecords(unresolved),
    },
    analyzedFiles: analyzedPaths.map((repoPath) => analyzed.get(repoPath)!).filter(Boolean),
    rootFiles: roots,
    diagnostics,
    unknowns,
  };
}

function collectExcludedFiles(repoRoot: string, directory: string, excluded: CoverageRecord[], diagnostics: Diagnostic[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    const repoPath = toRepoPath(repoRoot, directory);
    excluded.push({ path: repoPath, reason: "file_unreadable" });
    diagnostics.push({
      id: diagnosticId({
        code: "file_unreadable",
        path: repoPath,
        message: `Directory is unreadable: ${repoPath}`,
      }),
      code: "file_unreadable",
      message: `Directory is unreadable: ${repoPath}`,
      path: repoPath,
      reason: "file_unreadable",
    });
    return;
  }

  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    const repoPath = toRepoPath(repoRoot, absolute);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIR_NAMES.has(entry.name)) {
        excluded.push({ path: repoPath, reason: "excluded_directory_or_declaration" });
        diagnostics.push({
          id: diagnosticId({
            code: "coverage_skipped",
            path: repoPath,
            message: `Excluded directory ${repoPath}`,
          }),
          code: "coverage_skipped",
          message: `Excluded directory ${repoPath}`,
          path: repoPath,
          reason: "coverage_skipped",
        });
        continue;
      }
      collectExcludedFiles(repoRoot, absolute, excluded, diagnostics);
      continue;
    }
    if (!entry.isFile()) continue;
    if (isDeclarationFile(absolute)) {
      excluded.push({ path: repoPath, reason: "excluded_directory_or_declaration" });
    }
  }
}

function uniqueRecords(records: CoverageRecord[]): CoverageRecord[] {
  const seen = new Set<string>();
  const unique: CoverageRecord[] = [];
  for (const record of records) {
    const key = `${record.path}:${record.reason}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(record);
  }
  return unique.sort((left, right) => left.path.localeCompare(right.path) || left.reason.localeCompare(right.reason));
}
