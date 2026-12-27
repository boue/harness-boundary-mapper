#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeRepository } from "./analyze.js";
import { compareRepositories } from "./compare.js";
import { assertValidCapabilityDiff, diffInventories, renderCapabilityDiff, type CapabilityDiff } from "./diff.js";
import { evaluatePolicy, loadPolicyFile } from "./policy.js";
import { HOSTS_CENSUS_USAGE, HOSTS_DIFF_USAGE, runHostsCommand } from "./hosts/cli.js";
import { AnalyzerAbortError, PRODUCER_VERSION, type Inventory } from "./types.js";

interface CliOptions {
  targetPath?: string;
  outputDir?: string;
  roots: string[];
  renderSvg: boolean;
  allowIncomplete: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { roots: [], renderSvg: true, allowIncomplete: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = argv[index + 1];
    if ((token === "--target" || token === "-t") && next) {
      options.targetPath = next;
      index += 1;
      continue;
    }
    if ((token === "--out" || token === "-o") && next) {
      options.outputDir = next;
      index += 1;
      continue;
    }
    if (token === "--no-svg") {
      options.renderSvg = false;
      continue;
    }
    if (token === "--allow-incomplete") {
      options.allowIncomplete = true;
      continue;
    }
    if (token === "--root" && next) {
      options.roots.push(next);
      index += 1;
    }
  }
  return options;
}

interface DiffCliOptions {
  base?: string;
  head?: string;
  output?: string;
  format: "json" | "markdown";
  invalidFormat?: string;
  policy?: string;
  allowIncomplete: boolean;
  failOnChange: boolean;
}

function parseDiffArgs(argv: string[]): DiffCliOptions {
  const options: DiffCliOptions = { format: "json", allowIncomplete: false, failOnChange: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = argv[index + 1];
    if (token === "--base" && next) {
      options.base = next;
      index += 1;
    } else if (token === "--head" && next) {
      options.head = next;
      index += 1;
    } else if ((token === "--out" || token === "-o") && next) {
      options.output = next;
      index += 1;
    } else if (token === "--format" && next) {
      if (next === "json" || next === "markdown") options.format = next;
      else options.invalidFormat = next;
      index += 1;
    } else if (token === "--policy" && next) {
      options.policy = next;
      index += 1;
    } else if (token === "--allow-incomplete") {
      options.allowIncomplete = true;
    } else if (token === "--fail-on-change") {
      options.failOnChange = true;
    }
  }
  return options;
}

interface CompareCliOptions {
  baseDir?: string;
  headDir?: string;
  outputDir?: string;
  roots: string[];
  renderSvg: boolean;
  format: "json" | "markdown";
  invalidFormat?: string;
  policy?: string;
  allowIncomplete: boolean;
  failOnChange: boolean;
  unknown: string[];
}

function parseCompareArgs(argv: string[]): CompareCliOptions {
  const options: CompareCliOptions = {
    roots: [],
    renderSvg: true,
    format: "json",
    allowIncomplete: false,
    failOnChange: false,
    unknown: [],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = argv[index + 1];
    if (token === "--base-dir" && next) {
      options.baseDir = next;
      index += 1;
    } else if (token === "--head-dir" && next) {
      options.headDir = next;
      index += 1;
    } else if ((token === "--out" || token === "-o") && next) {
      options.outputDir = next;
      index += 1;
    } else if (token === "--root" && next) {
      options.roots.push(next);
      index += 1;
    } else if (token === "--no-svg") {
      options.renderSvg = false;
    } else if (token === "--allow-incomplete") {
      options.allowIncomplete = true;
    } else if (token === "--fail-on-change") {
      options.failOnChange = true;
    } else if (token === "--policy" && next) {
      options.policy = next;
      index += 1;
    } else if (token === "--format" && next) {
      if (next === "json" || next === "markdown") options.format = next;
      else options.invalidFormat = next;
      index += 1;
    } else options.unknown.push(token);
  }
  return options;
}

function readInventory(filePath: string): Inventory {
  return JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8")) as Inventory;
}

function diffExitCode(diff: CapabilityDiff, options: { allowIncomplete: boolean; failOnChange: boolean }): number {
  if (diff.policy?.status === "failed") return 1;
  if (options.failOnChange && diff.changes.length > 0) return 1;
  if (diff.status === "incomplete" && !options.allowIncomplete) return 2;
  return 0;
}

function failCli(error: unknown): number {
  if (error instanceof AnalyzerAbortError) {
    process.stderr.write(`${error.code}: ${error.message}\n`);
    return 1;
  }
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  return 1;
}

function runDiffCli(argv: string[]): number {
  const options = parseDiffArgs(argv);
  if (!options.base || !options.head || options.invalidFormat) {
    printUsage();
    return 1;
  }
  try {
    const diff = diffInventories(readInventory(options.base), readInventory(options.head));
    if (options.policy) diff.policy = evaluatePolicy(diff, loadPolicyFile(options.policy));
    assertValidCapabilityDiff(diff);
    const rendered = options.format === "markdown" ? renderCapabilityDiff(diff) : `${JSON.stringify(diff, null, 2)}\n`;
    if (options.output) fs.writeFileSync(path.resolve(options.output), rendered, "utf8");
    else process.stdout.write(rendered);
    return diffExitCode(diff, options);
  } catch (error) {
    return failCli(error);
  }
}

function runCompareCli(argv: string[]): number {
  const options = parseCompareArgs(argv);
  if (!options.baseDir || !options.headDir || !options.outputDir || options.invalidFormat || options.unknown.length > 0) {
    printUsage();
    return 1;
  }
  try {
    const result = compareRepositories({
      basePath: options.baseDir,
      headPath: options.headDir,
      outputDir: options.outputDir,
      roots: options.roots,
      renderSvg: options.renderSvg,
      policyPath: options.policy,
      writeMarkdown: options.format === "markdown",
    });
    process.stdout.write(`${result.diff.status}\n`);
    return diffExitCode(result.diff, options);
  } catch (error) {
    return failCli(error);
  }
}

function usageText(): string {
  return "Usage: harness-boundary-mapper --target <repo> --out <dir> [--root <path>] [--no-svg] [--allow-incomplete]\n" +
    "       harness-boundary-mapper diff --base <inventory.json> --head <inventory.json> [--format json|markdown] [--out <file>] [--allow-incomplete] [--fail-on-change] [--policy <file>]\n" +
    "       harness-boundary-mapper compare --base-dir <repo> --head-dir <repo> --out <dir> [--root <path>] [--no-svg] [--format json|markdown] [--allow-incomplete] [--fail-on-change] [--policy <file>]\n" +
    `       ${HOSTS_CENSUS_USAGE}\n` +
    `       ${HOSTS_DIFF_USAGE}\n` +
    "       harness-boundary-mapper --help | --version\n";
}

function printUsage(): void {
  process.stderr.write(usageText());
}

/**
 * Runs the read-only analyzer CLI.
 */
export function runCli(argv: string[]): number {
  if (argv[0] === "hosts") return runHostsCommand(argv.slice(1));
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(usageText());
    return 0;
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    process.stdout.write(`${PRODUCER_VERSION}\n`);
    return 0;
  }
  if (argv[0] === "diff") return runDiffCli(argv.slice(1));
  if (argv[0] === "compare") return runCompareCli(argv.slice(1));
  const options = parseArgs(argv);
  if (!options.targetPath || !options.outputDir) {
    printUsage();
    return 1;
  }

  try {
    const result = analyzeRepository({
      targetPath: path.resolve(options.targetPath),
      outputDir: path.resolve(options.outputDir),
      roots: options.roots,
      renderSvg: options.renderSvg,
    });
    process.stdout.write(`${result.inventory.status}\n`);
    if (result.inventory.status === "incomplete" && !options.allowIncomplete) return 2;
    return 0;
  } catch (error) {
    return failCli(error);
  }
}

const invokedDirectly =
  process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  process.exit(runCli(process.argv.slice(2)));
}
