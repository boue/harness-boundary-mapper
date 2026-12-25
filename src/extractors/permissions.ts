import { Node, SyntaxKind, type IfStatement } from "ts-morph";
import { calleeName, staticString } from "../ast.js";
import { knownField, statusFromFields, unknownField } from "../fields.js";
import { findingFromNode, makeUnknown, type ExtractorContext, type ExtractorOutput } from "./shared.js";

const AUTH_CALLS = new Set(["authorize", "checkPermission", "requirePermission", "can", "assertPermission"]);
const AUTH_MIDDLEWARE = new Set(["authorize", "checkPermission", "requirePermission", "assertPermission", "requireAuthz"]);

function permissionLiteralFromExpression(node: Node): string | undefined {
  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) return node.getLiteralText();
  if (Node.isBinaryExpression(node)) {
    const left = staticString(node.getLeft());
    const right = staticString(node.getRight());
    const leftText = node.getLeft().getText();
    const rightText = node.getRight().getText();
    const mentionsPermission = /role|permission|capability|scope/i.test(`${leftText} ${rightText}`);
    if (!mentionsPermission) return undefined;
    return left ?? right;
  }
  if (Node.isPrefixUnaryExpression(node)) {
    return permissionLiteralFromExpression(node.getOperand());
  }
  if (Node.isParenthesizedExpression(node)) {
    return permissionLiteralFromExpression(node.getExpression());
  }
  if (Node.isCallExpression(node) && AUTH_CALLS.has(calleeName(node) ?? "")) {
    const argument = node.getArguments()[0];
    return argument && Node.isExpression(argument) ? staticString(argument) : undefined;
  }
  return undefined;
}

function recordPermission(
  output: ExtractorOutput,
  context: ExtractorContext,
  node: Node,
  kind: string,
  subject: string | undefined,
): void {
  const fields = {
    check: knownField(kind),
    subject: subject ? knownField(subject) : unknownField("dynamic_permission_subject"),
  };
  const finding = findingFromNode({
    category: "permissionCheck",
    kind,
    status: statusFromFields(fields),
    node,
    repoRoot: context.repoRoot,
    symbol: subject ?? kind,
    fields,
  });
  output.findings.push(finding);
  if (!subject) {
    output.unknowns.push(
      makeUnknown({
        reason: "dynamic_permission_subject",
        category: "permissionCheck",
        node,
        repoRoot: context.repoRoot,
        relatedFindingId: finding.id,
      }),
    );
  }
}

function gatedCallFollows(statement: IfStatement): boolean {
  const thenStatement = statement.getThenStatement();
  return thenStatement.getDescendantsOfKind(SyntaxKind.CallExpression).length > 0 || Node.isCallExpression(thenStatement);
}

/**
 * Inventories explicit authorization guards and permission-literal comparisons.
 */
export function extractPermissionChecks(context: ExtractorContext): ExtractorOutput {
  const output: ExtractorOutput = { findings: [], unknowns: [] };

  for (const call of context.sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const name = calleeName(call);
    if (name && AUTH_CALLS.has(name)) {
      const argument = call.getArguments()[0];
      const subject = argument && Node.isExpression(argument) ? staticString(argument) : undefined;
      recordPermission(output, context, call, name, subject);
      continue;
    }

    if (name === "use") {
      const argument = call.getArguments()[0];
      if (argument && Node.isIdentifier(argument) && AUTH_MIDDLEWARE.has(argument.getText())) {
        recordPermission(output, context, call, "middleware", argument.getText());
      }
    }
  }

  for (const statement of context.sourceFile.getDescendantsOfKind(SyntaxKind.IfStatement)) {
    const subject = permissionLiteralFromExpression(statement.getExpression());
    if (!subject) continue;
    if (!gatedCallFollows(statement)) continue;
    recordPermission(output, context, statement, "permission_literal_guard", subject);
  }

  return output;
}
