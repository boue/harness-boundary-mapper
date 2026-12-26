import fs from "node:fs";
import path from "node:path";
import { FileBindings } from "./bindings.js";
import { collectCoverage } from "./coverage.js";
import { extractEntryPoints, extractPackageEntryPoints } from "./extractors/entry-points.js";
import { extractNetworkCalls } from "./extractors/network.js";
import { extractPermissionChecks } from "./extractors/permissions.js";
import { extractProcessExecutions } from "./extractors/process.js";
import { extractStateAccess } from "./extractors/state.js";
import { extractToolRegistrations } from "./extractors/tools.js";
import { extractUnsupportedSyntax } from "./extractors/unsupported.js";
import type { ExtractorContext, ExtractorOutput } from "./extractors/shared.js";
import { buildGraph, emitDot } from "./graph.js";
import { compareRecords, diagnosticId, unknownId } from "./identity.js";
import { loadProject, sourceFileRepoPath, syntacticDiagnostics } from "./load-project.js";
import { traceToolCapabilities } from "./reachability.js";
import { writeOutputs } from "./output.js";
import { isInsideRepo, toRepoPath } from "./paths.js";
import type {
  AnalyzeOptions,
  AnalyzeResult,
  Diagnostic,
  Finding,
  Inventory,
  UnknownFinding,
} from "./types.js";
import { AnalyzerAbortError, PRODUCER_VERSION, RECOGNITION_VERSION, SCHEMA_VERSION } from "./types.js";
import { assertValidInventory } from "./validate.js";

function repositoryName(packageJson: Record<string, unknown> | undefined, repoRoot: string): string {
  if (typeof packageJson?.name === "string" && packageJson.name.length > 0) return packageJson.name;
  return path.basename(repoRoot);
}

function runExtractor(name: string, context: ExtractorContext, extract: (context: ExtractorContext) => ExtractorOutput): ExtractorOutput {
  try {
    return extract(context);
  } catch (error) {
    const location = { path: sourceFileRepoPath(context.repoRoot, context.sourceFile), start: 0, end: 0 };
    const evidence = error instanceof Error ? error.message : String(error);
    return {
      findings: [],
      unknowns: [
        {
          id: unknownId({
            reason: "extractor_failure",
            category: "coverage",
            location,
            evidence: `${name}:${evidence}`,
          }),
          reason: "extractor_failure",
          category: "coverage",
          location,
          evidence: `${name}:${evidence}`,
        },
      ],
    };
  }
}

function dedupeFindings(findings: Finding[], unknowns: UnknownFinding[]): Finding[] {
  const byId = new Map<string, Finding>();
  for (const finding of findings) {
    const existing = byId.get(finding.id);
    if (!existing) {
      byId.set(finding.id, finding);
      continue;
    }
    if (existing.evidence !== finding.evidence || existing.status !== finding.status) {
      unknowns.push({
        id: unknownId({
          reason: "conflicting_evidence",
          category: finding.category,
          location: finding.location,
          evidence: `${existing.evidence} <> ${finding.evidence}`,
        }),
        reason: "conflicting_evidence",
        category: finding.category,
        location: finding.location,
        evidence: `${existing.evidence} <> ${finding.evidence}`,
        relatedFindingId: finding.id,
      });
    }
  }
  return [...byId.values()].sort(compareRecords);
}

function dedupeUnknowns(unknowns: UnknownFinding[]): UnknownFinding[] {
  const byId = new Map<string, UnknownFinding>();
  for (const unknown of unknowns) byId.set(unknown.id, unknown);
  return [...byId.values()].sort(compareRecords);
}

function dedupeDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  const byId = new Map<string, Diagnostic>();
  for (const diagnostic of diagnostics) byId.set(diagnostic.id, diagnostic);
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}

function ensureOutputWritable(outputDir: string): void {
  try {
    fs.mkdirSync(outputDir, { recursive: true });
    fs.accessSync(outputDir, fs.constants.W_OK);
  } catch {
    throw new AnalyzerAbortError("output_unwritable", `Output path is unwritable: ${outputDir}`);
  }
}

/**
 * Analyzes one TypeScript repository without executing it and writes inventory artifacts.
 */
export function analyzeRepository(options: AnalyzeOptions): AnalyzeResult {
  const targetPath = path.resolve(options.targetPath);
  const outputDir = path.resolve(options.outputDir);
  if (isInsideRepo(targetPath, outputDir)) {
    throw new AnalyzerAbortError(
      "output_inside_target",
      `Output directory must be outside the analyzed repository: ${outputDir}`,
    );
  }
  ensureOutputWritable(outputDir);
  const loaded = loadProject(targetPath);
  const coverage = collectCoverage(loaded, options.roots ?? []);
  const findings: Finding[] = [];
  const unknowns: UnknownFinding[] = [...coverage.unknowns];
  const diagnostics: Diagnostic[] = [...loaded.configDiagnostics, ...coverage.diagnostics];

  for (const repoPath of loaded.unreadableFiles) {
    coverage.report.unresolved.push({ path: repoPath, reason: "file_unreadable" });
    diagnostics.push({
      id: diagnosticId({
        code: "file_unreadable",
        path: repoPath,
        message: `Source file is unreadable: ${repoPath}`,
      }),
      code: "file_unreadable",
      message: `Source file is unreadable: ${repoPath}`,
      path: repoPath,
      reason: "file_unreadable",
    });
    unknowns.push({
      id: unknownId({
        reason: "file_unreadable",
        category: "coverage",
        location: { path: repoPath, start: 0, end: 0 },
        evidence: repoPath,
      }),
      reason: "file_unreadable",
      category: "coverage",
      location: { path: repoPath, start: 0, end: 0 },
      evidence: repoPath,
    });
  }
  const rootFiles = new Set(coverage.rootFiles);

  const packageEntries = extractPackageEntryPoints(loaded.repoRoot, loaded.packageJson);
  findings.push(...packageEntries.findings);
  unknowns.push(...packageEntries.unknowns);

  for (const sourceFile of coverage.analyzedFiles) {
    const repoPath = toRepoPath(loaded.repoRoot, sourceFile.getFilePath());
    let readable = true;
    try {
      fs.accessSync(sourceFile.getFilePath(), fs.constants.R_OK);
      sourceFile.getFullText();
    } catch {
      readable = false;
    }

    if (!readable) {
      coverage.report.unresolved.push({ path: repoPath, reason: "file_unreadable" });
      diagnostics.push({
        id: diagnosticId({
          code: "file_unreadable",
          path: repoPath,
          message: `Source file is unreadable: ${repoPath}`,
        }),
        code: "file_unreadable",
        message: `Source file is unreadable: ${repoPath}`,
        path: repoPath,
        reason: "file_unreadable",
      });
      unknowns.push({
        id: unknownId({
          reason: "file_unreadable",
          category: "coverage",
          location: { path: repoPath, start: 0, end: 0 },
          evidence: repoPath,
        }),
        reason: "file_unreadable",
        category: "coverage",
        location: { path: repoPath, start: 0, end: 0 },
        evidence: repoPath,
      });
      continue;
    }

    const parseDiagnostics = syntacticDiagnostics(sourceFile);
    if (parseDiagnostics.length > 0) {
      diagnostics.push({
        id: diagnosticId({
          code: "parse_diagnostic",
          path: repoPath,
          message: `Parse diagnostic in ${repoPath}`,
        }),
        code: "parse_diagnostic",
        message: `Parse diagnostic in ${repoPath}`,
        path: repoPath,
        reason: "parse_diagnostic",
      });
      unknowns.push({
        id: unknownId({
          reason: "parse_diagnostic",
          category: "coverage",
          location: { path: repoPath, start: 0, end: sourceFile.getEnd() },
          evidence: parseDiagnostics[0]?.messageText.toString() ?? "parse_diagnostic",
        }),
        reason: "parse_diagnostic",
        category: "coverage",
        location: { path: repoPath, start: 0, end: sourceFile.getEnd() },
        evidence: parseDiagnostics[0]?.messageText.toString() ?? "parse_diagnostic",
      });
    }

    const context: ExtractorContext = {
      repoRoot: loaded.repoRoot,
      sourceFile,
      bindings: new FileBindings(sourceFile),
      rootFiles,
      packageJson: loaded.packageJson,
    };

    const outputs = [
      runExtractor("entryPoints", context, extractEntryPoints),
      runExtractor("toolRegistrations", context, extractToolRegistrations),
      runExtractor("stateAccesses", context, extractStateAccess),
      runExtractor("networkCalls", context, extractNetworkCalls),
      runExtractor("processExecutions", context, extractProcessExecutions),
      runExtractor("permissionChecks", context, extractPermissionChecks),
      runExtractor("unsupported", context, extractUnsupportedSyntax),
    ];

    for (const output of outputs) {
      findings.push(...output.findings);
      unknowns.push(...output.unknowns);
    }
  }

  const entryPoints = dedupeFindings(
    findings.filter((finding) => finding.category === "entryPoint"),
    unknowns,
  );
  const toolRegistrations = dedupeFindings(
    findings.filter((finding) => finding.category === "toolRegistration"),
    unknowns,
  );
  const stateAccesses = dedupeFindings(
    findings.filter((finding) => finding.category === "stateAccess"),
    unknowns,
  );
  const networkCalls = dedupeFindings(
    findings.filter((finding) => finding.category === "networkCall"),
    unknowns,
  );
  const processExecutions = dedupeFindings(
    findings.filter((finding) => finding.category === "processExecution"),
    unknowns,
  );
  const permissionChecks = dedupeFindings(
    findings.filter((finding) => finding.category === "permissionCheck"),
    unknowns,
  );
  const traced = traceToolCapabilities({
    repoRoot: loaded.repoRoot,
    files: coverage.analyzedFiles,
    resolver: loaded.resolver,
    toolRegistrations,
    stateAccesses,
    networkCalls,
    processExecutions,
    permissionChecks,
  });
  unknowns.push(...traced.unknowns);
  const uniqueUnknowns = dedupeUnknowns(unknowns);

  const graph = buildGraph({
    repoRoot: loaded.repoRoot,
    repositoryName: repositoryName(loaded.packageJson, loaded.repoRoot),
    resolver: loaded.resolver,
    files: coverage.analyzedFiles,
    entryPoints,
    toolRegistrations,
    stateAccesses,
    networkCalls,
    processExecutions,
    capabilities: traced.capabilities,
    permissionChecks,
    unknowns: uniqueUnknowns,
  });

  const inventory: Inventory = {
    schemaVersion: SCHEMA_VERSION,
    analyzer: {
      producerVersion: PRODUCER_VERSION,
      recognitionVersion: RECOGNITION_VERSION,
    },
    status:
      uniqueUnknowns.length > 0 ||
      coverage.report.unresolved.length > 0 ||
      diagnostics.some((diagnostic) => diagnostic.code !== "renderer_absent" && diagnostic.code !== "coverage_skipped")
        ? "incomplete"
        : "complete",
    repository: {
      name: repositoryName(loaded.packageJson, loaded.repoRoot),
      path: ".",
    },
    coverage: {
      ...coverage.report,
      unresolved: [...coverage.report.unresolved].sort(
        (left, right) => left.path.localeCompare(right.path) || left.reason.localeCompare(right.reason),
      ),
    },
    entryPoints,
    toolRegistrations,
    stateAccesses,
    networkCalls,
    processExecutions,
    capabilities: traced.capabilities,
    permissionChecks,
    unknowns: uniqueUnknowns,
    diagnostics: dedupeDiagnostics(diagnostics),
    graph,
  };

  const written = writeOutputs(outputDir, inventory, emitDot(graph), { renderSvg: options.renderSvg });
  if (written.diagnostics.length > 0) {
    inventory.diagnostics = dedupeDiagnostics([...inventory.diagnostics, ...written.diagnostics]);
  }

  assertValidInventory(inventory);
  fs.writeFileSync(written.jsonPath, `${JSON.stringify(inventory, null, 2)}\n`, "utf8");

  return {
    inventory,
    jsonPath: written.jsonPath,
    dotPath: written.dotPath,
    renderedPath: written.renderedPath,
  };
}
