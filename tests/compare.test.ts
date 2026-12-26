import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compareRepositories } from "../src/compare.ts";
import { runCli } from "../src/cli.ts";
import { fixturePath, makeTempDir, packageRoot, readJson, snapshotTree } from "./helpers.ts";

describe("compare", () => {
  it("writes both inventories and an empty diff for the same tree", () => {
    const target = fixturePath("static-agent");
    const outputDir = makeTempDir("hbm-compare-same-");
    const before = snapshotTree(target);
    const result = compareRepositories({
      basePath: target,
      headPath: target,
      outputDir,
      renderSvg: false,
    });

    expect(result.diff.status).toBe("complete");
    expect(result.diff.changes).toEqual([]);
    expect(result.manifest.status).toBe("complete");
    expect(fs.existsSync(path.join(outputDir, "base", "inventory.json"))).toBe(true);
    expect(fs.existsSync(path.join(outputDir, "head", "inventory.json"))).toBe(true);
    expect(fs.existsSync(path.join(outputDir, "base", "graph.dot"))).toBe(true);
    expect(fs.existsSync(path.join(outputDir, "graph.svg"))).toBe(false);
    expect(fs.existsSync(path.join(outputDir, "base", "graph.svg"))).toBe(false);
    expect(readJson(path.join(outputDir, "compare.json"))).toMatchObject({
      baseInventory: "base/inventory.json",
      headInventory: "head/inventory.json",
      diff: "capability-diff.json",
      recognitionVersion: "ts-core-v1",
      status: "complete",
    });
    expect(snapshotTree(target)).toEqual(before);
  });

  it("keeps an incomplete capability diff and applies one root list to both sides", () => {
    const outputDir = makeTempDir("hbm-compare-change-");
    expect(runCli([
      "compare",
      "--base-dir",
      fixturePath("static-agent"),
      "--head-dir",
      fixturePath("customer-ops-agent"),
      "--out",
      outputDir,
      "--no-svg",
      "--root",
      "missing-root.ts",
    ])).toBe(2);

    const diff = readJson(path.join(outputDir, "capability-diff.json")) as { status: string; changes: unknown[] };
    const manifest = readJson(path.join(outputDir, "compare.json")) as { status: string };
    expect(diff.status).toBe("incomplete");
    expect(diff.changes.length).toBeGreaterThan(0);
    expect(manifest.status).toBe("incomplete");
    for (const side of ["base", "head"] as const) {
      const inventory = readJson(path.join(outputDir, side, "inventory.json")) as {
        status: string;
        coverage: { unresolved: Array<{ reason: string }> };
      };
      expect(inventory.status).toBe("incomplete");
      expect(inventory.coverage.unresolved.some((item) => item.reason === "root_missing")).toBe(true);
    }
  });

  it("writes markdown and fails closed on policy and semantic changes", () => {
    const changed = makeTempDir("hbm-compare-md-");
    expect(runCli([
      "compare",
      "--base-dir",
      fixturePath("static-agent"),
      "--head-dir",
      fixturePath("customer-ops-agent"),
      "--out",
      changed,
      "--no-svg",
      "--format",
      "markdown",
      "--allow-incomplete",
      "--fail-on-change",
    ])).toBe(1);
    expect(fs.readFileSync(path.join(changed, "capability-diff.md"), "utf8")).toContain("# Capability diff");
    expect(readJson(path.join(changed, "compare.json"))).toMatchObject({ markdown: "capability-diff.md" });

    const policy = makeTempDir("hbm-compare-policy-");
    expect(runCli([
      "compare",
      "--base-dir",
      fixturePath("static-agent"),
      "--head-dir",
      fixturePath("customer-ops-agent"),
      "--out",
      policy,
      "--no-svg",
      "--allow-incomplete",
      "--policy",
      path.join(packageRoot, "docs", "examples", "policy.json"),
    ])).toBe(1);
    const diff = readJson(path.join(policy, "capability-diff.json")) as { policy?: { status: string } };
    expect(diff.policy?.status).toBe("failed");
    expect(fs.existsSync(path.join(policy, "compare.json"))).toBe(true);
  });

  it("rejects unknown flags, nested targets, and output inside either tree before writing a manifest", () => {
    const outputDir = makeTempDir("hbm-compare-reject-");
    expect(runCli([
      "compare",
      "--base-dir",
      fixturePath("static-agent"),
      "--head-dir",
      fixturePath("static-agent"),
      "--out",
      outputDir,
      "--base",
      "inventory.json",
    ])).toBe(1);
    expect(fs.existsSync(path.join(outputDir, "compare.json"))).toBe(false);
    expect(fs.existsSync(path.join(outputDir, "base", "inventory.json"))).toBe(false);

    expect(() => compareRepositories({
      basePath: fixturePath("static-agent"),
      headPath: path.join(fixturePath("static-agent"), "src"),
      outputDir: makeTempDir("hbm-compare-nested-"),
      renderSvg: false,
    })).toThrowError(/separate directories/);

    const target = fixturePath("static-agent");
    const before = snapshotTree(target);
    expect(() => compareRepositories({
      basePath: target,
      headPath: fixturePath("customer-ops-agent"),
      outputDir: path.join(target, "hbm-out"),
      renderSvg: false,
    })).toThrowError(/outside both compared repositories/);
    expect(snapshotTree(target)).toEqual(before);
  });

  it("leaves no manifest when the head tree cannot be analyzed", () => {
    const outputDir = makeTempDir("hbm-compare-abort-");
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(path.join(outputDir, "compare.json"), "{}\n");
    fs.writeFileSync(path.join(outputDir, "capability-diff.json"), "{}\n");
    fs.writeFileSync(path.join(outputDir, "capability-diff.md"), "stale\n");
    expect(runCli([
      "compare",
      "--base-dir",
      fixturePath("static-agent"),
      "--head-dir",
      fixturePath("unloadable-agent"),
      "--out",
      outputDir,
      "--no-svg",
    ])).toBe(1);
    expect(fs.existsSync(path.join(outputDir, "base", "inventory.json"))).toBe(true);
    expect(fs.existsSync(path.join(outputDir, "compare.json"))).toBe(false);
    expect(fs.existsSync(path.join(outputDir, "capability-diff.json"))).toBe(false);
    expect(fs.existsSync(path.join(outputDir, "capability-diff.md"))).toBe(false);
  });

  it("reports an added capability when the output directory contains both trees", () => {
    const outputDir = makeTempDir("hbm-compare-parent-");
    const base = path.join(outputDir, "repo-base");
    const head = path.join(outputDir, "repo-head");
    fs.cpSync(fixturePath("static-agent"), base, { recursive: true });
    fs.cpSync(fixturePath("static-agent"), head, { recursive: true });
    const agentPath = path.join(head, "src", "agent.ts");
    fs.writeFileSync(
      agentPath,
      fs.readFileSync(agentPath, "utf8").replace(
        'fetch("https://api.example.com/v1/search", { method: "POST" });',
        'fetch("https://api.example.com/v1/search", { method: "POST" });\n    fetch("https://api.example.com/v1/extra", { method: "GET" });',
      ),
    );

    expect(runCli([
      "compare",
      "--base-dir",
      base,
      "--head-dir",
      head,
      "--out",
      outputDir,
      "--no-svg",
    ])).toBe(0);

    const diff = readJson(path.join(outputDir, "capability-diff.json")) as {
      status: string;
      changes: Array<{ change: string }>;
    };
    expect(diff.status).toBe("complete");
    expect(diff.changes.some((change) => change.change === "added")).toBe(true);
    expect(fs.existsSync(path.join(base, "inventory.json"))).toBe(false);
    expect(fs.existsSync(path.join(head, "inventory.json"))).toBe(false);
    expect(readJson(path.join(outputDir, "compare.json"))).toMatchObject({ status: "complete" });
  });

  it("rejects a missing directory and an invalid policy before it writes a manifest", () => {
    const missingOut = makeTempDir("hbm-compare-missing-");
    expect(runCli([
      "compare",
      "--base-dir",
      path.join(missingOut, "missing"),
      "--head-dir",
      fixturePath("static-agent"),
      "--out",
      missingOut,
      "--no-svg",
    ])).toBe(1);
    expect(fs.existsSync(path.join(missingOut, "compare.json"))).toBe(false);

    const policyOut = makeTempDir("hbm-compare-bad-policy-");
    fs.writeFileSync(path.join(policyOut, "compare.json"), "{}\n");
    const policyPath = path.join(policyOut, "policy.json");
    fs.writeFileSync(policyPath, "{");
    expect(runCli([
      "compare",
      "--base-dir",
      fixturePath("static-agent"),
      "--head-dir",
      fixturePath("static-agent"),
      "--out",
      policyOut,
      "--no-svg",
      "--policy",
      policyPath,
    ])).toBe(1);
    expect(fs.existsSync(path.join(policyOut, "compare.json"))).toBe(false);
    expect(fs.existsSync(path.join(policyOut, "base", "inventory.json"))).toBe(false);
  });

  it("rejects a write into either tree before it changes that tree", () => {
    const outputDir = makeTempDir("hbm-compare-write-");
    const head = path.join(outputDir, "base");
    fs.cpSync(fixturePath("static-agent"), head, { recursive: true });
    const before = snapshotTree(head);
    expect(runCli([
      "compare",
      "--base-dir",
      fixturePath("static-agent"),
      "--head-dir",
      head,
      "--out",
      outputDir,
      "--no-svg",
    ])).toBe(1);
    expect(snapshotTree(head)).toEqual(before);
    expect(fs.existsSync(path.join(outputDir, "compare.json"))).toBe(false);
    expect(fs.existsSync(path.join(head, "inventory.json"))).toBe(false);

    const parent = makeTempDir("hbm-compare-symlink-");
    const target = path.join(parent, "tree");
    fs.cpSync(fixturePath("static-agent"), target, { recursive: true });
    const inside = path.join(target, "nested-out");
    fs.mkdirSync(inside);
    const linked = path.join(parent, "out-link");
    fs.symlinkSync(inside, linked);
    const linkedBefore = snapshotTree(target);
    expect(runCli([
      "compare",
      "--base-dir",
      target,
      "--head-dir",
      target,
      "--out",
      linked,
      "--no-svg",
    ])).toBe(1);
    expect(snapshotTree(target)).toEqual(linkedBefore);

    const danglingParent = makeTempDir("hbm-compare-dangling-");
    const danglingTarget = path.join(danglingParent, "tree");
    fs.cpSync(fixturePath("static-agent"), danglingTarget, { recursive: true });
    const dangling = path.join(danglingParent, "out-link");
    fs.symlinkSync(path.join(danglingTarget, "missing-out"), dangling);
    const danglingBefore = snapshotTree(danglingTarget);
    expect(runCli([
      "compare",
      "--base-dir",
      danglingTarget,
      "--head-dir",
      danglingTarget,
      "--out",
      dangling,
      "--no-svg",
    ])).toBe(1);
    expect(snapshotTree(danglingTarget)).toEqual(danglingBefore);
    expect(fs.existsSync(path.join(danglingTarget, "missing-out"))).toBe(false);
  });

  it("does not execute the target agent runtime", () => {
    const sentinel = path.join(fixturePath("no-exec-agent"), "EXECUTED");
    if (fs.existsSync(sentinel)) fs.unlinkSync(sentinel);
    compareRepositories({
      basePath: fixturePath("no-exec-agent"),
      headPath: fixturePath("no-exec-agent"),
      outputDir: makeTempDir("hbm-compare-no-exec-"),
      renderSvg: false,
    });
    expect(fs.existsSync(sentinel)).toBe(false);
  });
});
