import {
  Node,
  SyntaxKind,
  type BindingPattern,
  type Expression,
  type ObjectLiteralExpression,
  type VariableDeclarationList,
} from "ts-morph";
import { calleeName } from "../ast.js";
import { knownField, statusFromFields, unknownField } from "../fields.js";
import { findingFromNode, makeUnknown, type ExtractorContext, type ExtractorOutput } from "./shared.js";

const REGISTER_CALLS = new Set(["registerTool", "addTool", "tool"]);
const HANDLER_KEYS = ["handler", "execute", "run", "fn"];

function literalText(expression: Expression | undefined): string | undefined {
  if (!expression) return undefined;
  if (Node.isParenthesizedExpression(expression) || Node.isAsExpression(expression) || Node.isSatisfiesExpression(expression)) {
    return literalText(expression.getExpression());
  }
  if (Node.isStringLiteral(expression) || Node.isNoSubstitutionTemplateLiteral(expression)) return expression.getLiteralText();
  return undefined;
}

function patternBinds(pattern: BindingPattern, name: string): boolean {
  for (const element of pattern.getElements()) {
    if (!Node.isBindingElement(element)) continue;
    const bound = element.getNameNode();
    if (Node.isIdentifier(bound) && bound.getText() === name) return true;
    if ((Node.isObjectBindingPattern(bound) || Node.isArrayBindingPattern(bound)) && patternBinds(bound, name)) return true;
  }
  return false;
}

function bindingText(list: VariableDeclarationList, name: string): string | undefined | "stop" {
  for (const declaration of list.getDeclarations()) {
    const bound = declaration.getNameNode();
    if ((Node.isObjectBindingPattern(bound) || Node.isArrayBindingPattern(bound)) && patternBinds(bound, name)) return "stop";
    if (!Node.isIdentifier(bound) || bound.getText() !== name) continue;
    if (list.getDeclarationKind() !== "const") return "stop";
    return literalText(declaration.getInitializer()) ?? "stop";
  }
  return undefined;
}

function importBinds(statement: Node, name: string): boolean {
  if (!Node.isImportDeclaration(statement)) return false;
  if (statement.getDefaultImport()?.getText() === name || statement.getNamespaceImport()?.getText() === name) return true;
  return statement.getNamedImports().some((element) => (element.getAliasNode()?.getText() ?? element.getName()) === name);
}

function parameterBinds(scope: Node, name: string): boolean {
  if (
    !Node.isFunctionDeclaration(scope) &&
    !Node.isMethodDeclaration(scope) &&
    !Node.isConstructorDeclaration(scope) &&
    !Node.isFunctionExpression(scope) &&
    !Node.isArrowFunction(scope) &&
    !Node.isGetAccessorDeclaration(scope) &&
    !Node.isSetAccessorDeclaration(scope)
  ) {
    return false;
  }
  return scope.getParameters().some((parameter) => {
    const bound = parameter.getNameNode();
    if (Node.isIdentifier(bound)) return bound.getText() === name;
    return (Node.isObjectBindingPattern(bound) || Node.isArrayBindingPattern(bound)) && patternBinds(bound, name);
  });
}

/**
 * Resolves a tool name only from a string literal or one same-file const string.
 * A let, a parameter, an import, or any other expression stays unresolved.
 */
function constStringBinding(identifier: Node): string | undefined {
  const name = identifier.getText();
  let current = identifier.getParent();
  while (current) {
    if (parameterBinds(current, name)) return undefined;
    if (Node.isCatchClause(current) && current.getVariableDeclaration()?.getName() === name) return undefined;
    const initializer =
      Node.isForOfStatement(current) || Node.isForInStatement(current) || Node.isForStatement(current)
        ? current.getInitializer()
        : undefined;
    if (initializer && Node.isVariableDeclarationList(initializer)) {
      const found = bindingText(initializer, name);
      if (found === "stop") return undefined;
      if (found !== undefined) return found;
    }
    const statements = Node.isSourceFile(current) || Node.isBlock(current) || Node.isModuleBlock(current) ? current.getStatements() : [];
    for (const statement of statements) {
      if (importBinds(statement, name)) return undefined;
      if (Node.isFunctionDeclaration(statement) && statement.getName() === name) return undefined;
      if (!Node.isVariableStatement(statement)) continue;
      const found = bindingText(statement.getDeclarationList(), name);
      if (found === "stop") return undefined;
      if (found !== undefined) return found;
    }
    current = current.getParent();
  }
  return undefined;
}

function toolNameText(expression: Expression | undefined): string | undefined {
  const literal = literalText(expression);
  if (literal !== undefined) return literal;
  if (expression && Node.isIdentifier(expression)) return constStringBinding(expression);
  return undefined;
}

function objectName(object: ObjectLiteralExpression): { value?: string; dynamic: boolean; node: Node } {
  const property = object.getProperty("name");
  if (Node.isShorthandPropertyAssignment(property)) {
    const value = constStringBinding(property.getNameNode());
    return { value, dynamic: value === undefined, node: property };
  }
  if (!property || !Node.isPropertyAssignment(property)) return { dynamic: true, node: object };
  const initializer = property.getInitializer();
  const value = initializer && Node.isExpression(initializer) ? toolNameText(initializer) : undefined;
  return { value, dynamic: value === undefined, node: property };
}

function hasHandlerKey(object: ObjectLiteralExpression): boolean {
  return HANDLER_KEYS.some((key) => object.getProperty(key) !== undefined);
}

function objectHandler(object: ObjectLiteralExpression): string | undefined {
  for (const key of HANDLER_KEYS) {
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
    const expression = call.getExpression();
    const directTool = name === "tool" && Node.isIdentifier(expression);
    if (name === "tool" && !Node.isPropertyAccessExpression(expression) && !directTool) continue;

    const first = args[0];
    if (first && Node.isObjectLiteralExpression(first)) {
      if (directTool && (!first.getProperty("name") || !hasHandlerKey(first))) continue;
      const toolName = objectName(first);
      recordTool(output, context, call, name, toolName.value, objectHandler(first));
      continue;
    }
    if (directTool) continue;

    if (first && Node.isExpression(first)) {
      const literal = toolNameText(first);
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
