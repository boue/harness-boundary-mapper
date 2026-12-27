import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { CollectResult } from "./collect.js";
import { renderHostsDot } from "./dot.js";
import { HostAbortError } from "./types.js";

export interface HostSpawnResult {
  status: number | null;
}

export type HostSpawn = (
  command: string,
  args: readonly string[],
  options: { encoding: "utf8" },
) => HostSpawnResult | undefined;

export interface WriteHostOptions {
  svg?: boolean;
  spawn?: HostSpawn;
}

/**
 * Writes host-census.json and hosts.dot with mode 0600.
 * SVG is written only when svg is set. The spawn function is not called otherwise.
 */
export function writeHostCensus(outputDir: string, result: CollectResult, options: WriteHostOptions = {}): void {
  const directory = path.resolve(outputDir);
  try {
    fs.mkdirSync(directory, { recursive: true });
    fs.accessSync(directory, fs.constants.W_OK);
  } catch {
    throw new HostAbortError("host_output_unwritable");
  }

  const jsonPath = path.join(directory, "host-census.json");
  const dotPath = path.join(directory, "hosts.dot");
  const svgPath = path.join(directory, "hosts.svg");
  refuseSymlink(jsonPath);
  refuseSymlink(dotPath);
  refuseCollision(jsonPath, result.readPaths);
  refuseCollision(dotPath, result.readPaths);
  refuseCollision(svgPath, result.readPaths);

  writePrivate(jsonPath, `${JSON.stringify(result.census, null, 2)}\n`);
  writePrivate(dotPath, renderHostsDot(result.census));

  if (!options.svg || process.env.HARNESS_BOUNDARY_RENDERER === "absent") {
    removeFile(svgPath);
    return;
  }
  refuseSymlink(svgPath);
  const spawn = options.spawn ?? defaultSpawn;
  const command = process.env.HARNESS_BOUNDARY_DOT || "dot";
  try {
    const rendered = spawn(command, ["-Tsvg", dotPath, "-o", svgPath], { encoding: "utf8" });
    if (!rendered || rendered.status !== 0) discardFile(svgPath);
  } catch {
    discardFile(svgPath);
  }
}

function defaultSpawn(command: string, args: readonly string[], options: { encoding: "utf8" }): HostSpawnResult {
  return spawnSync(command, [...args], options);
}

function refuseSymlink(file: string): void {
  try {
    if (fs.lstatSync(file).isSymbolicLink()) throw new HostAbortError("host_output_symlink");
  } catch (error) {
    if (error instanceof HostAbortError) throw error;
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new HostAbortError("host_output_unwritable");
  }
}

function refuseCollision(file: string, readPaths: readonly string[]): void {
  const names = new Set<string>([path.resolve(file)]);
  try {
    names.add(fs.realpathSync(file));
  } catch {
    // The destination is not on disk yet.
  }
  if (readPaths.some((readPath) => names.has(readPath))) throw new HostAbortError("host_output_collision");
}

function writePrivate(file: string, contents: string): void {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(temporary, contents, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(temporary, file);
    fs.chmodSync(file, 0o600);
  } catch {
    fs.rmSync(temporary, { force: true });
    throw new HostAbortError("host_output_unwritable");
  }
}

function discardFile(file: string): void {
  try {
    fs.unlinkSync(file);
  } catch {
    // A renderer failure does not fail the census.
  }
}

function removeFile(file: string): void {
  try {
    fs.unlinkSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new HostAbortError("host_output_unwritable");
  }
}
