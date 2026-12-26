import { Node, SyntaxKind, type ObjectLiteralExpression } from "ts-morph";
import { calleeName, staticString } from "../ast.js";
import { knownField, statusFromFields, unknownField } from "../fields.js";
import { findingFromNode, makeUnknown, type ExtractorContext, type ExtractorOutput } from "./shared.js";

const REGISTER_CALLS = new Set(["registerTool", "addTool", "tool"]);

function objectName(object: ObjectLiteralExpression): { value?: string; dynamic: boolean; node: Node } {
  const property = object.getProperty("name");
  if (!property || !Node.isPropertyAssignment(property)) return { dynamic: true, node: object };
  const initializer = property.getInitializer();
  const value = initializer && Node.isExpression(initializer) ? staticString(initializer) : undefined;
  return { value, dynamic: value === undefined, node: property };
}

function objectHandler(object: ObjectLiteralExpression): string | undefined {
  for (const key of ["handler", "execute", "run", "fn"]) {
    const property = object.getProperty(key);
    if (!property || !Node.isPropertyAssignment(property)) continue;
    const initializer = property.getInitializer();
    if (!initializer) continue;
    if (Node.isIdentifier(initializer) || Node.isPropertyAccessExpression(initializer)) return initializer.getText();
    if (Node.isFunctionExpression(initializer) || Node.isArrowFunction(initializer)) return key;
  }
  return undefined;
}

function recordTool(
  output: ExtractorOutput,
  context: ExtractorContext,
  node: Node,
  kind: string,
  name: string | undefined,
  handler: string | undefined,
): void {
  const fields = {
    name: name ? knownField(name) : unknownField("dynamic_tool_name"),
    handler: handler ? knownField(handler) : unknownField("unrecognized_pattern"),
    site: knownField(kind),
  };
  const finding = findingFromNode({
    category: "toolRegistration",
    kind,
    status: statusFromFields({ name: fields.name, site: fields.site }),
    node,
    repoRoot: context.repoRoot,
    symbol: name ?? handler ?? kind,
    fields,
  });
  output.findings.push(finding);
  if (!name) {
    output.unknowns.push(makeUnknown({
      reason: "dynamic_tool_name",
      category: "toolRegistration",
      node,
      repoRoot: context.repoRoot,
      relatedFindingId: finding.id,
    }));
  }
}

/**
 * Inventories explicit static tool registration patterns.
 */
export function extractToolRegistrations(context: ExtractorContext): ExtractorOutput {
  const output: ExtractorOutput = { findings: [], unknowns: [] };

  for (const call of context.sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const name = calleeName(call);
    if (!name || !REGISTER_CALLS.has(name)) continue;

    const args = call.getArguments();
    if (name === "tool") {
      const expression = call.getExpression();
      if (!Node.isPropertyAccessExpression(expression)) continue;
    }

    const first = args[0];
    if (first && Node.isObjectLiteralExpression(first)) {
      const toolName = objectName(first);
      recordTool(output, context, call, name, toolName.value, objectHandler(first));
      continue;
    }

    if (first && Node.isExpression(first)) {
      const literal = staticString(first);
      let handler: string | undefined;
      for (let index = args.length - 1; index >= 1 && !handler; index -= 1) {
        const handlerArg = args[index];
        if (Node.isIdentifier(handlerArg) || Node.isPropertyAccessExpression(handlerArg)) handler = handlerArg.getText();
        else if (Node.isFunctionExpression(handlerArg) || Node.isArrowFunction(handlerArg)) handler = "anonymous";
      }
      recordTool(output, context, call, name, literal, handler);
    }
  }

  for (const property of context.sourceFile.getDescendantsOfKind(SyntaxKind.PropertyAssignment)) {
    if (property.getName() !== "tools") continue;
    const initializer = property.getInitializer();
    if (!initializer || !Node.isArrayLiteralExpression(initializer)) {
      if (initializer) {
        output.unknowns.push(
          makeUnknown({
            reason: "unrecognized_pattern",
            category: "toolRegistration",
            node: property,
            repoRoot: context.repoRoot,
          }),
        );
      }
      continue;
    }
    for (const element of initializer.getElements()) {
      if (!Node.isObjectLiteralExpression(element)) {
        output.unknowns.push(
          makeUnknown({
            reason: "dynamic_tool_name",
            category: "toolRegistration",
            node: element,
            repoRoot: context.repoRoot,
          }),
        );
        continue;
      }
      const toolName = objectName(element);
      recordTool(output, context, element, "tools_array", toolName.value, objectHandler(element));
    }
  }

  return output;
}
