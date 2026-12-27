import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { collectHostCensus } from "../src/hosts/collect.ts";
import { diffHostCensuses, renderHostDiff } from "../src/hosts/diff.ts";
import { HostAbortError, type HostCensus } from "../src/hosts/types.ts";
import { hostDiffSchemaErrors } from "../src/hosts/validate.ts";

const roots: string[] = [];

function fixture(): { project: string; home: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hbm-hosts-"));
  const project = path.join(root, "project");
  const home = path.join(root, "home");
  fs.mkdirSync(project);
  fs.mkdirSync(home);
  roots.push(root);
  return { project, home };
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function census(project: string, home: string, repoPath?: string): HostCensus {
  return collectHostCensus({ projectPath: project, homeDir: home, env: {}, repoPath }).census;
}

function abortCode(run: () => void): string {
  try {
    run();
  } catch (error) {
    if (error instanceof HostAbortError) return error.code;
    throw error;
  }
  return "";
}

describe("host census diff", () => {
  it("reports no declaration changes for a withheld value or a path check", () => {
    const { project, home } = fixture();
    const file = path.join(project, ".mcp.json");
    write(file, JSON.stringify({ mcpServers: { demo: { command: "echo", env: { TOKEN: "one" } } } }));
    const base = census(project, home);
    write(file, JSON.stringify({ mcpServers: { demo: { command: "echo", env: { TOKEN: "two" } } } }));
    const head = census(project, home, project);
    const diff = diffHostCensuses(base, head);
    expect(diff.changes).toEqual([]);
    expect(diff.status).toBe("complete");
    expect(hostDiffSchemaErrors(diff)).toEqual([]);
    expect(renderHostDiff(diff)).toContain("No detected declaration changes.");
    expect(renderHostDiff(diff)).toContain("A change only in those fields is not shown.");
    expect(base.declarations[0]?.pathCheck).toBe("not_requested");
    expect(head.declarations[0]?.pathCheck).toBe("path_in_repo");
  });

  it("classifies added, removed, and changed declarations", () => {
    const { project, home } = fixture();
    const file = path.join(project, ".cursor", "mcp.json");
    const absent = census(project, home);
    write(file, JSON.stringify({ mcpServers: { demo: { command: "echo" } } }));
    const echo = census(project, home);
    write(file, JSON.stringify({ mcpServers: { demo: { command: "node" } } }));
    const node = census(project, home);
    write(file, JSON.stringify({ mcpServers: { demo: { url: "https://example.com/mcp" } } }));
    const http = census(project, home);

    expect(diffHostCensuses(absent, echo).changes.map((change) => change.class)).toEqual(["added"]);
    expect(diffHostCensuses(echo, absent).changes.map((change) => change.class)).toEqual(["removed"]);
    expect(diffHostCensuses(echo, node).changes[0]).toMatchObject({ class: "changed", fields: ["command"] });
    expect(diffHostCensuses(http, echo).changes[0]?.fields).toEqual(["arguments", "command", "transport", "url"]);
    expect(diffHostCensuses(absent, echo).status).toBe("complete");
  });

  it("marks a known command becoming unknown as resolution-changed", () => {
    const { project, home } = fixture();
    const file = path.join(project, ".mcp.json");
    write(file, JSON.stringify({ mcpServers: { demo: { command: "echo" } } }));
    const base = census(project, home);
    write(file, JSON.stringify({ mcpServers: { demo: { command: "echo $HOME" } } }));
    const head = census(project, home);
    const diff = diffHostCensuses(base, head);
    expect(diff.changes).toEqual([{ id: base.declarations[0]!.id, class: "resolution-changed", fields: ["command"] }]);
    expect(diff.status).toBe("complete");

    write(file, JSON.stringify({ mcpServers: { demo: { command: "echo $OTHER" } } }));
    expect(diffHostCensuses(head, census(project, home)).changes).toEqual([]);
  });

  it("makes a head-only entry indeterminate when the base slot is unresolved", () => {
    const { project, home } = fixture();
    const file = path.join(project, ".mcp.json");
    write(file, JSON.stringify({ notATable: true }));
    const base = census(project, home);
    write(file, JSON.stringify({ mcpServers: { demo: { command: "echo" } } }));
    const head = census(project, home);
    const diff = diffHostCensuses(base, head);
    expect(diff.changes).toEqual([{ id: head.declarations[0]!.id, class: "indeterminate", fields: [] }]);
    expect(diff.status).toBe("incomplete");
    expect(diff.slots.find((slot) => slot.id === "claude-project")).toEqual({
      id: "claude-project",
      base: "unresolved",
      head: "read",
    });
  });

  it("stays incomplete when an unresolved slot has no declaration changes", () => {
    const { project, home } = fixture();
    write(path.join(project, ".mcp.json"), JSON.stringify({ notATable: true }));
    const base = census(project, home);
    fs.rmSync(path.join(project, ".mcp.json"));
    const diff = diffHostCensuses(base, census(project, home));
    expect(diff.changes).toEqual([]);
    expect(diff.status).toBe("incomplete");
    expect(renderHostDiff(diff)).toContain("No detected declaration changes.");
  });

  it("rejects mismatched matrix versions, project paths, slot sets, and invalid input", () => {
    const { project, home } = fixture();
    const base = census(project, home);
    const onlyProject = collectHostCensus({ projectPath: project, homeDir: home, env: {}, projectOnly: true }).census;
    expect(abortCode(() => diffHostCensuses(base, { ...base, hostMatrixVersion: "host-v2" }))).toBe("host_matrix_mismatch");
    expect(abortCode(() => diffHostCensuses(base, { ...base, projectPath: `${base.projectPath}-other` }))).toBe("host_project_mismatch");
    expect(abortCode(() => diffHostCensuses(base, onlyProject))).toBe("host_slot_set_mismatch");
    expect(abortCode(() => diffHostCensuses({ extra: true }, base))).toBe("host_diff_invalid");
    expect(abortCode(() => diffHostCensuses(base, { ...base, slots: [...base.slots, base.slots[0]] }))).toBe("host_diff_invalid");
  });
});
