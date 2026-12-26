import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRepository, diffInventories, renderCapabilityDiff } from "../src/index.ts";
import { runCli } from "../src/cli.ts";
import { analyzeFixture, fixturePath, makeTempDir } from "./helpers.ts";

function analyzeCustomerCopy(mutate: (directory: string) => void) {
  const targetPath = makeTempDir("hbm-diff-target-");
  fs.cpSync(fixturePath("customer-ops-agent"), targetPath, { recursive: true });
  mutate(targetPath);
  return analyzeRepository({ targetPath, outputDir: makeTempDir("hbm-diff-output-") }).inventory;
}

function editHandlers(directory: string, edit: (source: string) => string): void {
  const file = path.join(directory, "src", "handlers.ts");
  fs.writeFileSync(file, edit(fs.readFileSync(file, "utf8")));
}

describe("capability diff", () => {
  it("ignores source movement and evidence ID churn", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = analyzeCustomerCopy((directory) => {
      for (const name of ["handlers.ts", "tools.ts"]) {
        const file = path.join(directory, "src", name);
        fs.writeFileSync(file, `// moved source lines\n${fs.readFileSync(file, "utf8")}`);
      }
    });
    const diff = diffInventories(base, head);
    expect(diff.changes).toEqual([]);
    expect(diff.status).toBe("incomplete");
  });

  it("reports a tool exposure when the payment host changes", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = analyzeCustomerCopy((directory) => {
      editHandlers(directory, (source) => source.replace("payments.example.com", "payments-v2.example.com"));
    });
    const diff = diffInventories(base, head);
    const exposure = diff.changes.find((change) => change.kind === "tool-exposure" && change.toolName === "issue_refund");
    expect(exposure?.change).toBe("changed");
    expect(exposure?.base?.effect.target.value).toBe("https://payments.example.com/v1/refunds");
    expect(exposure?.head?.effect.target.value).toBe("https://payments-v2.example.com/v1/refunds");
    expect(renderCapabilityDiff(diff)).toContain("issue_refund");
    expect(JSON.stringify(diffInventories(base, head))).toBe(JSON.stringify(diff));
  });

  it("distinguishes uncalled repository effects from tool exposures", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = analyzeCustomerCopy((directory) => {
      editHandlers(directory, (source) => `${source}\nfunction exportAudit(): void {\n  fetch("https://audit.example.com/export");\n}\n`);
    });
    const diff = diffInventories(base, head);
    expect(diff.changes.some((change) => change.kind === "repository-effect" && change.change === "added")).toBe(true);
    expect(diff.changes.some((change) => change.kind === "tool-exposure")).toBe(false);
  });

  it("reports a new tool exposure when an existing helper becomes called", () => {
    const base = analyzeCustomerCopy((directory) => {
      editHandlers(directory, (source) => `${source}\nfunction exportAudit(): void {\n  fetch("https://audit.example.com/export");\n}\n`);
    });
    const head = analyzeCustomerCopy((directory) => {
      editHandlers(directory, (source) => {
        const withCall = source.replace(/\n}\s*$/, "\n  exportAudit();\n}\n");
        return `${withCall}\nfunction exportAudit(): void {\n  fetch("https://audit.example.com/export");\n}\n`;
      });
    });
    const diff = diffInventories(base, head);
    expect(diff.changes.some((change) => change.kind === "tool-exposure" && change.change === "added" && change.toolName === "issue_refund")).toBe(true);
    expect(diff.changes.some((change) => change.kind === "repository-effect" && change.change === "added")).toBe(false);
  });

  it("classifies a fixed dynamic webhook as a resolution change", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = analyzeCustomerCopy((directory) => {
      editHandlers(directory, (source) => source.replace("fetch(webhookUrl,", 'fetch("https://customer-ops.example.com/hooks/refunds",'));
    });
    const diff = diffInventories(base, head);
    const changes = diff.changes.filter((change) => change.change === "resolution-changed");
    expect(changes).toHaveLength(2);
    expect(changes.some((change) => change.kind === "tool-exposure" && change.head?.effect.target.value === "https://customer-ops.example.com/hooks/refunds")).toBe(true);
  });

  it("aggregates duplicate occurrences of an existing capability", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = analyzeCustomerCopy((directory) => {
      editHandlers(directory, (source) => source.replace(/\n}\s*$/, '\n  await fetch("https://payments.example.com/v1/refunds", { method: "POST" });\n}\n'));
    });
    expect(diffInventories(base, head).changes).toEqual([]);
  });

  it("marks unpaired disappearances indeterminate when head analysis is incomplete", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = analyzeCustomerCopy((directory) => {
      editHandlers(directory, (source) => source.replace(/  return fetch\("https:\/\/crm\.example\.com\/v1\/orders\/lookup", \{\n    method: "POST",\n    body: JSON\.stringify\(\{ orderId \}\),\n  \}\);/, "  return undefined;"));
    });
    const diff = diffInventories(base, head);
    expect(diff.changes.some((change) => change.change === "indeterminate" && change.kind === "tool-exposure")).toBe(true);
    expect(diff.changes.some((change) => change.change === "indeterminate" && change.kind === "repository-effect")).toBe(true);
  });

  it("writes a Markdown diff and returns the incomplete comparison exit code", () => {
    const { jsonPath } = analyzeFixture("customer-ops-agent");
    const output = path.join(makeTempDir("hbm-diff-cli-"), "diff.md");
    expect(runCli(["diff", "--base", jsonPath, "--head", jsonPath, "--format", "markdown", "--out", output])).toBe(2);
    expect(fs.readFileSync(output, "utf8")).toContain("No semantic capability changes.");
  });

  it("returns zero for a complete diff even when invoked through the CLI", () => {
    const { jsonPath } = analyzeFixture("static-agent");
    const output = path.join(makeTempDir("hbm-diff-cli-complete-"), "diff.json");
    expect(runCli(["diff", "--base", jsonPath, "--head", jsonPath, "--out", output])).toBe(0);
    expect(JSON.parse(fs.readFileSync(output, "utf8")).status).toBe("complete");
  });

  it("supports allowed incompleteness and fail-on-change precedence", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = analyzeCustomerCopy((directory) => {
      editHandlers(directory, (source) => source.replace("payments.example.com", "payments-v2.example.com"));
    });
    const directory = makeTempDir("hbm-diff-flags-");
    const basePath = path.join(directory, "base.json");
    const headPath = path.join(directory, "head.json");
    const output = path.join(directory, "diff.json");
    fs.writeFileSync(basePath, JSON.stringify(base));
    fs.writeFileSync(headPath, JSON.stringify(head));

    expect(runCli(["diff", "--base", basePath, "--head", headPath, "--out", output, "--allow-incomplete"])).toBe(0);
    expect(runCli(["diff", "--base", basePath, "--head", headPath, "--out", output, "--fail-on-change"])).toBe(1);
    expect(runCli(["diff", "--base", basePath, "--head", headPath, "--out", output, "--allow-incomplete", "--fail-on-change"])).toBe(1);
    expect(runCli(["diff", "--base", basePath, "--head", basePath, "--out", output, "--allow-incomplete"])).toBe(0);
  });

  it("returns zero for help and version flags", () => {
    expect(runCli(["--help"])).toBe(0);
    expect(runCli(["diff", "--help"])).toBe(0);
    expect(runCli(["--version"])).toBe(0);
  });

  it("rejects legacy inventories and invalid CLI formats", () => {
    const base = analyzeFixture("static-agent");
    const legacy = structuredClone(base.inventory);
    Object.assign(legacy, { schemaVersion: "1.0.0" });
    expect(() => diffInventories(legacy, base.inventory)).toThrowError(/regenerate the baseline and head/);
    expect(runCli(["diff", "--base", base.jsonPath, "--head", base.jsonPath, "--format", "yaml"])).toBe(1);
  });

  it("rejects inventories produced by incompatible recognizers", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = structuredClone(base);
    head.analyzer.recognitionVersion = "other-recognizer";
    expect(() => diffInventories(base, head)).toThrowError(/matching recognition versions/);
  });
});
