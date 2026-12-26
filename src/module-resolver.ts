import path from "node:path";
import { ts } from "ts-morph";
import { isDeclarationFile, isExcludedPath, isInsideRepo, isSourceFile, toRepoPath } from "./paths.js";

export type ModuleResolution =
  | { kind: "source"; repoPath: string }
  | { kind: "external" }
  | { kind: "excluded" }
  | { kind: "unresolved" };

function matchesPathPattern(specifier: string, pattern: string): boolean {
  const wildcard = pattern.indexOf("*");
  if (wildcard === -1) return specifier === pattern;
  return specifier.startsWith(pattern.slice(0, wildcard)) && specifier.endsWith(pattern.slice(wildcard + 1));
}

export class ModuleResolver {
  constructor(
    private readonly repoRoot: string,
    private readonly compilerOptions: ts.CompilerOptions,
  ) {}

  resolve(fromRepoPath: string, specifier: string): ModuleResolution {
    const fromFile = path.join(this.repoRoot, fromRepoPath);
    const resolved = ts.resolveModuleName(specifier, fromFile, this.compilerOptions, ts.sys).resolvedModule;
    const internal = this.isInternalSpecifier(specifier);
    if (!resolved) return internal ? { kind: "unresolved" } : { kind: "external" };

    const absolute = path.resolve(resolved.resolvedFileName);
    if (!isInsideRepo(this.repoRoot, absolute)) return internal ? { kind: "unresolved" } : { kind: "external" };
    if (isExcludedPath(this.repoRoot, absolute)) return internal ? { kind: "excluded" } : { kind: "external" };
    if (!isSourceFile(absolute) || isDeclarationFile(absolute)) return internal ? { kind: "unresolved" } : { kind: "external" };
    return { kind: "source", repoPath: toRepoPath(this.repoRoot, absolute) };
  }

  private isInternalSpecifier(specifier: string): boolean {
    if (specifier.startsWith(".") || specifier.startsWith("/")) return true;
    return Object.keys(this.compilerOptions.paths ?? {}).some((pattern) => matchesPathPattern(specifier, pattern));
  }
}
