import fs from "node:fs";
import path from "node:path";
import { analyzeRepository } from "./analyze.js";
import { assertValidCapabilityDiff, diffInventories, renderCapabilityDiff, type CapabilityDiff } from "./diff.js";
import { isInsideRepo } from "./paths.js";
import { evaluatePolicy, loadPolicyFile } from "./policy.js";
import { AnalyzerAbortError } from "./types.js";

export interface CompareOptions {
  basePath: string;
  headPath: string;
  outputDir: string;
  roots?: string[];
  renderSvg?: boolean;
  policyPath?: string;
  writeMarkdown?: boolean;
}

export interface CompareManifest {
  baseDir: string;
  headDir: string;
  baseInventory: "base/inventory.json";
  headInventory: "head/inventory.json";
  diff: "capability-diff.json";
  markdown?: "capability-diff.md";
  producerVersion: string;
  recognitionVersion: string;
  status: CapabilityDiff["status"];
}

export interface CompareResult {
  diff: CapabilityDiff;
  manifest: CompareManifest;
  outputDir: string;
}

const FINISHED_FILES = ["compare.json", "capability-diff.json", "capability-diff.md"] as const;

/** Follows links, including a missing final segment, because mkdir writes through them. */
function canonicalPath(filePath: string): string {
  const pending: string[] = [];
  let current = path.resolve(filePath);
  const seen = new Set<string>();
  while (!seen.has(current)) {
    seen.add(current);
    let stats: fs.Stats | undefined;
    try {
      stats = fs.lstatSync(current);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.join(current, ...pending);
      pending.unshift(path.basename(current));
      current = parent;
      continue;
    }
    if (stats.isSymbolicLink()) {
      current = path.resolve(path.dirname(current), fs.readlinkSync(current));
      continue;
    }
    try {
      return path.join(fs.realpathSync(current), ...pending);
    } catch {
      return path.join(current, ...pending);
    }
  }
  return path.join(current, ...pending);
}

function pathsOverlap(left: string, right: string): boolean {
  const canonicalLeft = canonicalPath(left);
  const canonicalRight = canonicalPath(right);
  return isInsideRepo(canonicalLeft, canonicalRight) || isInsideRepo(canonicalRight, canonicalLeft);
}

function assertSeparateTrees(basePath: string, headPath: string, outputDir: string): void {
  if (basePath !== headPath && pathsOverlap(basePath, headPath)) {
    throw new AnalyzerAbortError("nested_targets", `Compare targets must be separate directories: ${basePath} and ${headPath}`);
  }
  const targets = [basePath, headPath];
  for (const target of targets) {
    if (isInsideRepo(canonicalPath(target), canonicalPath(outputDir))) {
      throw new AnalyzerAbortError("output_inside_target", `Output directory must be outside both compared repositories: ${outputDir}`);
    }
  }
  for (const writeDir of [path.join(outputDir, "base"), path.join(outputDir, "head")]) {
    if (targets.some((target) => pathsOverlap(target, writeDir))) {
      throw new AnalyzerAbortError("output_inside_target", `Output directory must be outside both compared repositories: ${outputDir}`);
    }
  }
}

function removeFinishedComparison(outputDir: string): void {
  for (const name of FINISHED_FILES) {
    fs.rmSync(path.join(outputDir, name), { force: true });
  }
}

/**
 * Analyzes two directories with one recognizer and writes both inventories plus their capability diff.
 */
export function compareRepositories(options: CompareOptions): CompareResult {
  const basePath = path.resolve(options.basePath);
  const headPath = path.resolve(options.headPath);
  const outputDir = path.resolve(options.outputDir);
  assertSeparateTrees(basePath, headPath, outputDir);
  removeFinishedComparison(outputDir);
  const policy = options.policyPath ? loadPolicyFile(options.policyPath) : undefined;

  const base = analyzeRepository({
    targetPath: basePath,
    outputDir: path.join(outputDir, "base"),
    roots: options.roots,
    renderSvg: options.renderSvg,
  });
  const head = analyzeRepository({
    targetPath: headPath,
    outputDir: path.join(outputDir, "head"),
    roots: options.roots,
    renderSvg: options.renderSvg,
  });
  const diff = diffInventories(base.inventory, head.inventory);
  if (policy) diff.policy = evaluatePolicy(diff, policy);
  assertValidCapabilityDiff(diff);

  fs.writeFileSync(path.join(outputDir, "capability-diff.json"), `${JSON.stringify(diff, null, 2)}\n`, "utf8");
  const manifest: CompareManifest = {
    baseDir: basePath,
    headDir: headPath,
    baseInventory: "base/inventory.json",
    headInventory: "head/inventory.json",
    diff: "capability-diff.json",
    producerVersion: base.inventory.analyzer.producerVersion,
    recognitionVersion: base.inventory.analyzer.recognitionVersion,
    status: diff.status,
  };
  if (options.writeMarkdown) {
    fs.writeFileSync(path.join(outputDir, "capability-diff.md"), renderCapabilityDiff(diff), "utf8");
    manifest.markdown = "capability-diff.md";
  }
  fs.writeFileSync(path.join(outputDir, "compare.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { diff, manifest, outputDir };
}
