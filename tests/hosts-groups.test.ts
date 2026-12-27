import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { collectHostCensus } from "../src/hosts/collect.ts";
import { renderHostsDot } from "../src/hosts/dot.ts";
import { buildGroups } from "../src/hosts/groups.ts";
import type { HostDeclaration } from "../src/hosts/types.ts";
import { fixturePath } from "./helpers.ts";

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

describe("host similarity groups", () => {
  it("groups the same published command and arguments", () => {
    const { project, home } = fixture();
    const entry = { command: "echo", args: ["--flag", "a"] };
    write(path.join(project, ".mcp.json"), JSON.stringify({ mcpServers: { claude: entry } }));
    write(path.join(project, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { cursor: entry } }));
    write(path.join(project, ".codex", "config.toml"), "[mcp_servers.off]\ncommand = \"echo\"\nargs = [\"--flag\", \"a\"]\ndisabled = true\n");
    const { census } = collectHostCensus({ projectPath: project, homeDir: home, env: {} });
    expect(census.declarations.map((item) => item.name).sort()).toEqual(["claude", "cursor", "off"]);
    expect(census.groups).toHaveLength(1);
    expect(census.groups[0]?.label).toBe("same published command and arguments");
    expect(census.groups[0]?.memberIds).toEqual(
      census.declarations.filter((item) => item.name !== "off").map((item) => item.id).sort((left, right) => left.localeCompare(right)),
    );
    expect(census.groups[0]?.id).toBe(census.groups[0]?.memberIds.map((id) => `${id.length}:${id}`).join("/"));
    expect(census.groups[0]?.id).not.toContain("echo");
  });

  it("does not group a single match, a different argument list, or an unresolved entry", () => {
    const { project, home } = fixture();
    write(path.join(project, ".mcp.json"), JSON.stringify({
      mcpServers: {
        one: { command: "echo", args: ["a"] },
        two: { command: "echo", args: ["b", "a"] },
        interpolated: { command: "echo $HOME", args: ["a"] },
      },
    }));
    write(path.join(project, ".cursor", "mcp.json"), JSON.stringify({
      mcpServers: { remote: { url: "https://example.com/mcp?token=group-secret" } },
    }));
    const { census } = collectHostCensus({ projectPath: project, homeDir: home, env: {} });
    expect(census.groups).toEqual([]);
    expect(JSON.stringify(census)).not.toContain("group-secret");
    expect(renderHostsDot(census)).not.toContain("group-secret");
  });

  it("keeps a stripped URL out of a group", () => {
    const left = sample("left");
    const right = sample("right");
    left.url = { status: "known", value: "https://example.com/mcp", stripped: true };
    right.url = { status: "known", value: "https://example.com/mcp", stripped: true };
    expect(buildGroups([left, right])).toEqual([]);
  });

  it("escapes control characters in DOT labels", () => {
    const { project, home } = fixture();
    write(path.join(project, ".mcp.json"), JSON.stringify({
      mcpServers: { "bad\nname\"": { command: "echo", args: [] } },
    }));
    write(path.join(project, ".cursor", "mcp.json"), JSON.stringify({
      mcpServers: { other: { command: "echo", args: [] } },
    }));
    const { census } = collectHostCensus({ projectPath: project, homeDir: home, env: {} });
    const dot = renderHostsDot(census);
    expect(dot).toContain("digraph host_census {");
    expect(dot).toContain("same published command and arguments");
    expect(dot).toContain("bad name\\\"");
    expect(dot).not.toContain("bad\nname");
    expect(dot.split("->")).toHaveLength(3);
  });

  it("reads the customer-ops fixture into one command group", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hbm-hosts-home-"));
    roots.push(home);
    const { census } = collectHostCensus({
      projectPath: fixturePath("customer-ops-agent"),
      homeDir: home,
      env: {},
      projectOnly: true,
    });
    expect(census.status).toBe("complete");
    expect(census.summary).toBe("declarations found");
    expect(census.declarations.map((item) => `${item.host} ${item.scope} ${item.name}`).sort()).toEqual([
      "claude project crm",
      "claude project payments",
      "codex project crm",
      "codex project payments",
      "cursor project crm",
      "cursor project notes",
    ]);
    const crm = census.declarations.filter((item) => item.name === "crm");
    expect(crm.every((item) => item.command.status === "known" && item.command.value === "node")).toBe(true);
    expect(crm.every((item) => item.arguments.status === "known" && item.arguments.value?.join(" ") === "servers/crm.js")).toBe(true);
    expect(census.groups).toHaveLength(1);
    expect(census.groups[0]?.label).toBe("same published command and arguments");
    expect(census.groups[0]?.memberIds).toEqual(crm.map((item) => item.id).sort((left, right) => left.localeCompare(right)));
    const payments = census.declarations.filter((item) => item.name === "payments");
    expect(payments.map((item) => item.url.value).sort()).toEqual([
      "https://payments.example.com/mcp",
      "https://payments.example.com/mcp",
    ]);
    expect(census.groups[0]?.memberIds.some((id) => payments.some((item) => item.id === id))).toBe(false);
  });
});

function sample(name: string): HostDeclaration {
  return {
    id: `id-${name}`,
    host: "cursor",
    scope: "project",
    slotId: "cursor-project",
    name,
    evidence: { slotId: "cursor-project", pointer: `/mcpServers/${name}` },
    transport: { status: "known", value: "stdio" },
    command: { status: "known", value: "echo" },
    arguments: { status: "known", value: [] },
    url: { status: "not_applicable" },
    envKeys: { status: "known", value: [] },
    declaredEnabled: { status: "not_applicable" },
    pathCheck: "not_requested",
  };
}
