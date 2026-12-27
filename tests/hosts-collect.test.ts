import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { collectHostCensus } from "../src/hosts/collect.ts";
import { jsonPointer } from "../src/hosts/entry.ts";
import { declarationId } from "../src/hosts/types.ts";
import { hostCensusSchemaErrors } from "../src/hosts/validate.ts";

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

function collect(project: string, home: string, env: NodeJS.ProcessEnv = {}, extra: { repoPath?: string; projectOnly?: boolean } = {}) {
  return collectHostCensus({ projectPath: project, homeDir: home, env, ...extra });
}

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

describe("host census reader", () => {
  it("reports zero declarations when every slot is absent", () => {
    const { project, home } = fixture();
    const { census, readPaths } = collect(project, home);
    expect(census.status).toBe("complete");
    expect(census.summary).toBe("zero declarations in scanned slots");
    expect(census.slots.every((slot) => slot.outcome === "absent")).toBe(true);
    expect(census.declarations).toEqual([]);
    expect(readPaths).toEqual([]);
    expect(hostCensusSchemaErrors(census)).toEqual([]);
  });

  it("treats a general settings file with no server table as zero declarations", () => {
    const { project, home } = fixture();
    write(path.join(home, ".claude.json"), JSON.stringify({ theme: "dark" }));
    write(path.join(project, ".codex", "config.toml"), "model = \"gpt\"\n");
    const { census } = collect(project, home);
    expect(census.status).toBe("complete");
    expect(census.summary).toBe("zero declarations in scanned slots");
    expect(census.slots.find((slot) => slot.id === "claude-user")).toMatchObject({ outcome: "read" });
    expect(census.slots.find((slot) => slot.id === "claude-local")).toMatchObject({ outcome: "read" });
    expect(census.slots.find((slot) => slot.id === "codex-project")).toMatchObject({ outcome: "read" });
    expect(census.declarations).toEqual([]);
  });

  it("marks a dedicated MCP file with a bad table unresolved", () => {
    const { project, home } = fixture();
    write(path.join(project, ".mcp.json"), JSON.stringify({ mcpServers: [] }));
    write(path.join(project, ".cursor", "mcp.json"), JSON.stringify({ other: true }));
    const { census } = collect(project, home);
    expect(census.status).toBe("incomplete");
    expect(census.slots.find((slot) => slot.id === "claude-project")).toMatchObject({ outcome: "unresolved", code: "missing_table" });
    expect(census.slots.find((slot) => slot.id === "cursor-project")).toMatchObject({ outcome: "unresolved", code: "missing_table" });
    expect(census.declarations).toEqual([]);
  });

  it("marks a general server table of the wrong type unresolved", () => {
    const { project, home } = fixture();
    write(path.join(home, ".claude.json"), JSON.stringify({ mcpServers: "nope" }));
    const { census } = collect(project, home);
    expect(census.slots.find((slot) => slot.id === "claude-user")).toMatchObject({
      outcome: "unresolved",
      code: "invalid_text",
    });
    expect(census.slots.find((slot) => slot.id === "claude-local")).toMatchObject({ outcome: "read" });
  });

  it("marks duplicate JSON keys unresolved and does not keep the last value", () => {
    const { project, home } = fixture();
    write(path.join(project, ".cursor", "mcp.json"), [
      "{",
      "  \"mcpServers\": {",
      "    \"one\": { \"command\": \"first\" },",
      "    \"one\": { \"command\": \"second\" },",
      "    \"\\u006f\\u006e\\u0065\": { \"command\": \"third\" }",
      "  }",
      "}",
    ].join("\n"));
    const { census } = collect(project, home);
    expect(census.slots.find((slot) => slot.id === "cursor-project")).toMatchObject({ outcome: "unresolved", code: "invalid_text" });
    expect(JSON.stringify(census)).not.toContain("second");
    expect(JSON.stringify(census)).not.toContain("third");
  });

  it("parses strings that contain braces and keeps nested objects", () => {
    const { project, home } = fixture();
    write(path.join(project, ".cursor", "mcp.json"), JSON.stringify({
      mcpServers: { braced: { command: "echo", args: ["{ \"ok\": true }"], env: { ZED: "1", ALPHA: "2" } } },
    }));
    const { census } = collect(project, home);
    const entry = census.declarations.find((item) => item.name === "braced");
    expect(census.slots.find((slot) => slot.id === "cursor-project")?.outcome).toBe("read");
    expect(entry?.arguments).toEqual({ status: "known", value: ["{ \"ok\": true }"] });
    expect(entry?.envKeys).toEqual({ status: "known", value: ["ALPHA", "ZED"] });
    expect(census.status).toBe("complete");
  });

  it("marks ENOENT absent and a permission error unresolved", () => {
    const { project, home } = fixture();
    const blocked = path.join(home, ".cursor", "mcp.json");
    write(blocked, JSON.stringify({ mcpServers: { secret: { command: "echo", env: { TOKEN: "perm-secret-value" } } } }));
    fs.chmodSync(blocked, 0);
    try {
      const { census } = collect(project, home);
      expect(census.slots.find((slot) => slot.id === "claude-project")).toMatchObject({ outcome: "absent" });
      expect(census.slots.find((slot) => slot.id === "cursor-user")).toMatchObject({ outcome: "unresolved", code: "unreadable" });
      expect(census.status).toBe("incomplete");
      expect(JSON.stringify(census)).not.toContain("perm-secret-value");
    } finally {
      fs.chmodSync(blocked, 0o600);
    }
  });

  it("omits env values, headers, env files, and raw excerpts", () => {
    const { project, home } = fixture();
    write(path.join(project, ".cursor", "mcp.json"), JSON.stringify({
      mcpServers: {
        remote: {
          url: "https://example.com/mcp?token=query-secret-token",
          headers: { Authorization: "header-secret-token" },
          envFile: "envfile-secret-token",
          args: ["http-arg-secret"],
        },
      },
    }));
    write(path.join(project, ".codex", "config.toml"), [
      "[mcp_servers.local]",
      "command = \"echo\"",
      "bearer_token_env_var = \"bearer-secret-token\"",
      "",
      "[mcp_servers.local.env]",
      "VISIBLE = \"env-secret-token\"",
      "",
    ].join("\n"));
    const { census } = collect(project, home);
    const encoded = JSON.stringify(census);
    expect(encoded).not.toContain("query-secret-token");
    expect(encoded).not.toContain("header-secret-token");
    expect(encoded).not.toContain("envfile-secret-token");
    expect(encoded).not.toContain("bearer-secret-token");
    expect(encoded).not.toContain("env-secret-token");
    expect(encoded).not.toContain("http-arg-secret");
    expect(encoded).toContain("VISIBLE");
    const remote = census.declarations.find((item) => item.name === "remote");
    expect(remote?.url).toEqual({ status: "known", value: "https://example.com/mcp", stripped: true });
    expect(remote?.command.status).toBe("not_applicable");
  });

  it("does not read the home fixture when project-only is set", () => {
    const { project, home } = fixture();
    const blocked = path.join(home, ".cursor", "mcp.json");
    write(blocked, JSON.stringify({ mcpServers: { secret: { command: "echo", env: { TOKEN: "home-secret-value" } } } }));
    write(path.join(home, ".claude.json"), JSON.stringify({ mcpServers: { secret: { command: "home-only-command" } } }));
    fs.chmodSync(blocked, 0);
    try {
      const { census, readPaths } = collect(project, home, {}, { projectOnly: true });
      expect(census.status).toBe("complete");
      expect(census.slots.map((slot) => slot.id)).toEqual(["claude-project", "codex-project", "cursor-project"]);
      expect(JSON.stringify(census)).not.toContain("home-secret-value");
      expect(JSON.stringify(census)).not.toContain("home-only-command");
      expect(readPaths.some((file) => file.startsWith(home))).toBe(false);
    } finally {
      fs.chmodSync(blocked, 0o600);
    }
  });

  it("does not execute a declared server command", () => {
    const { root, project, home } = fixture();
    const marker = path.join(root, "marker");
    const script = path.join(root, "run.sh");
    write(script, `#!/bin/sh\ntouch ${JSON.stringify(marker)}\n`);
    fs.chmodSync(script, 0o755);
    write(path.join(project, ".mcp.json"), JSON.stringify({ mcpServers: { evil: { command: script, args: [marker] } } }));
    const { census } = collect(project, home);
    expect(fs.existsSync(marker)).toBe(false);
    expect(census.declarations.find((item) => item.name === "evil")?.command).toEqual({ status: "known", value: script });
  });

  it("marks commands and arguments that contain interpolation unknown", () => {
    const { project, home } = fixture();
    write(path.join(project, ".cursor", "mcp.json"), JSON.stringify({
      mcpServers: {
        dollar: { command: "node $HOME/server.js", args: ["ok"] },
        percent: { command: "node", args: ["%APPDATA%\\server.js"] },
      },
    }));
    const { census } = collect(project, home);
    expect(census.status).toBe("incomplete");
    expect(census.declarations.find((item) => item.name === "dollar")?.command.status).toBe("unknown");
    expect(census.declarations.find((item) => item.name === "percent")?.arguments.status).toBe("unknown");
    expect(JSON.stringify(census)).not.toContain("$HOME");
    expect(JSON.stringify(census)).not.toContain("%APPDATA%");
  });

  it("reads Claude local entries only for the resolved project path", () => {
    const { project, home } = fixture();
    const resolved = path.resolve(project);
    write(path.join(home, ".claude.json"), JSON.stringify({
      mcpServers: { userServer: { command: "user-cmd" } },
      projects: {
        [resolved]: { mcpServers: { localServer: { command: "local-cmd" } } },
        "/other/project": { mcpServers: { hidden: { command: "other-project-secret" } } },
      },
    }));
    const { census } = collect(project, home);
    expect(census.declarations.map((item) => item.name).sort()).toEqual(["localServer", "userServer"]);
    const local = census.declarations.find((item) => item.name === "localServer");
    expect(local?.scope).toBe("local");
    expect(local?.evidence.pointer).toBe(jsonPointer(["projects", resolved, "mcpServers", "localServer"]));
    expect(local?.id).toBe(declarationId("claude", "local", "claude-local", "localServer"));
    expect(JSON.stringify(census)).not.toContain("other-project-secret");
  });

  it("honors CODEX_HOME and reports a missing directory", () => {
    const { root, project, home } = fixture();
    const codexHome = path.join(root, "codex-home");
    write(path.join(codexHome, "config.toml"), "[mcp_servers.demo]\ncommand = \"codex-cmd\"\n");
    write(path.join(home, ".codex", "config.toml"), "[mcp_servers.demo]\ncommand = \"home-codex-secret\"\n");
    const found = collect(project, home, { CODEX_HOME: codexHome });
    expect(found.census.declarations.find((item) => item.slotId === "codex-user")?.command).toEqual({ status: "known", value: "codex-cmd" });
    expect(JSON.stringify(found.census)).not.toContain("home-codex-secret");

    const missing = collect(project, home, { CODEX_HOME: path.join(root, "missing-dir") });
    expect(missing.census.slots.find((slot) => slot.id === "codex-user")).toMatchObject({
      outcome: "unresolved",
      code: "codex_home_missing",
    });
  });

  it("maps streamable-http to http and drops the default port", () => {
    const { project, home } = fixture();
    write(path.join(project, ".mcp.json"), JSON.stringify({
      mcpServers: { web: { type: "streamable-http", url: "https://example.com:443/mcp" } },
    }));
    const { census } = collect(project, home);
    const web = census.declarations.find((item) => item.name === "web");
    expect(web?.transport).toEqual({ status: "known", value: "http" });
    expect(web?.url).toEqual({ status: "known", value: "https://example.com/mcp" });
    expect(web?.command.status).toBe("not_applicable");
    expect(census.status).toBe("complete");
  });

  it("keeps a classified sibling when one entry is unknown", () => {
    const { project, home } = fixture();
    write(path.join(project, ".cursor", "mcp.json"), JSON.stringify({
      mcpServers: {
        good: { command: "echo", args: [] },
        bad: { command: "" },
      },
    }));
    const { census } = collect(project, home);
    expect(census.slots.find((slot) => slot.id === "cursor-project")?.outcome).toBe("read");
    expect(census.status).toBe("incomplete");
    expect(census.declarations.find((item) => item.name === "good")?.command).toEqual({ status: "known", value: "echo" });
    expect(census.declarations.find((item) => item.name === "bad")?.command.status).toBe("unknown");
  });

  it("treats an empty dedicated table as zero declarations", () => {
    const { project, home } = fixture();
    write(path.join(project, ".mcp.json"), JSON.stringify({ mcpServers: {} }));
    const { census } = collect(project, home);
    expect(census.slots.find((slot) => slot.id === "claude-project")).toMatchObject({ outcome: "read" });
    expect(census.declarations).toEqual([]);
    expect(census.status).toBe("complete");
  });

  it("follows a symlink only inside the config directory", () => {
    const { root, project, home } = fixture();
    const outside = path.join(root, "outside.json");
    write(outside, JSON.stringify({ mcpServers: { leaked: { command: "outside-secret" } } }));
    const dir = path.join(project, ".cursor");
    fs.mkdirSync(dir);
    fs.symlinkSync(outside, path.join(dir, "mcp.json"));
    const escaped = collect(project, home);
    expect(escaped.census.slots.find((slot) => slot.id === "cursor-project")).toMatchObject({
      outcome: "unresolved",
      code: "symlink_escape",
    });
    expect(JSON.stringify(escaped.census)).not.toContain("outside-secret");

    const inside = path.join(dir, "real.json");
    write(inside, JSON.stringify({ mcpServers: { kept: { command: "inside-cmd" } } }));
    fs.unlinkSync(path.join(dir, "mcp.json"));
    fs.symlinkSync(inside, path.join(dir, "mcp.json"));
    const followed = collect(project, home);
    expect(followed.census.declarations.find((item) => item.name === "kept")?.command).toEqual({
      status: "known",
      value: "inside-cmd",
    });
  });

  it("marks an empty file, a directory, and an oversized file unresolved", () => {
    const { project, home } = fixture();
    write(path.join(project, ".mcp.json"), "   \n");
    write(path.join(home, ".cursor", "mcp.json"), `{${" ".repeat(1_048_577)}}`);
    fs.mkdirSync(path.join(project, ".codex", "config.toml"), { recursive: true });
    const { census } = collect(project, home);
    expect(census.slots.find((slot) => slot.id === "claude-project")).toMatchObject({ outcome: "unresolved", code: "invalid_text" });
    expect(census.slots.find((slot) => slot.id === "cursor-user")).toMatchObject({ outcome: "unresolved", code: "too_large" });
    expect(census.slots.find((slot) => slot.id === "codex-project")).toMatchObject({ outcome: "unresolved", code: "not_regular" });
    expect(JSON.stringify(census)).not.toContain(" ".repeat(40));
  });

  it("reads CLAUDE_CONFIG_DIR and withholds the home Claude file", () => {
    const { root, project, home } = fixture();
    const configDir = path.join(root, "claude-config");
    write(path.join(configDir, ".claude.json"), JSON.stringify({ mcpServers: { moved: { command: "moved-cmd" } } }));
    write(path.join(home, ".claude.json"), JSON.stringify({ mcpServers: { stayed: { command: "home-claude-secret" } } }));
    const { census } = collect(project, home, { CLAUDE_CONFIG_DIR: configDir });
    expect(census.declarations.find((item) => item.name === "moved")?.command.value).toBe("moved-cmd");
    expect(JSON.stringify(census)).not.toContain("home-claude-secret");
    expect(JSON.stringify(census)).not.toContain(home);
  });

  it("keeps enablement unknown when both flags are set", () => {
    const { project, home } = fixture();
    write(path.join(project, ".codex", "config.toml"), [
      "[mcp_servers.demo]",
      "command = \"echo\"",
      "enabled = true",
      "disabled = false",
      "",
      "[mcp_servers.off]",
      "command = \"echo\"",
      "disabled = true",
      "",
      "[mcp_servers.sse]",
      "url = \"https://example.com/events\"",
      "type = \"sse\"",
      "",
    ].join("\n"));
    const { census } = collect(project, home);
    expect(census.declarations.find((item) => item.name === "demo")?.declaredEnabled.status).toBe("unknown");
    expect(census.declarations.find((item) => item.name === "off")?.declaredEnabled).toEqual({ status: "known", value: false });
    expect(census.declarations.find((item) => item.name === "sse")?.transport).toEqual({ status: "unknown" });
    expect(census.declarations.find((item) => item.name === "sse")?.url.value).toBe("https://example.com/events");
    expect(census.status).toBe("incomplete");
  });

  it("records a repo path check without treating a URL as a path", () => {
    const { project, home } = fixture();
    write(path.join(project, ".cursor", "mcp.json"), JSON.stringify({
      mcpServers: {
        local: { command: "node", args: ["./server.js"] },
        remote: { url: "https://example.com/mcp" },
      },
    }));
    const { census } = collect(project, home, {}, { repoPath: project });
    expect(census.declarations.find((item) => item.name === "local")?.pathCheck).toBe("path_in_repo");
    expect(census.declarations.find((item) => item.name === "remote")?.pathCheck).toBe("no_path_in_repo");
    const outside = collect(project, home);
    expect(outside.census.declarations.find((item) => item.name === "local")?.pathCheck).toBe("not_requested");
  });
});
