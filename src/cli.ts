#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeRepository } from "./analyze.js";
import { diffInventories, renderCapabilityDiff } from "./diff.js";
import { AnalyzerAbortError, type Inventory } from "./types.js";

interface CliOptions {
  targetPath?: string;
  outputDir?: string;
  roots: string[];
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { roots: [] };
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
}

function parseDiffArgs(argv: string[]): DiffCliOptions {
  const options: DiffCliOptions = { format: "json" };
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
    }
  }
  return options;
}

function readInventory(filePath: string): Inventory {
  return JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8")) as Inventory;
}

function runDiffCli(argv: string[]): number {
  const options = parseDiffArgs(argv);
  if (!options.base || !options.head || options.invalidFormat) {
    printUsage();
    return 1;
  }
  try {
    const diff = diffInventories(readInventory(options.base), readInventory(options.head));
    const rendered = options.format === "markdown" ? renderCapabilityDiff(diff) : `${JSON.stringify(diff, null, 2)}\n`;
    if (options.output) fs.writeFileSync(path.resolve(options.output), rendered, "utf8");
    else process.stdout.write(rendered);
    return diff.status === "incomplete" ? 2 : 0;
  } catch (error) {
    if (error instanceof AnalyzerAbortError) {
      process.stderr.write(`${error.code}: ${error.message}\n`);
      return 1;
    }
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

function printUsage(): void {
  process.stderr.write(
    "Usage: harness-boundary-mapper --target <repo> --out <dir> [--root <path>]\n" +
      "       harness-boundary-mapper diff --base <inventory.json> --head <inventory.json> [--format json|markdown] [--out <file>]\n",
  );
}

/**
 * Runs the read-only analyzer CLI.
 */
export function runCli(argv: string[]): number {
  if (argv[0] === "diff") return runDiffCli(argv.slice(1));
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
    });
    process.stdout.write(`${result.inventory.status}\n`);
    if (result.inventory.status === "incomplete") return 2;
    return 0;
  } catch (error) {
    if (error instanceof AnalyzerAbortError) {
      process.stderr.write(`${error.code}: ${error.message}\n`);
      return 1;
    }
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    return 1;
  }
}

const invokedDirectly =
  process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  process.exit(runCli(process.argv.slice(2)));
}
