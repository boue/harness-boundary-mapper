import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeRepository } from "../src/index.ts";
import type { Inventory } from "../src/types.ts";

export const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function fixturePath(name: string): string {
  return path.join(packageRoot, "fixtures", name);
}

export function expectedDir(name: string): string {
  return path.join(packageRoot, "fixtures", name, "expected");
}

export function readExpectedInventory(name: string): unknown {
  const directory = expectedDir(name);
  const header = readJson(path.join(directory, "header.json")) as Record<string, unknown>;
  return {
    ...header,
    entryPoints: readJson(path.join(directory, "entryPoints.json")),
    toolRegistrations: readJson(path.join(directory, "toolRegistrations.json")),
    stateAccesses: readJson(path.join(directory, "stateAccesses.json")),
    networkCalls: readJson(path.join(directory, "networkCalls.json")),
    processExecutions: readJson(path.join(directory, "processExecutions.json")),
    capabilities: readJson(path.join(directory, "capabilities.json")),
    permissionChecks: readJson(path.join(directory, "permissionChecks.json")),
    unknowns: readJson(path.join(directory, "unknowns.json")),
    diagnostics: readJson(path.join(directory, "diagnostics.json")),
    graph: {
      nodes: readJson(path.join(directory, "graph.nodes.json")),
      edges: readJson(path.join(directory, "graph.edges.json")),
    },
  };
}

export function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function analyzeFixture(name: string, outputDir = makeTempDir("hbm-out-")): { inventory: Inventory; outputDir: string; jsonPath: string; dotPath: string; renderedPath?: string } {
  const result = analyzeRepository({
    targetPath: fixturePath(name),
    outputDir,
  });
  return { ...result, outputDir };
}

export function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function snapshotTree(root: string): Record<string, { hash: string; mtimeMs: number }> {
  const snapshot: Record<string, { hash: string; mtimeMs: number }> = {};

  function walk(directory: string): void {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
        continue;
      }
      if (!entry.isFile()) continue;
      const relative = path.relative(root, absolute).split(path.sep).join("/");
      const hash = createHash("sha256").update(fs.readFileSync(absolute)).digest("hex");
      snapshot[relative] = { hash, mtimeMs: fs.statSync(absolute).mtimeMs };
    }
  }

  walk(root);
  return snapshot;
}

export function parseDotIds(dot: string): { nodes: string[]; edges: Array<{ from: string; to: string }> } {
  const nodes = [...dot.matchAll(/^\s*"([^"]+)"\s+\[/gm)].map((match) => match[1]);
  const edges = [...dot.matchAll(/^\s*"([^"]+)"\s+->\s+"([^"]+)"/gm)].map((match) => ({
    from: match[1],
    to: match[2],
  }));
  return { nodes, edges };
}
