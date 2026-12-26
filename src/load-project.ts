import fs from "node:fs";
import path from "node:path";
import { Project, ts, type SourceFile } from "ts-morph";
import { diagnosticId } from "./identity.js";
import { ModuleResolver } from "./module-resolver.js";
import { AnalyzerAbortError, type Diagnostic } from "./types.js";
import { isDeclarationFile, isExcludedPath, isInsideRepo, isSourceFile, toRepoPath } from "./paths.js";

export interface LoadedProject {
  repoRoot: string;
  project: Project;
  packageJson: Record<string, unknown> | undefined;
  tsconfigPath: string | undefined;
  tsconfigFiles: string[];
  configDiagnostics: Diagnostic[];
  resolver: ModuleResolver;
  unreadableFiles: string[];
}

function readJsonFile(filePath: string): Record<string, unknown> | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw) as Record<string, unknown>;
}

function collectSourceFiles(repoRoot: string, directory: string, files: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (isExcludedPath(repoRoot, absolute)) continue;
      collectSourceFiles(repoRoot, absolute, files);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!isSourceFile(absolute) || isDeclarationFile(absolute)) continue;
    if (isExcludedPath(repoRoot, absolute)) continue;
    files.push(absolute);
  }
}

/**
 * Loads a target repository in parse-only mode. Never compiles, emits, installs, or executes it.
 */
export function loadProject(targetPath: string): LoadedProject {
  const repoRoot = path.resolve(targetPath);

  if (!fs.existsSync(repoRoot)) {
    throw new AnalyzerAbortError("target_missing", `Target path does not exist: ${targetPath}`);
  }

  let stats: fs.Stats;
  try {
    stats = fs.statSync(repoRoot);
  } catch {
    throw new AnalyzerAbortError("target_unreadable", `Target path is unreadable: ${targetPath}`);
  }

  if (!stats.isDirectory()) {
    throw new AnalyzerAbortError("target_not_directory", `Target path is not a directory: ${targetPath}`);
  }

  const packageJsonPath = path.join(repoRoot, "package.json");
  const tsconfigPath = path.join(repoRoot, "tsconfig.json");
  let packageJson: Record<string, unknown> | undefined;

  try {
    packageJson = readJsonFile(packageJsonPath);
  } catch {
    throw new AnalyzerAbortError("package_json_invalid", `package.json could not be parsed in ${repoRoot}`);
  }

  const hasTsconfig = fs.existsSync(tsconfigPath);
  let tsconfigFiles: string[] = [];
  let compilerOptions: ts.CompilerOptions = {};
  const configDiagnostics: Diagnostic[] = [];
  if (hasTsconfig) {
    const read = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    if (read.error || !read.config) {
      throw new AnalyzerAbortError("tsconfig_invalid", `tsconfig.json could not be parsed in ${repoRoot}`);
    }
    tsconfigFiles = Array.isArray(read.config.files)
      ? read.config.files.filter((item: unknown): item is string => typeof item === "string")
      : [];
    const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, repoRoot, undefined, tsconfigPath);
    compilerOptions = parsed.options;
    for (const diagnostic of parsed.errors) {
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");
      configDiagnostics.push({
        id: diagnosticId({ code: "tsconfig_diagnostic", path: "tsconfig.json", message }),
        code: "tsconfig_diagnostic",
        message,
        path: "tsconfig.json",
        reason: "unresolved_tsconfig",
      });
    }
  }

  const discovered: string[] = [];
  collectSourceFiles(repoRoot, repoRoot, discovered);

  if (!hasTsconfig && !packageJson && discovered.length === 0) {
    throw new AnalyzerAbortError(
      "project_unloadable",
      `Target repository cannot be loaded: no package.json, tsconfig.json, or source files in ${repoRoot}`,
    );
  }

  const project = new Project({
    tsConfigFilePath: hasTsconfig ? tsconfigPath : undefined,
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: true,
    skipLoadingLibFiles: true,
    compilerOptions: {
      ...compilerOptions,
      allowJs: true,
      noEmit: true,
      skipLibCheck: true,
      maxNodeModuleJsDepth: 0,
    },
  });

  const unreadableFiles: string[] = [];
  for (const file of discovered) {
    if (!isInsideRepo(repoRoot, file)) continue;
    try {
      fs.accessSync(file, fs.constants.R_OK);
      project.addSourceFileAtPathIfExists(file);
    } catch {
      unreadableFiles.push(toRepoPath(repoRoot, file));
    }
  }

  const loadedFiles = project.getSourceFiles().filter((sourceFile) => {
    const filePath = sourceFile.getFilePath();
    return isInsideRepo(repoRoot, filePath) && !isExcludedPath(repoRoot, filePath) && !sourceFile.isDeclarationFile();
  });

  if (loadedFiles.length === 0 && discovered.length === 0 && unreadableFiles.length === 0 && !packageJson) {
    throw new AnalyzerAbortError("project_unloadable", `No analyzable source files were found in ${repoRoot}`);
  }

  return {
    repoRoot,
    project,
    packageJson,
    tsconfigPath: hasTsconfig ? tsconfigPath : undefined,
    tsconfigFiles,
    configDiagnostics,
    resolver: new ModuleResolver(repoRoot, compilerOptions),
    unreadableFiles,
  };
}

/**
 * Returns syntactic parse diagnostics for a source file without executing it.
 */
export function syntacticDiagnostics(sourceFile: SourceFile): ts.Diagnostic[] {
  const program = sourceFile.getProject().getProgram().compilerObject;
  return [...program.getSyntacticDiagnostics(sourceFile.compilerNode)];
}

/**
 * Returns the repository-relative path of a loaded source file.
 */
export function sourceFileRepoPath(repoRoot: string, sourceFile: SourceFile): string {
  return toRepoPath(repoRoot, sourceFile.getFilePath());
}
