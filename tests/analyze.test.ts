import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRepository, inventorySchemaErrors } from "../src/index.ts";
import { runCli } from "../src/cli.ts";
import { AnalyzerAbortError } from "../src/types.ts";
import {
  analyzeFixture,
  expectedDir,
  fixturePath,
  makeTempDir,
  parseDotIds,
  readExpectedInventory,
  snapshotTree,
} from "./helpers.ts";

const graphvizAvailable = spawnSync("dot", ["-V"], { stdio: "ignore" }).status === 0;

describe("Harness Boundary Mapper", () => {
  it("inventories all five categories on the static agent fixture", () => {
    const { inventory } = analyzeFixture("static-agent");
    expect(inventory.entryPoints.length).toBeGreaterThan(0);
    expect(inventory.toolRegistrations.some((finding) => finding.fields.name?.value === "search")).toBe(true);
    expect(inventory.stateAccesses.some((finding) => finding.fields.key?.value === "config.json")).toBe(true);
    expect(inventory.networkCalls.some((finding) => finding.fields.url?.value === "https://api.example.com/v1/search")).toBe(true);
    expect(inventory.networkCalls.some((finding) => finding.fields.method?.value === "POST")).toBe(true);
    expect(inventory.permissionChecks.some((finding) => finding.fields.subject?.value === "tools.search")).toBe(true);
    expect(inventorySchemaErrors(inventory)).toEqual([]);
  });

  it("contrasts gated order lookup with ungated refund side effects", () => {
    const { inventory } = analyzeFixture("customer-ops-agent");
    expect(inventory.status).toBe("incomplete");
    expect(inventory.toolRegistrations.map((finding) => finding.fields.name?.value)).toEqual(["lookup_order", "issue_refund"]);

    const refund = inventory.graph.nodes.find((node) => node.label === "https://payments.example.com/v1/refunds");
    const auditLog = inventory.graph.nodes.find((node) => node.label === "refund-audit.log");
    const gatedTargets = new Set(
      inventory.graph.edges.filter((edge) => edge.kind === "permission-gating").map((edge) => edge.to),
    );
    expect(refund).toBeDefined();
    expect(auditLog).toBeDefined();
    expect(gatedTargets.has(refund!.id)).toBe(false);
    expect(gatedTargets.has(auditLog!.id)).toBe(false);
    expect(inventory.graph.edges.filter((edge) => edge.kind === "permission-gating")).toHaveLength(2);
    expect(inventory.capabilities).toHaveLength(5);
    expect(inventory.capabilities.filter((capability) => capability.toolName === "issue_refund")).toHaveLength(3);
    expect(inventory.capabilities.filter((capability) => capability.toolName === "lookup_order")).toHaveLength(2);
    expect(inventory.capabilities.find((capability) => capability.toolName === "lookup_order")?.permission).toMatchObject({
      presence: "observed",
      enforcement: "not_established",
    });
    expect(inventory.graph.edges.filter((edge) => edge.kind === "reaches")).toHaveLength(5);
    expect(inventory.unknowns.some((item) => item.reason === "dynamic_url")).toBe(true);
  });

  it("resolves JSONC extended tsconfig path aliases in coverage and graph", () => {
    const { inventory } = analyzeFixture("config-agent");
    expect(inventory.status).toBe("complete");
    expect(inventory.coverage.analyzed).toContain("src/agent.ts");
    expect(inventory.networkCalls.some((finding) => finding.fields.url?.value === "https://config.example.com/ready")).toBe(true);
    expect(inventory.graph.edges.some((edge) => {
      const from = inventory.graph.nodes.find((node) => node.id === edge.from);
      const to = inventory.graph.nodes.find((node) => node.id === edge.to);
      return edge.label === "import" && from?.label === "src/index.ts" && to?.label === "src/agent.ts";
    })).toBe(true);
  });

  it("recognizes bound process execution and Axios instances without name-matched false positives", () => {
    const { inventory } = analyzeFixture("process-agent");
    expect(inventory.processExecutions).toHaveLength(8);
    expect(inventory.processExecutions.some((finding) => finding.kind === "exec" && finding.fields.command?.value === "git status")).toBe(true);
    expect(inventory.processExecutions.some((finding) => finding.kind === "execa")).toBe(true);
    expect(inventory.processExecutions.some((finding) => finding.fields.command?.value === "git diff")).toBe(true);
    expect(inventory.processExecutions.some((finding) => finding.fields.command?.value === "not-a-process-effect")).toBe(false);
    expect(inventory.processExecutions.some((finding) => finding.status === "unknown" && finding.fields.command?.reason === "dynamic_command")).toBe(true);
    expect(inventory.networkCalls.some((finding) => finding.fields.url?.value === "https://payments.example.com/refunds")).toBe(true);
    expect(inventory.networkCalls.some((finding) => finding.fields.url?.reason === "dynamic_url")).toBe(true);
    expect(inventory.networkCalls.some((finding) => finding.fields.url?.value === "not-a-network-effect")).toBe(false);
    expect(inventory.stateAccesses.some((finding) => finding.fields.key?.value === "local.txt")).toBe(true);
    expect(inventory.coverage.unresolved.some((item) => item.path.includes("axios"))).toBe(false);
    expect(inventory.graph.nodes.filter((node) => node.kind === "process")).toHaveLength(8);
    expect(inventorySchemaErrors(inventory)).toEqual([]);
  });

  it("traces MCP handlers across reexports and cycles while preserving ambiguity", () => {
    const { inventory } = analyzeFixture("mcp-agent");
    expect(inventory.capabilities).toHaveLength(6);
    const refund = inventory.capabilities.filter((capability) => capability.toolName === "issue_refund");
    expect(refund.map((capability) => capability.effectCategory).sort()).toEqual(["networkCall", "processExecution"]);
    expect(refund.every((capability) => capability.witness.includes("src/handlers.ts#requestRefund"))).toBe(true);
    const namespace = inventory.capabilities.filter((capability) => capability.toolName === "namespace_chain");
    expect(namespace).toHaveLength(2);
    expect(namespace.every((capability) => capability.witness.includes("src/handlers.ts#requestRefund"))).toBe(true);
    expect(inventory.capabilities.some((capability) => capability.toolName === "lookup_order")).toBe(true);
    expect(inventory.capabilities.some((capability) => capability.toolName === "duplicate")).toBe(false);
    const uncalled = inventory.networkCalls.find((finding) => finding.fields.url?.value === "https://uncalled.example.com/effect");
    expect(uncalled).toBeDefined();
    expect(inventory.capabilities.some((capability) => capability.effectFindingId === uncalled?.id)).toBe(false);
    expect(inventory.capabilities.find((capability) => capability.toolName === "partial_tool")?.traceStatus).toBe("partial");
    expect(inventory.unknowns.filter((item) => item.reason === "ambiguous_tool_registration")).toHaveLength(2);
    expect(inventory.unknowns.some((item) => item.reason === "unresolved_handler")).toBe(true);
    expect(inventorySchemaErrors(inventory)).toEqual([]);
  });

  it("marks dynamic mixed-agent behavior unknown and incomplete", () => {
    const { inventory } = analyzeFixture("mixed-agent");
    expect(inventory.status).toBe("incomplete");
    expect(inventory.unknowns.some((item) => item.reason === "dynamic_tool_name")).toBe(true);
    expect(inventory.unknowns.some((item) => item.reason === "dynamic_url")).toBe(true);
    expect(inventory.unknowns.some((item) => item.reason === "dynamic_state_key")).toBe(true);
    expect(inventory.unknowns.some((item) => item.reason === "dynamic_module_specifier")).toBe(true);
    expect(inventory.unknowns.some((item) => item.reason === "unresolved_import")).toBe(true);
    expect(inventory.unknowns.some((item) => item.reason === "parse_diagnostic")).toBe(true);
    expect(inventory.unknowns.some((item) => item.reason === "unsupported_syntax")).toBe(true);
    expect(inventory.unknowns.some((item) => item.reason === "dynamic_permission_subject")).toBe(true);
    const network = inventory.networkCalls.find((finding) => finding.kind === "fetch");
    expect(network?.fields.method?.value).toBe("GET");
    expect(network?.fields.url?.status).toBe("unknown");
  });

  it("aborts when the target project cannot be loaded", () => {
    expect(() =>
      analyzeRepository({
        targetPath: fixturePath("unloadable-agent"),
        outputDir: makeTempDir("hbm-unloadable-"),
      }),
    ).toThrow(AnalyzerAbortError);

    expect(() =>
      analyzeRepository({
        targetPath: path.join(fixturePath("unloadable-agent"), "missing"),
        outputDir: makeTempDir("hbm-missing-"),
      }),
    ).toThrow(AnalyzerAbortError);
  });

  it("validates output against the JSON Schema and source evidence spans", () => {
    const { inventory } = analyzeFixture("static-agent");
    expect(inventorySchemaErrors(inventory)).toEqual([]);
    const source = fs.readFileSync(path.join(fixturePath("static-agent"), "src/agent.ts"), "utf8");
    const network = inventory.networkCalls.find((finding) => finding.location.path === "src/agent.ts");
    expect(network).toBeDefined();
    if (!network) return;
    expect(source.slice(network.location.start, network.location.end)).toContain("fetch");
    expect(network.evidence).toContain("fetch");
  });

  it("emits graph edges only when evidence rules match", () => {
    const { inventory } = analyzeFixture("static-agent");
    expect(inventory.graph.edges.some((edge) => edge.kind === "start")).toBe(true);
    expect(inventory.graph.edges.some((edge) => edge.kind === "registers")).toBe(true);
    expect(inventory.graph.edges.some((edge) => edge.kind === "resource-access")).toBe(true);
    expect(inventory.graph.edges.some((edge) => edge.kind === "permission-gating")).toBe(true);
    expect(inventory.graph.nodes.some((node) => node.kind === "tool")).toBe(true);
  });

  it("emits DOT with the same node and edge ids as JSON", () => {
    const first = analyzeFixture("static-agent");
    const second = analyzeFixture("static-agent");
    const dot = fs.readFileSync(first.dotPath, "utf8");
    const parsed = parseDotIds(dot);
    expect(parsed.nodes.sort()).toEqual(first.inventory.graph.nodes.map((node) => node.id).sort());
    expect(parsed.edges.map((edge) => `${edge.from}->${edge.to}`).sort()).toEqual(
      first.inventory.graph.edges.map((edge) => `${edge.from}->${edge.to}`).sort(),
    );
    expect(fs.readFileSync(first.dotPath, "utf8")).toBe(fs.readFileSync(second.dotPath, "utf8"));
    expect(JSON.stringify(first.inventory)).toBe(JSON.stringify(second.inventory));
  });

  it.skipIf(!graphvizAvailable)("renders a diagram when Graphviz is available", () => {
    const previous = process.env.HARNESS_BOUNDARY_RENDERER;
    delete process.env.HARNESS_BOUNDARY_RENDERER;
    const result = analyzeFixture("static-agent");
    if (previous) process.env.HARNESS_BOUNDARY_RENDERER = previous;
    expect(result.renderedPath).toBeDefined();
    if (!result.renderedPath) return;
    expect(fs.statSync(result.renderedPath).size).toBeGreaterThan(0);
  });

  it("still writes JSON and DOT when the renderer is absent", () => {
    const previous = process.env.HARNESS_BOUNDARY_RENDERER;
    process.env.HARNESS_BOUNDARY_RENDERER = "absent";
    const result = analyzeFixture("static-agent");
    if (previous) process.env.HARNESS_BOUNDARY_RENDERER = previous;
    else delete process.env.HARNESS_BOUNDARY_RENDERER;
    expect(fs.existsSync(result.jsonPath)).toBe(true);
    expect(fs.existsSync(result.dotPath)).toBe(true);
    expect(result.renderedPath).toBeUndefined();
    expect(result.inventory.status).toBe("complete");
    expect(result.inventory.diagnostics.some((item) => item.code === "renderer_absent")).toBe(true);
  });

  it("supports CLI rendering opt-out and allowed incomplete analysis", () => {
    const staticOutput = makeTempDir("hbm-cli-no-svg-");
    expect(runCli(["--target", fixturePath("static-agent"), "--out", staticOutput, "--no-svg"])).toBe(0);
    expect(fs.existsSync(path.join(staticOutput, "graph.svg"))).toBe(false);
    const staticInventory = JSON.parse(fs.readFileSync(path.join(staticOutput, "inventory.json"), "utf8"));
    expect(staticInventory.diagnostics.some((item) => item.code === "renderer_absent")).toBe(false);

    const customerOutput = makeTempDir("hbm-cli-allow-incomplete-");
    expect(runCli(["--target", fixturePath("customer-ops-agent"), "--out", customerOutput, "--no-svg", "--allow-incomplete"])).toBe(0);
    const customerInventory = JSON.parse(fs.readFileSync(path.join(customerOutput, "inventory.json"), "utf8"));
    expect(customerInventory.status).toBe("incomplete");
  });

  it("does not execute the target agent runtime", () => {
    const sentinel = path.join(fixturePath("no-exec-agent"), "EXECUTED");
    if (fs.existsSync(sentinel)) fs.unlinkSync(sentinel);
    analyzeFixture("no-exec-agent");
    expect(fs.existsSync(sentinel)).toBe(false);
  });

  it("does not mutate the analyzed repository", () => {
    const target = fixturePath("static-agent");
    const before = snapshotTree(target);
    analyzeFixture("static-agent");
    const after = snapshotTree(target);
    expect(after).toEqual(before);
  });

  it("rejects output inside the analyzed repository without mutating it", () => {
    const target = fixturePath("static-agent");
    const before = snapshotTree(target);
    for (const outputDir of [target, path.join(target, "hbm-out")]) {
      let error: unknown;
      try {
        analyzeRepository({ targetPath: target, outputDir });
      } catch (caught) {
        error = caught;
      }
      expect(error).toMatchObject({
        name: "AnalyzerAbortError",
        code: "output_inside_target",
      });
    }
    expect(snapshotTree(target)).toEqual(before);
  });

  it("records excluded node_modules files in coverage instead of analyzing them", () => {
    const { inventory } = analyzeFixture("coverage-agent");
    expect(inventory.status).toBe("complete");
    expect(inventory.coverage.analyzed.includes("src/index.ts")).toBe(true);
    expect(inventory.coverage.analyzed.some((file) => file.includes("node_modules"))).toBe(false);
    expect(inventory.coverage.excluded.some((item) => item.path === "node_modules")).toBe(true);
    expect(inventory.diagnostics.some((item) => item.code === "coverage_skipped" && item.path === "node_modules")).toBe(true);
    expect(inventory.networkCalls.some((finding) => finding.fields.url?.value === "https://hidden.example/should-not-appear")).toBe(false);
  });

  it("excludes worktrees and Next.js output even when imported or explicitly rooted", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hbm-exclusions-"));
    try {
      fs.cpSync(fixturePath("coverage-agent"), tempRoot, { recursive: true });
      const hiddenFiles = [
        ".worktrees/copy/hidden.ts",
        ".next/server/hidden.ts",
        "src/nested/.worktrees/copy/hidden.ts",
        "src/nested/.next/server/hidden.ts",
      ];
      for (const [index, relative] of hiddenFiles.entries()) {
        const absolute = path.join(tempRoot, relative);
        fs.mkdirSync(path.dirname(absolute), { recursive: true });
        fs.writeFileSync(absolute, `fetch("https://hidden.example/${index}");\n`);
      }
      fs.appendFileSync(
        path.join(tempRoot, "src/index.ts"),
        '\nimport "../.worktrees/copy/hidden";\nimport "../.next/server/hidden";\nimport "./nested/.worktrees/copy/hidden";\nimport "./nested/.next/server/hidden";\n',
      );
      const { inventory } = analyzeRepository({
        targetPath: tempRoot,
        outputDir: makeTempDir("hbm-exclusions-out-"),
        roots: hiddenFiles.slice(0, 2),
      });
      expect(inventory.status).toBe("incomplete");
      expect(inventory.diagnostics.some((item) => item.code === "explicit_root_excluded")).toBe(true);
      expect(
        inventory.coverage.analyzed.some((file) => {
          const segments = file.split("/");
          return segments.includes(".worktrees") || segments.includes(".next");
        }),
      ).toBe(false);
      expect(inventory.networkCalls.some((finding) => finding.fields.url?.value?.includes("hidden.example"))).toBe(false);
      for (const directory of [".worktrees", ".next", "src/nested/.worktrees", "src/nested/.next"]) {
        expect(inventory.coverage.excluded.some((item) => item.path === directory)).toBe(true);
      }
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("does not treat matrix negative examples as positive findings", () => {
    const { inventory } = analyzeFixture("negative-agent");
    expect(inventory.entryPoints.some((finding) => finding.location.path.endsWith(".test.ts"))).toBe(false);
    expect(inventory.networkCalls).toEqual([]);
    expect(inventory.stateAccesses).toEqual([]);
    expect(inventory.permissionChecks).toEqual([]);
    expect(inventory.toolRegistrations).toEqual([]);
  });

  it("records an unreadable source file instead of dropping it", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hbm-unreadable-"));
    fs.cpSync(fixturePath("coverage-agent"), tempRoot, { recursive: true });
    const secret = path.join(tempRoot, "src", "secret.ts");
    fs.writeFileSync(secret, "export const secret = fetch('https://secret.example');\n");
    fs.chmodSync(secret, 0);
    try {
      const outputDir = makeTempDir("hbm-unreadable-out-");
      const { inventory } = analyzeRepository({ targetPath: tempRoot, outputDir });
      expect(
        inventory.unknowns.some((item) => item.reason === "file_unreadable") ||
          inventory.coverage.unresolved.some((item) => item.reason === "file_unreadable") ||
          inventory.diagnostics.some((item) => item.code === "file_unreadable"),
      ).toBe(true);
    } finally {
      fs.chmodSync(secret, 0o644);
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("matches checked-in expected inventories", () => {
    for (const name of ["static-agent", "customer-ops-agent", "mixed-agent", "negative-agent", "coverage-agent"]) {
      expect(fs.existsSync(expectedDir(name))).toBe(true);
      const { inventory } = analyzeFixture(name);
      expect({
        ...inventory,
        diagnostics: inventory.diagnostics.filter((item) => item.code !== "renderer_absent"),
      }).toEqual(readExpectedInventory(name));
    }
  });
});
