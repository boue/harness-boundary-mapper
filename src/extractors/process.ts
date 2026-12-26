import { Node, SyntaxKind, type CallExpression } from "ts-morph";
import { staticString } from "../ast.js";
import { knownField, statusFromFields, unknownField } from "../fields.js";
import { findingFromNode, makeUnknown, type ExtractorContext, type ExtractorOutput } from "./shared.js";

const CHILD_PROCESS_OPERATIONS = new Set([
  "exec",
  "execSync",
  "spawn",
  "spawnSync",
  "execFile",
  "execFileSync",
  "fork",
]);

function staticArguments(call: CallExpression, operation: string): string | undefined {
  if (operation === "exec" || operation === "execSync") return "[]";
  const argument = call.getArguments()[1];
  if (!argument) return "[]";
  if (operation === "fork" && Node.isObjectLiteralExpression(argument)) return "[]";
  if (!Node.isArrayLiteralExpression(argument)) return undefined;
  const values: string[] = [];
  for (const element of argument.getElements()) {
    if (!Node.isExpression(element)) return undefined;
    const value = staticString(element);
    if (value === undefined) return undefined;
    values.push(value);
  }
  return JSON.stringify(values);
}

function staticShell(call: CallExpression): { value: string; dynamic: boolean } {
  for (const argument of call.getArguments().slice(1)) {
    if (!Node.isObjectLiteralExpression(argument)) continue;
    const property = argument.getProperty("shell");
    if (!property || !Node.isPropertyAssignment(property)) continue;
    const initializer = property.getInitializer();
    if (!initializer) continue;
    if (Node.isTrueLiteral(initializer) || Node.isFalseLiteral(initializer)) {
      return { value: initializer.getText(), dynamic: false };
    }
    if (Node.isExpression(initializer)) {
      const value = staticString(initializer);
      return value === undefined ? { value: "", dynamic: true } : { value, dynamic: false };
    }
  }
  return { value: "unspecified", dynamic: false };
}

export function extractProcessExecutions(context: ExtractorContext): ExtractorOutput {
  const output: ExtractorOutput = { findings: [], unknowns: [] };

  for (const call of context.sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const api = context.bindings.resolveCall(call);
    if (!api) continue;
    const childProcess = api.module === "child_process" && CHILD_PROCESS_OPERATIONS.has(api.exportName);
    const execa = api.module === "execa" && (api.exportName === "default" || api.exportName === "execa");
    if (!childProcess && !execa) continue;

    const operation = childProcess ? api.exportName : "execa";
    const commandArgument = call.getArguments()[0];
    const command = commandArgument && Node.isExpression(commandArgument) ? staticString(commandArgument) : undefined;
    const args = staticArguments(call, operation);
    const shell = staticShell(call);
    const fields = {
      runner: knownField(childProcess ? "child_process" : "execa"),
      operation: knownField(operation),
      command: command ? knownField(command) : unknownField("dynamic_command"),
      arguments: args ? knownField(args) : unknownField("dynamic_command"),
      shell: shell.dynamic ? unknownField("dynamic_command") : knownField(shell.value),
    };
    const finding = findingFromNode({
      category: "processExecution",
      kind: operation,
      status: statusFromFields(fields),
      node: call,
      repoRoot: context.repoRoot,
      symbol: operation,
      fields,
    });
    output.findings.push(finding);
    if (!command || !args || shell.dynamic) {
      output.unknowns.push(makeUnknown({
        reason: "dynamic_command",
        category: "processExecution",
        node: call,
        repoRoot: context.repoRoot,
        relatedFindingId: finding.id,
      }));
    }
  }

  return output;
}
