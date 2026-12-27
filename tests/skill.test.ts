import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { packageRoot } from "./helpers.ts";

const skillPath = path.join(packageRoot, "skills", "harness-boundary-mapper", "SKILL.md");

describe("agent skill", () => {
  it("provides model-invoked triggers and a pinned producer procedure", () => {
    const source = fs.readFileSync(skillPath, "utf8");
    expect(source).toMatch(/^---\nname: harness-boundary-mapper\ndescription: .+\n---/);
    expect(source).not.toContain("disable-model-invocation");
    expect(source).toContain("72d4b12a651773b4e361f249da1b276ef7a2fe01");
    expect(source).toContain("node \"$RUNNER/dist/cli.js\"");
    expect(source).toContain("hbm --version");
    expect(source).toContain("not run");
    expect(source).toContain("--target /path/to/base-repo");
    expect(source).toContain("--target /path/to/head-repo");
    expect(source).toContain("--policy /path/to/policy.json");
    expect(source).not.toContain("https://npm.pkg.github.com");
    expect(source).not.toContain("npx --yes");
    expect(source).not.toContain("read:packages");
    expect(source).toContain("skips this step");
    expect(source).toContain("set `HEAD_REF` to `HEAD`");
    expect(source).toContain("names no base ref");
    expect(source).toContain("only when `HEAD_COMMIT` equals");
    expect(source).toContain("git -C \"$REPO\" merge-base");
    expect(source).toContain("git -C \"$REPO\" archive --format=tar");
    expect(source).toContain("git -C \"$REPO\" status --porcelain");
    expect(source).toContain("set -o pipefail");
    expect(source).not.toContain("@{upstream}");
    expect(source).toContain("export-ignore");
    expect(source).toContain("export-subst");
    expect(source).not.toContain("git fetch");
    expect(source).not.toContain("git worktree");
    expect(source).not.toContain("git submodule");
    expect(source).not.toContain("git lfs");
    expect(source).not.toContain("compare --base-dir");
  });

  it("covers evidence limits and exhaustive human reporting", () => {
    const source = fs.readFileSync(skillPath, "utf8");
    expect(source).toContain("Absence of a finding is not proof of absence");
    expect(source).toContain("enforcement: \"not_established\"");
    expect(source).toContain("Account for every semantic delta and every policy violation.");
    expect(source).toContain("No semantic capability changes.");
    expect(source).toContain("[directories | archive | live]");
    expect(source).toContain("uncommitted files were left out");
    expect(fs.existsSync(path.join(packageRoot, "docs", "examples", "policy.json"))).toBe(true);
  });

  it("keeps one skill folder that installers can address by name", () => {
    const source = fs.readFileSync(skillPath, "utf8");
    const name = source.match(/^name: (\S+)$/m)?.[1];
    const description = source.match(/^description: (\S.*)$/m)?.[1];
    expect(name).toBe("harness-boundary-mapper");
    expect(path.basename(path.dirname(skillPath))).toBe(name);
    expect(description).toBeTruthy();
    expect(description!.length).toBeLessThanOrEqual(1024);
    expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8")) as { files: string[] };
    expect(pkg.files).toContain("skills");
    expect(fs.existsSync(path.join(packageRoot, ".claude/skills"))).toBe(false);
    expect(fs.existsSync(path.join(packageRoot, ".agents/skills"))).toBe(false);
    expect(fs.existsSync(path.join(packageRoot, ".cursor/skills"))).toBe(false);
    expect(fs.existsSync(path.join(packageRoot, ".codex/skills"))).toBe(false);
  });

  it("points the Claude Code marketplace at the skill folder", () => {
    const marketplacePath = path.join(packageRoot, ".claude-plugin", "marketplace.json");
    const marketplace = JSON.parse(fs.readFileSync(marketplacePath, "utf8")) as {
      name: string;
      owner: { name: string };
      plugins: Array<{ name: string; source: string }>;
    };
    expect(marketplace.name).toBe("boue-harness-boundary-mapper");
    expect(marketplace.owner.name).toBe("Germain Boue");
    expect(marketplace.plugins).toHaveLength(1);
    const plugin = marketplace.plugins[0];
    expect(plugin.name).toBe("harness-boundary-mapper");
    expect(plugin.source).toBe("./skills/harness-boundary-mapper");
    expect(fs.existsSync(path.join(packageRoot, plugin.source, "SKILL.md"))).toBe(true);
  });

  it("documents a no-token try command before the registry install", () => {
    const readme = fs.readFileSync(path.join(packageRoot, "README.md"), "utf8");
    const section = readme.slice(0, readme.indexOf("## Agent skill"));
    const tryCommand =
      "npx --yes github:boue/harness-boundary-mapper -- --target /path/to/agent-repo --out /tmp/hbm-out";
    expect(section).toContain(tryCommand);
    expect(section).toContain("npm install --save-dev github:boue/harness-boundary-mapper");
    expect(section.indexOf(tryCommand)).toBeLessThan(section.indexOf("read:packages"));
  });

  it("explains how to install the skill for each harness", () => {
    const readme = fs.readFileSync(path.join(packageRoot, "README.md"), "utf8");
    const section = readme.slice(readme.indexOf("## Agent skill"), readme.indexOf("## Why Harness Boundary Mapper exists"));
    expect(section).toContain("npx skills add boue/harness-boundary-mapper --skill harness-boundary-mapper -a claude-code -a codex -a grok");
    expect(section).toContain("npx skills update harness-boundary-mapper");
    expect(section).toContain("npx skills sync -a claude-code -a codex -a grok");
    expect(section).toContain("-a cursor");
    expect(section).toContain("-a gemini-cli");
    expect(section).toContain("-a github-copilot");
    expect(section).toContain("-a opencode");
    expect(section).toContain(".claude/skills/");
    expect(section).toContain("~/.claude/skills/");
    expect(section).toContain(".agents/skills/");
    expect(section).toContain("~/.agents/skills/");
    expect(section).toContain("~/.codex/skills");
    expect(section).toContain("$skill-installer install https://github.com/boue/harness-boundary-mapper/tree/main/skills/harness-boundary-mapper");
    expect(section).toContain("claude plugin marketplace add boue/harness-boundary-mapper");
    expect(section).toContain("claude plugin install harness-boundary-mapper@boue-harness-boundary-mapper");
    expect(section).toContain("/harness-boundary-mapper");
    expect(section).toContain("$harness-boundary-mapper");
    expect(section).toContain("/harness-boundary-mapper:harness-boundary-mapper");
    expect(section).toContain("Node.js 22.20");
    expect(section).not.toContain("72d4b12");
  });
});
