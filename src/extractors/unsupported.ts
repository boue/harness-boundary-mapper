import { Node, SyntaxKind } from "ts-morph";
import { calleeName } from "../ast.js";
import { makeUnknown, type ExtractorContext, type ExtractorOutput } from "./shared.js";

/**
 * Marks eval, Function constructors, and other unsupported dynamic execution as unknown.
 */
export function extractUnsupportedSyntax(context: ExtractorContext): ExtractorOutput {
  const output: ExtractorOutput = { findings: [], unknowns: [] };

  for (const call of context.sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const name = calleeName(call);
    if (name === "eval") {
      output.unknowns.push(
        makeUnknown({
          reason: "unsupported_syntax",
          category: "coverage",
          node: call,
          repoRoot: context.repoRoot,
        }),
      );
    }
  }

  for (const expression of context.sourceFile.getDescendantsOfKind(SyntaxKind.NewExpression)) {
    const callee = expression.getExpression();
    if (Node.isIdentifier(callee) && callee.getText() === "Function") {
      output.unknowns.push(
        makeUnknown({
          reason: "unsupported_syntax",
          category: "coverage",
          node: expression,
          repoRoot: context.repoRoot,
        }),
      );
    }
  }

  return output;
}
