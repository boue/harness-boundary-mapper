import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hbm-package-"));
const packDir = path.join(tempRoot, "pack");
const consumerDir = path.join(tempRoot, "consumer");
const outputDir = path.join(tempRoot, "output");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed (${result.status})\n${result.stdout ?? ""}${result.stderr ?? ""}`,
    );
  }
  return result;
}

try {
  fs.mkdirSync(packDir);
  fs.mkdirSync(consumerDir);
  fs.writeFileSync(
    path.join(consumerDir, "package.json"),
    `${JSON.stringify({ private: true, type: "module" }, null, 2)}\n`,
  );

  const packed = run(npm, ["pack", "--json", "--pack-destination", packDir], {
    cwd: packageRoot,
  });
  const [{ filename }] = JSON.parse(packed.stdout);
  run(npm, ["install", "--no-audit", "--no-fund", path.join(packDir, filename)], {
    cwd: consumerDir,
  });

  const executable = path.join(
    consumerDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "harness-boundary-mapper.cmd" : "harness-boundary-mapper",
  );
  const analyzed = run(
    executable,
    ["--target", path.join(packageRoot, "fixtures", "static-agent"), "--out", outputDir, "--no-svg"],
    {
      cwd: consumerDir,
      env: { ...process.env, HARNESS_BOUNDARY_RENDERER: "absent" },
    },
  );
  if (analyzed.stdout.trim() !== "complete") {
    throw new Error(`Unexpected CLI output: ${analyzed.stdout}`);
  }

  const inventory = JSON.parse(fs.readFileSync(path.join(outputDir, "inventory.json"), "utf8"));
  if (inventory.schemaVersion !== "2.0.0" || inventory.analyzer?.recognitionVersion !== "ts-core-v1" || inventory.status !== "complete") {
    throw new Error("Packed CLI produced an invalid inventory header");
  }
  if (!fs.existsSync(path.join(outputDir, "graph.dot"))) {
    throw new Error("Packed CLI did not emit graph.dot");
  }
  const skillPath = path.join(consumerDir, "node_modules", "@boue", "harness-boundary-mapper", "skills", "harness-boundary-mapper", "SKILL.md");
  if (!fs.existsSync(skillPath)) {
    throw new Error("Packed package did not include the agent skill");
  }
  if (fs.existsSync(path.join(outputDir, "graph.svg"))) {
    throw new Error("Packed CLI emitted SVG despite --no-svg");
  }

  const hbmExecutable = path.join(
    consumerDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "hbm.cmd" : "hbm",
  );
  const diffPath = path.join(tempRoot, "capability-diff.json");
  const policyPath = path.join(tempRoot, "policy.json");
  fs.writeFileSync(policyPath, JSON.stringify({ version: "1.0.0", rules: [] }));
  run(hbmExecutable, ["diff", "--base", path.join(outputDir, "inventory.json"), "--head", path.join(outputDir, "inventory.json"), "--out", diffPath, "--policy", policyPath], {
    cwd: consumerDir,
  });
  const diff = JSON.parse(fs.readFileSync(diffPath, "utf8"));
  if (diff.status !== "complete" || diff.policy?.status !== "passed") {
    throw new Error("Packed hbm diff alias produced an invalid comparison");
  }

  const compareDir = path.join(tempRoot, "compare");
  const compared = run(hbmExecutable, [
    "compare",
    "--base-dir",
    path.join(packageRoot, "fixtures", "static-agent"),
    "--head-dir",
    path.join(packageRoot, "fixtures", "static-agent"),
    "--out",
    compareDir,
    "--no-svg",
    "--policy",
    policyPath,
  ], { cwd: consumerDir, env: { ...process.env, HARNESS_BOUNDARY_RENDERER: "absent" } });
  if (compared.stdout.trim() !== "complete") {
    throw new Error(`Unexpected compare output: ${compared.stdout}`);
  }
  const compareManifest = JSON.parse(fs.readFileSync(path.join(compareDir, "compare.json"), "utf8"));
  const compareDiff = JSON.parse(fs.readFileSync(path.join(compareDir, "capability-diff.json"), "utf8"));
  if (compareManifest.status !== "complete" || compareDiff.changes.length !== 0 || compareDiff.policy?.status !== "passed") {
    throw new Error("Packed hbm compare produced an invalid session");
  }

  run(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { createRequire } from "node:module";
import { analyzeRepository, compareRepositories, diffInventories, SCHEMA_VERSION } from "@boue/harness-boundary-mapper";
const require = createRequire(process.cwd() + "/package.json");
const schema = require("@boue/harness-boundary-mapper/schema/inventory.schema.json");
const diffSchema = require("@boue/harness-boundary-mapper/schema/capability-diff.schema.json");
const policySchema = require("@boue/harness-boundary-mapper/schema/policy.schema.json");
if (typeof analyzeRepository !== "function" || typeof compareRepositories !== "function" || typeof diffInventories !== "function" || SCHEMA_VERSION !== "2.0.0" || !schema.$id.includes("boue/harness-boundary-mapper") || !diffSchema.$id.includes("boue/harness-boundary-mapper") || !policySchema.$id.includes("boue/harness-boundary-mapper")) {
  throw new Error("Package exports failed smoke verification");
}`,
    ],
    { cwd: consumerDir },
  );

  process.stdout.write("Packed CLI, library exports, schema export, and output artifacts passed.\n");
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
