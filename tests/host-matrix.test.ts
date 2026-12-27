import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { HOST_MATRIX_VERSION, SLOT_SPECS } from "../src/hosts/matrix.ts";

describe("host matrix", () => {
  it("freezes host-v1 slot ids", () => {
    expect(HOST_MATRIX_VERSION).toBe("host-v1");
    expect(SLOT_SPECS.map((slot) => slot.id)).toEqual([
      "claude-project",
      "claude-user",
      "claude-local",
      "cursor-project",
      "cursor-user",
      "codex-project",
      "codex-user",
    ]);
    expect(SLOT_SPECS.filter((slot) => slot.scope === "local").map((slot) => slot.id)).toEqual(["claude-local"]);
    expect(SLOT_SPECS.filter((slot) => slot.kind === "dedicated").map((slot) => slot.id)).toEqual([
      "claude-project",
      "cursor-project",
      "cursor-user",
    ]);
  });

  it("documents the command, the private output, and the slot list", () => {
    const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8");
    const coverage = fs.readFileSync(new URL("../COVERAGE.md", import.meta.url), "utf8");
    expect(readme).toContain("hbm hosts --project");
    expect(readme).toContain("mode `0600`");
    expect(readme).toContain("does not start those servers");
    expect(readme).toContain("same published command and arguments");
    expect(coverage).toContain("host-v1");
    expect(coverage).toContain("missing_table");
  });
});
