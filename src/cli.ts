#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeRepository } from "./analyze.js";
import { AnalyzerAbortError } from "./types.js";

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

function printUsage(): void {
  process.stderr.write(
    "Usage: harness-boundary-mapper --target <repo> --out <dir> [--root <path>]\n",
  );
}

/**
 * Runs the read-only analyzer CLI.
 */
export function runCli(argv: string[]): number {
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
