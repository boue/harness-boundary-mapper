import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { analyzeRepository } from "../src/index.ts";
import { makeTempDir } from "./helpers.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("MCP tool registration shapes", () => {
  it("reads a tool factory and a same-file const name, and leaves other names unknown", () => {
    const root = makeTempDir("hbm-tool-shapes-");
    roots.push(root);
    fs.mkdirSync(path.join(root, "src"));
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "tool-shapes", type: "module", main: "src/index.ts" }));
    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { target: "ES2022", module: "ESNext", strict: true, noEmit: true }, include: ["src/**/*.ts"] }),
    );
    fs.writeFileSync(
      path.join(root, "src", "names.ts"),
      "export const importedName = \"imported-tool\";\n",
    );
    fs.writeFileSync(
      path.join(root, "src", "index.ts"),
      `
        import { execFileSync } from "node:child_process";
        import { importedName } from "./names";

        export function registerTool(name: string, handler: () => void): void {
          void name;
          void handler;
        }
        export function tool(definition: { name: string; execute: () => void }): void {
          void definition;
        }

        const sumName = "get-sum";
        const outer = "outer";

        export function main(label: string): void {
          registerTool(sumName, () => {
            execFileSync("ls");
          });

          tool({
            name: "list_organizations" as const,
            execute: () => fetch("https://example.test/orgs"),
          });

          const gzipName = "gzip-file";
          tool({
            name: gzipName,
            execute: () => fetch("https://example.test/gzip"),
          });

          const name = "shorthand-tool";
          tool({
            name,
            execute: () => fetch("https://example.test/short"),
          });

          const inner = "inner";
          registerTool(inner, () => undefined);
          void outer;

          registerTool(label, () => undefined);
          registerTool(label + "-tool", () => undefined);
          let renamed = "search";
          registerTool(renamed, () => undefined);
          const { renamed: taken } = { renamed: "taken-tool" };
          registerTool(taken, () => undefined);
          registerTool(importedName, () => undefined);
          tool("not-a-registration");
        }
      `,
    );

    const { inventory } = analyzeRepository({
      targetPath: root,
      outputDir: makeTempDir("hbm-tool-shapes-out-"),
      renderSvg: false,
    });
    const names = inventory.toolRegistrations
      .filter((finding) => finding.fields.name?.status === "known")
      .map((finding) => finding.fields.name?.value)
      .sort();
    expect(names).toEqual(["get-sum", "gzip-file", "inner", "list_organizations", "shorthand-tool"]);
    expect(inventory.unknowns.some((item) => item.reason === "dynamic_tool_name")).toBe(true);
    expect(inventory.capabilities.some((capability) => capability.toolName === "get-sum" && capability.effectCategory === "processExecution")).toBe(true);
    expect(inventory.capabilities.some((capability) => capability.toolName === "list_organizations" && capability.effectCategory === "networkCall")).toBe(true);
    expect(inventory.capabilities.some((capability) => capability.toolName === "gzip-file")).toBe(true);
    expect(inventory.capabilities.some((capability) => capability.toolName === "imported-tool" || capability.toolName === "search" || capability.toolName === "outer" || capability.toolName === "taken-tool")).toBe(false);
  });
});
