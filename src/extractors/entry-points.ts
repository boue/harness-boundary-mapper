import fs from "node:fs";
import path from "node:path";
import { Node, SyntaxKind } from "ts-morph";
import { knownField, unknownField } from "../fields.js";
import { isTestOrStoryFile, toRepoPath } from "../paths.js";
import { findingFromNode, makeFinding, type ExtractorContext, type ExtractorOutput } from "./shared.js";

function packageLocation(repoRoot: string): { path: string; start: number; end: number } {
  const packagePath = path.join(repoRoot, "package.json");
  const text = fs.existsSync(packagePath) ? fs.readFileSync(packagePath, "utf8") : "";
  return { path: "package.json", start: 0, end: text.length };
}

function resolveDeclaredTarget(repoRoot: string, declared: string): string | undefined {
  const cleaned = declared.replace(/^\.\//, "");
  const candidates = [cleaned, `${cleaned}.ts`, `${cleaned}.js`, path.join(cleaned, "index.ts")];
  for (const candidate of candidates) {
    const absolute = path.join(repoRoot, candidate);
    if (fs.existsSync(absolute) && fs.statSync(absolute).isFile()) {
      return toRepoPath(repoRoot, absolute);
    }
  }
  return undefined;
}

function collectDeclaredTargets(packageJson: Record<string, unknown> | undefined): Array<{ kind: string; target: string }> {
  if (!packageJson) return [];
  const declared: Array<{ kind: string; target: string }> = [];
  if (typeof packageJson.main === "string") declared.push({ kind: "package_main", target: packageJson.main });
  if (typeof packageJson.module === "string") declared.push({ kind: "package_module", target: packageJson.module });
  if (typeof packageJson.bin === "string") declared.push({ kind: "package_bin", target: packageJson.bin });
  if (packageJson.bin && typeof packageJson.bin === "object") {
    for (const target of Object.values(packageJson.bin as Record<string, unknown>)) {
      if (typeof target === "string") declared.push({ kind: "package_bin", target });
    }
  }
  collectExports(packageJson.exports, declared);
  return declared;
}

function collectExports(value: unknown, declared: Array<{ kind: string; target: string }>): void {
  if (typeof value === "string") {
    declared.push({ kind: "package_exports", target: value });
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectExports(item, declared);
    return;
  }
  if (value && typeof value === "object") {
    for (const nested of Object.values(value as Record<string, unknown>)) collectExports(nested, declared);
  }
}

/**
 * Records package-level entry declarations once per analysis.
 */
export function extractPackageEntryPoints(
  repoRoot: string,
  packageJson: Record<string, unknown> | undefined,
): ExtractorOutput {
  const output: ExtractorOutput = { findings: [], unknowns: [] };
  const location = packageLocation(repoRoot);

  for (const declared of collectDeclaredTargets(packageJson)) {
    const resolved = resolveDeclaredTarget(repoRoot, declared.target);
    const fields = {
      target: resolved ? knownField(resolved) : unknownField("dynamic_entry_target"),
      declared: knownField(declared.target),
    };
    const finding = makeFinding({
      category: "entryPoint",
      kind: declared.kind,
      status: resolved ? "known" : "unknown",
      location,
      evidence: `${declared.kind}:${declared.target}`,
      symbol: resolved ?? declared.target,
      fields,
    });
    output.findings.push(finding);
    if (!resolved) {
      output.unknowns.push({
        id: `unknown:${finding.id}:dynamic_entry_target`,
        reason: "dynamic_entry_target",
        category: "entryPoint",
        location,
        evidence: `${declared.kind}:${declared.target}`,
        relatedFindingId: finding.id,
      });
    }
  }

  return output;
}

/**
 * Inventories exported startup functions, CLI bootstrap, and HTTP listen sites in root files.
 */
export function extractEntryPoints(context: ExtractorContext): ExtractorOutput {
  const output: ExtractorOutput = { findings: [], unknowns: [] };
  const repoPath = toRepoPath(context.repoRoot, context.sourceFile.getFilePath());
  if (isTestOrStoryFile(repoPath)) return output;
  if (!context.rootFiles.has(repoPath)) return output;

  output.findings.push(
    findingFromNode({
      category: "entryPoint",
      kind: "root_file",
      status: "known",
      node: context.sourceFile,
      repoRoot: context.repoRoot,
      symbol: repoPath,
      fields: { target: knownField(repoPath) },
    }),
  );

  for (const statement of context.sourceFile.getFunctions()) {
    if (!statement.isExported()) continue;
    const name = statement.getName();
    if (name !== "main" && name !== "cli" && name !== "start") continue;
    output.findings.push(
      findingFromNode({
        category: "entryPoint",
        kind: "exported_startup",
        status: "known",
        node: statement,
        repoRoot: context.repoRoot,
        symbol: name,
        fields: { name: knownField(name), target: knownField(repoPath) },
      }),
    );
  }

  const argvAccess = context.sourceFile.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression).find((node) => {
    return node.getText() === "process.argv";
  });
  if (argvAccess) {
    output.findings.push(
      findingFromNode({
        category: "entryPoint",
        kind: "cli_bootstrap",
        status: "known",
        node: argvAccess,
        repoRoot: context.repoRoot,
        symbol: "process.argv",
        fields: { target: knownField(repoPath) },
      }),
    );
  }

  for (const call of context.sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const expression = call.getExpression();
    const name = Node.isIdentifier(expression)
      ? expression.getText()
      : Node.isPropertyAccessExpression(expression)
        ? expression.getName()
        : undefined;
    if (name !== "listen" && name !== "createServer") continue;
    output.findings.push(
      findingFromNode({
        category: "entryPoint",
        kind: "http_listen",
        status: "known",
        node: call,
        repoRoot: context.repoRoot,
        symbol: name,
        fields: { target: knownField(repoPath), api: knownField(name) },
      }),
    );
  }

  return output;
}
