import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectHostCensus } from "./collect.js";
import { diffHostCensuses, renderHostDiff } from "./diff.js";
import { HostAbortError, type HostDiff } from "./types.js";
import { writeHostCensus } from "./write.js";

export const HOSTS_CENSUS_USAGE = "harness-boundary-mapper hosts --project <dir> --out <dir> [--repo <dir>] [--project-only] [--svg] [--allow-incomplete]";

export const HOSTS_DIFF_USAGE = "harness-boundary-mapper hosts diff --base <host-census.json> --head <host-census.json> [--format json|markdown] [--out <file>] [--allow-incomplete] [--fail-on-change]";

/**
 * Strict parser for `hosts` and `hosts diff`.
 * Unknown flags, missing values, and unexpected positionals fail.
 */
export function runHostsCommand(argv: string[]): number {
  if (argv[0] === "diff") return runHostsDiff(argv.slice(1));
  return runHostsCensus(argv);
}

function runHostsCensus(argv: string[]): number {
  const parsed = parseStrict(argv, ["--project", "--out", "--repo"], ["--project-only", "--svg", "--allow-incomplete"]);
  if (parsed.help && !parsed.error) {
    process.stdout.write(hostsUsage());
    return 0;
  }
  const project = parsed.values["--project"];
  const output = parsed.values["--out"];
  if (parsed.error || !project || !output) {
    process.stderr.write(hostsUsage());
    return 1;
  }
  try {
    const projectPath = requireDirectory(project, "host_project_unreadable");
    const repo = parsed.values["--repo"];
    const result = collectHostCensus({
      projectPath,
      homeDir: requireHome(),
      env: process.env,
      repoPath: repo ? requireDirectory(repo, "host_repo_unreadable") : undefined,
      projectOnly: parsed.booleans["--project-only"] === true,
    });
    writeHostCensus(output, result, { svg: parsed.booleans["--svg"] === true });
    process.stdout.write(`${result.census.status}\n`);
    if (result.census.status === "incomplete" && parsed.booleans["--allow-incomplete"] !== true) return 2;
    return 0;
  } catch (error) {
    return failHost(error, "host_output_unwritable");
  }
}

function runHostsDiff(argv: string[]): number {
  const parsed = parseStrict(argv, ["--base", "--head", "--format", "--out"], ["--allow-incomplete", "--fail-on-change"]);
  if (parsed.help && !parsed.error) {
    process.stdout.write(hostsUsage());
    return 0;
  }
  const format = parsed.values["--format"] ?? "json";
  const base = parsed.values["--base"];
  const head = parsed.values["--head"];
  if (parsed.error || !base || !head || (format !== "json" && format !== "markdown")) {
    process.stderr.write(hostsUsage());
    return 1;
  }
  try {
    const diff = diffHostCensuses(readJson(base), readJson(head));
    const rendered = format === "markdown" ? renderHostDiff(diff) : `${JSON.stringify(diff, null, 2)}\n`;
    const output = parsed.values["--out"];
    if (output) fs.writeFileSync(path.resolve(output), rendered, "utf8");
    else process.stdout.write(rendered);
    return hostDiffExit(diff, {
      allowIncomplete: parsed.booleans["--allow-incomplete"] === true,
      failOnChange: parsed.booleans["--fail-on-change"] === true,
    });
  } catch (error) {
    return failHost(error, "host_diff_invalid");
  }
}

function hostDiffExit(diff: HostDiff, options: { allowIncomplete: boolean; failOnChange: boolean }): number {
  const declarationChanges = diff.changes.some((change) => change.class !== "indeterminate");
  if (options.failOnChange && declarationChanges) return 1;
  if (diff.status === "incomplete" && !options.allowIncomplete) return 2;
  return 0;
}

function hostsUsage(): string {
  return `Usage: ${HOSTS_CENSUS_USAGE}\n`
    + `       ${HOSTS_DIFF_USAGE}\n`
    + "\n"
    + "The hosts command reads the current user's Claude, Cursor, and Codex config files.\n"
    + "--project-only skips those user files.\n";
}

function parseStrict(argv: string[], valueFlags: string[], booleanFlags: string[]): {
  help: boolean;
  error: boolean;
  values: Record<string, string | undefined>;
  booleans: Record<string, boolean>;
} {
  const values = new Set(valueFlags);
  const booleans = new Set(booleanFlags);
  const parsed = {
    help: false,
    error: false,
    values: {} as Record<string, string | undefined>,
    booleans: {} as Record<string, boolean>,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] ?? "";
    if (token === "--help" || token === "-h") {
      parsed.error = parsed.help || parsed.error;
      parsed.help = true;
      continue;
    }
    if (booleans.has(token)) {
      parsed.error = parsed.booleans[token] === true || parsed.error;
      parsed.booleans[token] = true;
      continue;
    }
    if (values.has(token)) {
      const next = argv[index + 1];
      if (parsed.values[token] !== undefined || next === undefined || next.startsWith("-")) {
        parsed.error = true;
        break;
      }
      parsed.values[token] = next;
      index += 1;
      continue;
    }
    parsed.error = true;
    break;
  }
  return parsed;
}

function requireDirectory(dir: string, code: string): string {
  try {
    const resolved = path.resolve(dir);
    if (!fs.statSync(resolved).isDirectory()) throw new HostAbortError(code);
    fs.accessSync(resolved, fs.constants.R_OK);
    return resolved;
  } catch (error) {
    if (error instanceof HostAbortError) throw error;
    throw new HostAbortError(code);
  }
}

function requireHome(): string {
  try {
    const home = os.homedir();
    if (!fs.statSync(home).isDirectory()) throw new HostAbortError("host_home_unreadable");
    return home;
  } catch (error) {
    if (error instanceof HostAbortError) throw error;
    throw new HostAbortError("host_home_unreadable");
  }
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(file), "utf8")) as unknown;
  } catch {
    throw new HostAbortError("host_diff_invalid");
  }
}

function failHost(error: unknown, fallback: string): number {
  const code = error instanceof HostAbortError ? error.code : fallback;
  process.stderr.write(`${code}\n`);
  return 1;
}
