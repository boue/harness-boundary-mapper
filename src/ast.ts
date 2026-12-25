import {
  Node,
  SyntaxKind,
  type CallExpression,
  type Expression,
  type SourceFile,
} from "ts-morph";
import { excerpt } from "./fields.js";
import { toRepoPath } from "./paths.js";
import type { SourceLocation } from "./types.js";

/**
 * Returns the repository-relative location of a node.
 */
export function locationOf(node: Node, repoRoot: string): SourceLocation {
  return {
    path: toRepoPath(repoRoot, node.getSourceFile().getFilePath()),
    start: node.getStart(),
    end: node.getEnd(),
  };
}

/**
 * Returns a short evidence excerpt for a node.
 */
export function evidenceOf(node: Node): string {
  return excerpt(node.getText());
}

/**
 * Returns a string literal value when the expression is a static string.
 */
export function staticString(expression: Expression | undefined): string | undefined {
  if (!expression) return undefined;
  if (Node.isStringLiteral(expression) || Node.isNoSubstitutionTemplateLiteral(expression)) {
    return expression.getLiteralText();
  }
  return undefined;
}

/**
 * Returns the identifier or property name used as a callee, when statically visible.
 */
export function calleeName(call: CallExpression): string | undefined {
  const expression = call.getExpression();
  if (Node.isIdentifier(expression)) return expression.getText();
  if (Node.isPropertyAccessExpression(expression)) return expression.getName();
  return undefined;
}

/**
 * Returns the object identifier for a property-access callee such as `fs.readFile`.
 */
export function calleeObjectName(call: CallExpression): string | undefined {
  const expression = call.getExpression();
  if (!Node.isPropertyAccessExpression(expression)) return undefined;
  const object = expression.getExpression();
  if (Node.isIdentifier(object)) return object.getText();
  if (Node.isPropertyAccessExpression(object)) return object.getName();
  return undefined;
}

/**
 * Returns the nearest enclosing function-like declaration, if any.
 */
export function enclosingFunction(node: Node): Node | undefined {
  return node.getFirstAncestor(
    (ancestor) =>
      Node.isFunctionDeclaration(ancestor) ||
      Node.isMethodDeclaration(ancestor) ||
      Node.isFunctionExpression(ancestor) ||
      Node.isArrowFunction(ancestor) ||
      Node.isConstructorDeclaration(ancestor),
  );
}

/**
 * Returns a stable name for a function-like declaration.
 */
export function functionName(fn: Node): string {
  if (Node.isConstructorDeclaration(fn)) return "constructor";
  if (Node.isFunctionDeclaration(fn) || Node.isMethodDeclaration(fn)) {
    return fn.getName() ?? "anonymous";
  }
  const parent = fn.getParent();
  if (Node.isVariableDeclaration(parent)) return parent.getName();
  if (Node.isPropertyAssignment(parent)) return parent.getName();
  return "anonymous";
}

/**
 * Returns true when the call is a dynamic import() expression.
 */
export function isDynamicImportCall(call: CallExpression): boolean {
  return call.getExpression().getKind() === SyntaxKind.ImportKeyword;
}

/**
 * Collects import and export module specifiers from a source file.
 */
export function moduleSpecifiers(sourceFile: SourceFile): Array<{ specifier: string | undefined; node: Node; dynamic: boolean }> {
  const results: Array<{ specifier: string | undefined; node: Node; dynamic: boolean }> = [];

  for (const declaration of sourceFile.getImportDeclarations()) {
    results.push({
      specifier: declaration.getModuleSpecifierValue(),
      node: declaration,
      dynamic: false,
    });
  }

  for (const declaration of sourceFile.getExportDeclarations()) {
    const specifier = declaration.getModuleSpecifierValue();
    if (!specifier) continue;
    results.push({ specifier, node: declaration, dynamic: false });
  }

  for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    if (isDynamicImportCall(call) || calleeName(call) === "require") {
      const argument = call.getArguments()[0];
      const specifier = argument && Node.isExpression(argument) ? staticString(argument) : undefined;
      results.push({
        specifier,
        node: call,
        dynamic: specifier === undefined,
      });
    }
  }

  return results;
}
