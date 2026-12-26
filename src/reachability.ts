import { Node, SyntaxKind, type CallExpression, type Expression, type SourceFile } from "ts-morph";
import { enclosingFunction, functionName } from "./ast.js";
import { unknownId } from "./identity.js";
import type { ModuleResolver } from "./module-resolver.js";
import { toRepoPath } from "./paths.js";
import type { Finding, ToolCapability, UnknownFinding } from "./types.js";

interface FunctionInfo {
  node: Node;
  file: SourceFile;
  repoPath: string;
  name: string;
  key: string;
  label: string;
}

export interface ReachabilityInput {
  repoRoot: string;
  files: SourceFile[];
  resolver: ModuleResolver;
  toolRegistrations: Finding[];
  stateAccesses: Finding[];
  networkCalls: Finding[];
  processExecutions: Finding[];
  permissionChecks: Finding[];
}

export interface ReachabilityResult {
  capabilities: ToolCapability[];
  unknowns: UnknownFinding[];
}

function unknownForFinding(reason: "unresolved_handler" | "ambiguous_tool_registration", finding: Finding): UnknownFinding {
  return {
    id: unknownId({ reason, category: finding.category, location: finding.location, evidence: finding.evidence }),
    reason,
    category: finding.category,
    location: finding.location,
    evidence: finding.evidence,
    relatedFindingId: finding.id,
  };
}

class DefinitionIndex {
  private readonly functions = new Map<string, FunctionInfo>();
  private readonly locals = new Map<string, FunctionInfo[]>();
  private readonly files = new Map<string, SourceFile>();

  constructor(
    private readonly repoRoot: string,
    files: SourceFile[],
    private readonly resolver: ModuleResolver,
  ) {
    for (const file of files) {
      const repoPath = toRepoPath(repoRoot, file.getFilePath());
      this.files.set(repoPath, file);
      const declarations = [
        ...file.getFunctions(),
        ...file.getDescendantsOfKind(SyntaxKind.FunctionExpression),
        ...file.getDescendantsOfKind(SyntaxKind.ArrowFunction),
      ];
      for (const fn of declarations) this.addFunction(file, repoPath, fn);
    }
  }

  registrationHandler(file: SourceFile, finding: Finding): FunctionInfo | undefined {
    const call = file.getDescendantsOfKind(SyntaxKind.CallExpression).find((item) => item.getStart() === finding.location.start);
    if (call) {
      const first = call.getArguments()[0];
      if (first && Node.isObjectLiteralExpression(first)) return this.objectHandler(file, first);
      const args = call.getArguments();
      for (let index = args.length - 1; index >= 1; index -= 1) {
        const expression = args[index];
        if (Node.isIdentifier(expression) || Node.isPropertyAccessExpression(expression) || Node.isFunctionExpression(expression) || Node.isArrowFunction(expression)) {
          return this.resolveExpression(file, expression);
        }
      }
    }

    const object = file.getDescendantsOfKind(SyntaxKind.ObjectLiteralExpression).find((item) => item.getStart() === finding.location.start);
    return object ? this.objectHandler(file, object) : undefined;
  }

  directEffects(functions: FunctionInfo[], findings: Finding[]): Map<string, Finding[]> {
    const result = new Map<string, Finding[]>();
    for (const finding of findings) {
      const file = this.files.get(finding.location.path);
      const descendant = file?.getDescendantAtPos(finding.location.start);
      const owner = descendant ? enclosingFunction(descendant) : undefined;
      const info = owner ? this.functionByNode(owner) : undefined;
      if (!info || !functions.includes(info)) continue;
      const current = result.get(info.key) ?? [];
      current.push(finding);
      result.set(info.key, current);
    }
    return result;
  }

  directCalls(fn: FunctionInfo): { calls: FunctionInfo[]; partial: boolean } {
    const calls = new Map<string, FunctionInfo>();
    let partial = false;
    for (const call of fn.node.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      if (enclosingFunction(call) !== fn.node) continue;
      const expression = call.getExpression();
      if (Node.isIdentifier(expression) || Node.isPropertyAccessExpression(expression)) {
        const resolved = this.resolveExpression(fn.file, expression);
        if (resolved) calls.set(resolved.key, resolved);
        continue;
      }
      if (expression.getKind() !== SyntaxKind.ImportKeyword) partial = true;
    }
    return { calls: [...calls.values()], partial };
  }

  permissionChecks(functions: FunctionInfo[], findings: Finding[]): string[] {
    const ids = new Set<string>();
    for (const finding of findings) {
      const file = this.files.get(finding.location.path);
      const descendant = file?.getDescendantAtPos(finding.location.start);
      const owner = descendant ? enclosingFunction(descendant) : undefined;
      const info = owner ? this.functionByNode(owner) : undefined;
      if (info && functions.includes(info)) ids.add(finding.id);
    }
    return [...ids].sort();
  }

  private addFunction(file: SourceFile, repoPath: string, node: Node): void {
    const name = functionName(node);
    const key = `${repoPath}#${name}@${node.getStart()}`;
    const info: FunctionInfo = { node, file, repoPath, name, key, label: `${repoPath}#${name}` };
    this.functions.set(this.nodeKey(file, node), info);
    this.addToMap(this.locals, `${repoPath}:${name}`, info);

    if (Node.isFunctionDeclaration(node) && node.isExported()) {
      const exportedName = node.isDefaultExport() ? "default" : node.getName();
      if (exportedName) this.addToMap(this.locals, `${repoPath}:export:${exportedName}`, info);
    }
    const parent = node.getParent();
    if (Node.isVariableDeclaration(parent) && parent.getVariableStatement()?.isExported()) {
      this.addToMap(this.locals, `${repoPath}:export:${parent.getName()}`, info);
    }
  }

  private objectHandler(file: SourceFile, object: Node): FunctionInfo | undefined {
    if (!Node.isObjectLiteralExpression(object)) return undefined;
    for (const key of ["handler", "execute", "run", "fn"]) {
      const property = object.getProperty(key);
      if (!property || !Node.isPropertyAssignment(property)) continue;
      const initializer = property.getInitializer();
      if (initializer && (Node.isIdentifier(initializer) || Node.isPropertyAccessExpression(initializer) || Node.isFunctionExpression(initializer) || Node.isArrowFunction(initializer))) {
        return this.resolveExpression(file, initializer);
      }
    }
    return undefined;
  }

  private resolveExpression(file: SourceFile, expression: Expression): FunctionInfo | undefined {
    if (Node.isFunctionExpression(expression) || Node.isArrowFunction(expression)) return this.functionByNode(expression);
    if (Node.isPropertyAccessExpression(expression)) {
      const object = expression.getExpression();
      if (!Node.isIdentifier(object)) return undefined;
      const repoPath = toRepoPath(this.repoRoot, file.getFilePath());
      for (const declaration of file.getImportDeclarations()) {
        if (declaration.getNamespaceImport()?.getText() !== object.getText()) continue;
        const resolution = this.resolver.resolve(repoPath, declaration.getModuleSpecifierValue());
        if (resolution.kind === "source") return this.resolveExport(resolution.repoPath, expression.getName(), new Set());
      }
      return undefined;
    }
    if (!Node.isIdentifier(expression)) return undefined;

    const repoPath = toRepoPath(this.repoRoot, file.getFilePath());
    const local = this.unique(this.locals.get(`${repoPath}:${expression.getText()}`));
    if (local) return local;

    for (const declaration of file.getImportDeclarations()) {
      const module = declaration.getModuleSpecifierValue();
      const resolution = this.resolver.resolve(repoPath, module);
      if (resolution.kind !== "source") continue;
      const defaultImport = declaration.getDefaultImport();
      if (defaultImport?.getText() === expression.getText()) {
        const resolved = this.resolveExport(resolution.repoPath, "default", new Set());
        if (resolved) return resolved;
      }
      for (const named of declaration.getNamedImports()) {
        const localName = named.getAliasNode()?.getText() ?? named.getName();
        if (localName === expression.getText()) {
          const resolved = this.resolveExport(resolution.repoPath, named.getName(), new Set());
          if (resolved) return resolved;
        }
      }
    }
    return undefined;
  }

  private resolveExport(repoPath: string, exportName: string, visited: Set<string>): FunctionInfo | undefined {
    const visitKey = `${repoPath}:${exportName}`;
    if (visited.has(visitKey)) return undefined;
    visited.add(visitKey);
    const file = this.files.get(repoPath);
    if (!file) return undefined;

    const direct = this.unique(this.locals.get(`${repoPath}:export:${exportName}`));
    if (direct) return direct;

    for (const declaration of file.getExportDeclarations()) {
      for (const specifier of declaration.getNamedExports()) {
        const exported = specifier.getAliasNode()?.getText() ?? specifier.getName();
        if (exported !== exportName) continue;
        const module = declaration.getModuleSpecifierValue();
        if (module) {
          const resolution = this.resolver.resolve(repoPath, module);
          if (resolution.kind === "source") {
            const resolved = this.resolveExport(resolution.repoPath, specifier.getName(), visited);
            if (resolved) return resolved;
          }
        } else {
          const resolved = this.unique(this.locals.get(`${repoPath}:${specifier.getName()}`));
          if (resolved) return resolved;
        }
      }
      const module = declaration.getModuleSpecifierValue();
      if (!module || declaration.getNamedExports().length > 0) continue;
      const resolution = this.resolver.resolve(repoPath, module);
      if (resolution.kind === "source") {
        const resolved = this.resolveExport(resolution.repoPath, exportName, visited);
        if (resolved) return resolved;
      }
    }
    return undefined;
  }

  private functionByNode(node: Node): FunctionInfo | undefined {
    return this.functions.get(this.nodeKey(node.getSourceFile(), node));
  }

  private nodeKey(file: SourceFile, node: Node): string {
    return `${file.getFilePath()}:${node.getStart()}`;
  }

  private unique(values: FunctionInfo[] | undefined): FunctionInfo | undefined {
    return values?.length === 1 ? values[0] : undefined;
  }

  private addToMap(map: Map<string, FunctionInfo[]>, key: string, value: FunctionInfo): void {
    const values = map.get(key) ?? [];
    values.push(value);
    map.set(key, values);
  }
}

export function traceToolCapabilities(input: ReachabilityInput): ReachabilityResult {
  const index = new DefinitionIndex(input.repoRoot, input.files, input.resolver);
  const effects = [...input.stateAccesses, ...input.networkCalls, ...input.processExecutions];
  const capabilities: ToolCapability[] = [];
  const unknowns: UnknownFinding[] = [];
  const registrationsByName = new Map<string, Finding[]>();
  for (const registration of input.toolRegistrations) {
    const name = registration.fields.name?.value;
    if (!name) continue;
    const values = registrationsByName.get(name) ?? [];
    values.push(registration);
    registrationsByName.set(name, values);
  }

  for (const [toolName, registrations] of registrationsByName) {
    if (registrations.length > 1) {
      unknowns.push(...registrations.map((registration) => unknownForFinding("ambiguous_tool_registration", registration)));
      continue;
    }
    const registration = registrations[0];
    const file = input.files.find((candidate) => toRepoPath(input.repoRoot, candidate.getFilePath()) === registration.location.path);
    const handler = file ? index.registrationHandler(file, registration) : undefined;
    if (!handler) {
      unknowns.push(unknownForFinding("unresolved_handler", registration));
      continue;
    }

    const queue: Array<{ fn: FunctionInfo; path: FunctionInfo[] }> = [{ fn: handler, path: [handler] }];
    const visited = new Set<string>();
    const traced: FunctionInfo[] = [];
    const found: Array<{ finding: Finding; path: FunctionInfo[] }> = [];
    let partial = false;
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current.fn.key)) continue;
      visited.add(current.fn.key);
      traced.push(current.fn);
      const directEffects = index.directEffects([current.fn], effects).get(current.fn.key) ?? [];
      for (const finding of directEffects) found.push({ finding, path: current.path });
      const direct = index.directCalls(current.fn);
      partial ||= direct.partial;
      for (const next of direct.calls) {
        if (!visited.has(next.key)) queue.push({ fn: next, path: [...current.path, next] });
      }
    }

    const checkFindingIds = index.permissionChecks(traced, input.permissionChecks);
    const presence = checkFindingIds.length > 0 ? "observed" : partial ? "unknown" : "not_observed";
    for (const { finding, path } of found) {
      capabilities.push({
        id: `capability:${registration.id}:${finding.id}`,
        toolName,
        registrationFindingId: registration.id,
        effectFindingId: finding.id,
        effectCategory: finding.category as ToolCapability["effectCategory"],
        reachability: "confirmed",
        traceStatus: partial ? "partial" : "complete",
        witness: [...path.map((fn) => fn.label), `${finding.category}:${finding.location.path}:${finding.location.start}`],
        permission: {
          presence,
          enforcement: partial ? "unknown" : "not_established",
          checkFindingIds,
        },
      });
    }
  }

  return {
    capabilities: capabilities.sort((left, right) => left.id.localeCompare(right.id)),
    unknowns,
  };
}
