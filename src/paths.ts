import path from "node:path";

const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
]);

const EXCLUDED_DIR_NAMES = new Set([
  "node_modules",
  ".git",
  ".worktrees",
  ".next",
  "dist",
  "build",
  "out",
  "coverage",
]);

/**
 * Converts a host path into a repository-relative POSIX path.
 */
export function toRepoPath(repoRoot: string, absolutePath: string): string {
  const relative = path.relative(repoRoot, absolutePath);
  return relative.split(path.sep).join("/");
}

/**
 * Resolves a repository-relative or absolute path and normalizes `.` and `..`.
 */
export function resolveInsideRepo(repoRoot: string, candidate: string): string {
  return path.resolve(repoRoot, candidate);
}

/**
 * Returns true when the absolute path stays inside the repository after normalization.
 */
export function isInsideRepo(repoRoot: string, absolutePath: string): boolean {
  const relative = path.relative(repoRoot, absolutePath);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * Returns true when the path uses a supported source extension.
 */
export function isSourceFile(filePath: string): boolean {
  return SOURCE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/**
 * Returns true when any path segment is an excluded directory name.
 */
export function isExcludedPath(repoRoot: string, absolutePath: string): boolean {
  const relative = toRepoPath(repoRoot, absolutePath);
  if (relative.startsWith("..")) return true;
  return relative.split("/").some((segment) => EXCLUDED_DIR_NAMES.has(segment));
}

/**
 * Returns true when the file looks like a generated declaration file.
 */
export function isDeclarationFile(filePath: string): boolean {
  return filePath.endsWith(".d.ts") || filePath.endsWith(".d.mts") || filePath.endsWith(".d.cts");
}

/**
 * Returns true when the path is a test or story file that must not count as an entry point.
 */
export function isTestOrStoryFile(repoPath: string): boolean {
  const base = repoPath.split("/").pop() ?? repoPath;
  return (
    /\.(test|spec|stories)\.[cm]?[jt]sx?$/.test(base) ||
    repoPath.includes("/__tests__/") ||
    repoPath.includes("/tests/")
  );
}

export { SOURCE_EXTENSIONS, EXCLUDED_DIR_NAMES };
