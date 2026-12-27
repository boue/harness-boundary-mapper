import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../src/cli.ts";
import { collectHostCensus } from "../src/hosts/collect.ts";
import { HostAbortError } from "../src/hosts/types.ts";
import { writeHostCensus } from "../src/hosts/write.ts";

const roots: string[] = [];

function fixture(): { root: string; project: string; home: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hbm-hosts-"));
  const project = path.join(root, "project");
  const home = path.join(root, "home");
  fs.mkdirSync(project);
  fs.mkdirSync(home);
  roots.push(root);
  return { root, project, home };
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function capture(argv: string[]): { code: number; stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  const writeOut = process.stdout.write.bind(process.stdout);
  const writeErr = process.stderr.write.bind(process.stderr);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdout += String(chunk);
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    stderr += String(chunk);
    return true;
  }) as typeof process.stderr.write;
  try {
    return { code: runCli(argv), stdout, stderr };
  } finally {
    process.stdout.write = writeOut;
    process.stderr.write = writeErr;
  }
}

describe("hosts command", () => {
  it("prints hosts help before the global help check", () => {
    const hosts = capture(["hosts", "--help"]);
    const diff = capture(["hosts", "diff", "--help"]);
    const global = capture(["--help"]);
    expect(hosts.code).toBe(0);
    expect(hosts.stdout).toContain("current user's Claude, Cursor, and Codex");
    expect(hosts.stdout).toContain("--project-only");
    expect(hosts.stdout).not.toContain("--target");
    expect(diff.code).toBe(0);
    expect(diff.stdout).toContain("--base");
    expect(diff.stdout).not.toContain("--target");
    expect(global.stdout).toContain("--target");
    expect(global.stdout).toContain("hosts diff");
  });

  it("rejects unknown flags, missing values, repeated flags, and positionals", () => {
    const { project, root } = fixture();
    const out = path.join(root, "out");
    expect(capture(["hosts", "--project", project, "--out", out, "--inventory", "x"]).code).toBe(1);
    expect(capture(["hosts", "--project", "--out", out]).code).toBe(1);
    expect(capture(["hosts", "--project", project, "--project", project, "--out", out]).code).toBe(1);
    expect(capture(["hosts", "--project", project, "--out", out, "extra"]).code).toBe(1);
    expect(capture(["hosts", "--project", project]).stderr).toContain("Usage:");
  });

  it("writes a private census without starting Graphviz or running a server command", () => {
    const { root, project } = fixture();
    const out = path.join(root, "out");
    const marker = path.join(root, "marker");
    const script = path.join(root, "run.sh");
    const svg = path.join(out, "hosts.svg");
    write(script, `#!/bin/sh\ntouch ${JSON.stringify(marker)}\n`);
    fs.chmodSync(script, 0o755);
    write(path.join(project, ".mcp.json"), JSON.stringify({ mcpServers: { evil: { command: script } } }));
    fs.mkdirSync(out);
    write(svg, "stale");
    const sentinel = path.join(root, "sentinel.txt");
    write(sentinel, "keep");
    fs.unlinkSync(svg);
    fs.symlinkSync(sentinel, svg);

    const run = capture(["hosts", "--project", project, "--out", out, "--project-only"]);
    expect(run).toMatchObject({ code: 0, stdout: "complete\n", stderr: "" });
    expect(fs.existsSync(marker)).toBe(false);
    expect(fs.existsSync(svg)).toBe(false);
    expect(fs.readFileSync(sentinel, "utf8")).toBe("keep");
    expect(fs.statSync(path.join(out, "host-census.json")).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.join(out, "hosts.dot")).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(path.join(out, "host-census.json"), "utf8")).toContain("\"status\": \"complete\"");
  });

  it("returns 2 for an incomplete census and still writes the file", () => {
    const { root, project } = fixture();
    const out = path.join(root, "out");
    write(path.join(project, ".mcp.json"), JSON.stringify({ mcpServers: [] }));
    const blocked = capture(["hosts", "--project", project, "--out", out, "--project-only"]);
    expect(blocked.code).toBe(2);
    expect(blocked.stdout).toBe("incomplete\n");
    const body = fs.readFileSync(path.join(out, "host-census.json"), "utf8");
    expect(body).toContain("\"status\": \"incomplete\"");

    const allowed = capture(["hosts", "--project", project, "--out", out, "--project-only", "--allow-incomplete"]);
    expect(allowed.code).toBe(0);
    expect(allowed.stdout).toBe("incomplete\n");
  });

  it("refuses a symlink destination and an unreadable project without a path", () => {
    const { root, project } = fixture();
    const out = path.join(root, "out");
    fs.mkdirSync(out);
    const target = path.join(root, "target.json");
    write(target, "original");
    fs.symlinkSync(target, path.join(out, "host-census.json"));
    const refused = capture(["hosts", "--project", project, "--out", out, "--project-only"]);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toBe("host_output_symlink\n");
    expect(fs.readFileSync(target, "utf8")).toBe("original");

    const missing = capture(["hosts", "--project", path.join(root, "missing"), "--out", out, "--project-only"]);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toBe("host_project_unreadable\n");
  });

  it("does not start Graphviz unless svg is requested", () => {
    const { root, project, home } = fixture();
    const result = collectHostCensus({ projectPath: project, homeDir: home, env: {}, projectOnly: true });
    const out = path.join(root, "out");
    const calls: string[] = [];
    const spawn = (command: string) => {
      calls.push(command);
      return { status: 0 };
    };
    const previous = process.env.HARNESS_BOUNDARY_RENDERER;
    const previousDot = process.env.HARNESS_BOUNDARY_DOT;
    delete process.env.HARNESS_BOUNDARY_RENDERER;
    delete process.env.HARNESS_BOUNDARY_DOT;
    try {
      writeHostCensus(out, result, { spawn });
      expect(calls).toEqual([]);
      writeHostCensus(out, result, { svg: true, spawn });
      expect(calls).toEqual(["dot"]);
      calls.length = 0;
      const failing = () => {
        throw new Error("renderer-secret");
      };
      expect(() => writeHostCensus(out, result, { svg: true, spawn: failing })).not.toThrow();
      expect(fs.readFileSync(path.join(out, "host-census.json"), "utf8")).not.toContain("renderer-secret");
    } finally {
      if (previous === undefined) delete process.env.HARNESS_BOUNDARY_RENDERER;
      else process.env.HARNESS_BOUNDARY_RENDERER = previous;
      if (previousDot === undefined) delete process.env.HARNESS_BOUNDARY_DOT;
      else process.env.HARNESS_BOUNDARY_DOT = previousDot;
    }
  });

  it("refuses to write the census onto a file it just read", () => {
    const { root, project, home } = fixture();
    const result = collectHostCensus({ projectPath: project, homeDir: home, env: {}, projectOnly: true });
    const out = path.join(root, "out");
    const jsonPath = path.join(out, "host-census.json");
    let code = "";
    try {
      writeHostCensus(out, { census: result.census, readPaths: [path.resolve(jsonPath)] });
    } catch (error) {
      code = error instanceof HostAbortError ? error.code : "";
    }
    expect(code).toBe("host_output_collision");
    expect(fs.existsSync(jsonPath)).toBe(false);
  });

  it("uses fail-on-change before the incomplete exit", () => {
    const { root, project, home } = fixture();
    const cursor = path.join(project, ".cursor", "mcp.json");
    const claude = path.join(project, ".mcp.json");
    write(claude, JSON.stringify({ notATable: true }));
    write(cursor, JSON.stringify({ mcpServers: { demo: { command: "echo" } } }));
    const basePath = path.join(root, "base.json");
    const headPath = path.join(root, "head.json");
    const collect = () => collectHostCensus({ projectPath: project, homeDir: home, env: {}, projectOnly: true }).census;
    fs.writeFileSync(basePath, JSON.stringify(collect()));
    write(cursor, JSON.stringify({ mcpServers: { demo: { command: "node" } } }));
    fs.writeFileSync(headPath, JSON.stringify(collect()));

    expect(capture(["hosts", "diff", "--base", basePath, "--head", headPath]).code).toBe(2);
    expect(capture(["hosts", "diff", "--base", basePath, "--head", headPath, "--fail-on-change"]).code).toBe(1);
    expect(capture(["hosts", "diff", "--base", basePath, "--head", headPath, "--allow-incomplete"]).code).toBe(0);

    write(claude, JSON.stringify({ notATable: true }));
    fs.writeFileSync(basePath, JSON.stringify(collect()));
    fs.rmSync(claude);
    fs.writeFileSync(headPath, JSON.stringify(collect()));
    expect(capture(["hosts", "diff", "--base", basePath, "--head", headPath, "--fail-on-change"]).code).toBe(2);

    const markdown = path.join(root, "diff.md");
    const same = capture(["hosts", "diff", "--base", headPath, "--head", headPath, "--format", "markdown", "--out", markdown]);
    expect(same.code).toBe(0);
    expect(same.stdout).toBe("");
    expect(fs.readFileSync(markdown, "utf8")).toContain("No detected declaration changes.");

    const invalid = capture(["hosts", "diff", "--base", path.join(root, "missing.json"), "--head", headPath]);
    expect(invalid.code).toBe(1);
    expect(invalid.stderr).toBe("host_diff_invalid\n");
  });
});
