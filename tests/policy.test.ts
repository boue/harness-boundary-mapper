import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRepository, diffInventories, evaluatePolicy, loadPolicyFile } from "../src/index.ts";
import { runCli } from "../src/cli.ts";
import type { PolicyFile } from "../src/policy.ts";
import { analyzeFixture, fixturePath, makeTempDir } from "./helpers.ts";

function analyzeCopy(fixture: string, mutate: (directory: string) => void) {
  const targetPath = makeTempDir("hbm-policy-target-");
  fs.cpSync(fixturePath(fixture), targetPath, { recursive: true });
  mutate(targetPath);
  return analyzeRepository({ targetPath, outputDir: makeTempDir("hbm-policy-output-") }).inventory;
}

function writeJson(filePath: string, value: unknown): void {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

const processPolicy: PolicyFile = {
  version: "1.0.0",
  rules: [{
    id: "no-new-process-execution",
    message: "New process execution requires review",
    change: "added",
    effectCategory: "processExecution",
  }],
};

const paymentPolicy: PolicyFile = {
  version: "1.0.0",
  rules: [{
    id: "payment-requires-permission",
    message: "Payment effects require permission evidence",
    change: "any",
    kind: "tool-exposure",
    effectCategory: "networkCall",
    targetIncludes: "payments",
    requirePermission: "observed",
  }],
};

describe("capability policy", () => {
  it("fails added process execution and returns exit one through the CLI", () => {
    const base = analyzeFixture("process-agent").inventory;
    const head = analyzeCopy("process-agent", (directory) => {
      const file = path.join(directory, "src", "index.ts");
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace('  customers.post("/sync");', '  customers.post("/sync");\n  run("deploy");'));
    });
    const diff = diffInventories(base, head);
    const result = evaluatePolicy(diff, processPolicy);
    expect(result.status).toBe("failed");
    expect(result.violations.some((violation) => violation.ruleId === "no-new-process-execution")).toBe(true);

    const directory = makeTempDir("hbm-policy-cli-");
    const basePath = path.join(directory, "base.json");
    const headPath = path.join(directory, "head.json");
    const policyPath = path.join(directory, "policy.json");
    const output = path.join(directory, "diff.json");
    writeJson(basePath, base);
    writeJson(headPath, head);
    writeJson(policyPath, processPolicy);
    expect(runCli(["diff", "--base", basePath, "--head", headPath, "--policy", policyPath, "--allow-incomplete", "--out", output])).toBe(1);
    expect(JSON.parse(fs.readFileSync(output, "utf8")).policy.status).toBe("failed");
  });

  it("requires permission evidence for changed payment exposures", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = analyzeCopy("customer-ops-agent", (directory) => {
      const file = path.join(directory, "src", "handlers.ts");
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("payments.example.com", "payments-v2.example.com"));
    });
    expect(evaluatePolicy(diffInventories(base, head), paymentPolicy).status).toBe("failed");
  });

  it("passes payment policy when permission evidence is observed", () => {
    const base = analyzeFixture("customer-ops-agent").inventory;
    const head = analyzeCopy("customer-ops-agent", (directory) => {
      const file = path.join(directory, "src", "handlers.ts");
      const source = fs.readFileSync(file, "utf8")
        .replace("payments.example.com", "payments-v2.example.com")
        .replace("export async function issueRefund(orderId: string, amount: number, webhookUrl: string): Promise<void> {", 'export async function issueRefund(orderId: string, amount: number, webhookUrl: string): Promise<void> {\n  checkPermission("refunds.create");');
      fs.writeFileSync(file, source);
    });
    expect(evaluatePolicy(diffInventories(base, head), paymentPolicy).status).toBe("passed");
  });

  it("rejects invalid policy documents", () => {
    const file = path.join(makeTempDir("hbm-policy-invalid-"), "policy.json");
    writeJson(file, { version: "1.0.0", rules: [{ id: "bad", change: "added", unexpected: true }] });
    expect(() => loadPolicyFile(file)).toThrowError(/Policy file is invalid/);
  });
});
