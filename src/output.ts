import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { diagnosticId } from "./identity.js";
import type { Diagnostic, Inventory } from "./types.js";
import { AnalyzerAbortError } from "./types.js";

export interface WriteResult {
  jsonPath: string;
  dotPath: string;
  renderedPath?: string;
  diagnostics: Diagnostic[];
}

export interface WriteOptions {
  renderSvg?: boolean;
}

function rendererBinary(): string | undefined {
  if (process.env.HARNESS_BOUNDARY_RENDERER === "absent") return undefined;
  if (process.env.HARNESS_BOUNDARY_DOT) return process.env.HARNESS_BOUNDARY_DOT;
  const probe = spawnSync("dot", ["-V"], { encoding: "utf8" });
  if (probe.status === 0 || probe.stderr?.includes("graphviz") || probe.stdout?.includes("graphviz")) {
    return "dot";
  }
  return undefined;
}

/**
 * Writes JSON and DOT artifacts, and a rendered diagram when Graphviz is available and enabled.
 */
export function writeOutputs(outputDir: string, inventory: Inventory, dot: string, options: WriteOptions = {}): WriteResult {
  try {
    fs.mkdirSync(outputDir, { recursive: true });
    fs.accessSync(outputDir, fs.constants.W_OK);
  } catch {
    throw new AnalyzerAbortError("output_unwritable", `Output path is unwritable: ${outputDir}`);
  }

  const jsonPath = path.join(outputDir, "inventory.json");
  const dotPath = path.join(outputDir, "graph.dot");
  fs.writeFileSync(jsonPath, `${JSON.stringify(inventory, null, 2)}\n`, "utf8");
  fs.writeFileSync(dotPath, dot, "utf8");

  const diagnostics: Diagnostic[] = [];
  if (options.renderSvg === false) return { jsonPath, dotPath, diagnostics };

  const renderer = rendererBinary();
  if (!renderer) {
    diagnostics.push({
      id: diagnosticId({
        code: "renderer_absent",
        path: null,
        message: "Graphviz renderer is absent; DOT remains the diagram source of truth.",
      }),
      code: "renderer_absent",
      message: "Graphviz renderer is absent; DOT remains the diagram source of truth.",
      path: null,
    });
    return { jsonPath, dotPath, diagnostics };
  }

  const renderedPath = path.join(outputDir, "graph.svg");
  const rendered = spawnSync(renderer, ["-Tsvg", dotPath, "-o", renderedPath], { encoding: "utf8" });
  if (rendered.status !== 0) {
    diagnostics.push({
      id: diagnosticId({
        code: "renderer_absent",
        path: null,
        message: "Graphviz renderer failed; DOT remains the diagram source of truth.",
      }),
      code: "renderer_absent",
      message: "Graphviz renderer failed; DOT remains the diagram source of truth.",
      path: null,
    });
    return { jsonPath, dotPath, diagnostics };
  }

  return { jsonPath, dotPath, renderedPath, diagnostics };
}
