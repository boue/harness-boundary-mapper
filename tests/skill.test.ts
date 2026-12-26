import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { packageRoot } from "./helpers.ts";

const skillPath = path.join(packageRoot, "skills", "harness-boundary-mapper", "SKILL.md");

describe("agent skill", () => {
  it("provides model-invoked triggers and a pinned CLI procedure", () => {
    const source = fs.readFileSync(skillPath, "utf8");
    expect(source).toMatch(/^---\nname: harness-boundary-mapper\ndescription: .+\n---/);
    expect(source).not.toContain("disable-model-invocation");
    expect(source).toContain("npx --yes @boue/harness-boundary-mapper@1.0.1");
    expect(source).toContain("https://npm.pkg.github.com");
    expect(source).toContain("--target /path/to/base-repo");
    expect(source).toContain("--target /path/to/head-repo");
    expect(source).toContain("--policy /path/to/policy.json");
  });

  it("covers evidence limits and exhaustive human reporting", () => {
    const source = fs.readFileSync(skillPath, "utf8");
    expect(source).toContain("Absence of a finding is not proof of absence");
    expect(source).toContain("enforcement: \"not_established\"");
    expect(source).toContain("Account for every semantic delta and every policy violation.");
    expect(fs.existsSync(path.join(packageRoot, "docs", "examples", "policy.json"))).toBe(true);
  });
});
