import { Node, SyntaxKind, type CallExpression, type ObjectLiteralExpression } from "ts-morph";
import { calleeName, calleeObjectName, staticString } from "../ast.js";
import { knownField, statusFromFields, unknownField } from "../fields.js";
import { findingFromNode, makeUnknown, type ExtractorContext, type ExtractorOutput } from "./shared.js";

const AXIOS_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "request"]);
const GOT_METHODS = new Set(["get", "post", "put", "patch", "delete", "head"]);

function objectMethod(object: ObjectLiteralExpression | undefined): string | undefined {
  if (!object) return undefined;
  const property = object.getProperty("method");
  if (!property) return undefined;
  if (!Node.isPropertyAssignment(property)) return undefined;
  const initializer = property.getInitializer();
  if (!initializer || !Node.isExpression(initializer)) return undefined;
  return staticString(initializer)?.toUpperCase();
}

function objectUrl(object: ObjectLiteralExpression | undefined): string | undefined {
  if (!object) return undefined;
  for (const key of ["url", "uri", "href"]) {
    const property = object.getProperty(key);
    if (!property || !Node.isPropertyAssignment(property)) continue;
    const initializer = property.getInitializer();
    if (!initializer || !Node.isExpression(initializer)) continue;
    const value = staticString(initializer);
    if (value) return value;
  }
  const hostname = object.getProperty("hostname") ?? object.getProperty("host");
  const pathProperty = object.getProperty("path");
  if (hostname && Node.isPropertyAssignment(hostname) && pathProperty && Node.isPropertyAssignment(pathProperty)) {
    const hostValue = hostname.getInitializer();
    const pathValue = pathProperty.getInitializer();
    if (hostValue && pathValue && Node.isExpression(hostValue) && Node.isExpression(pathValue)) {
      const host = staticString(hostValue);
      const path = staticString(pathValue);
      if (host && path) return `${host}${path}`;
    }
  }
  return undefined;
}

function recordNetwork(
  output: ExtractorOutput,
  context: ExtractorContext,
  call: CallExpression,
  client: string,
  method: string | undefined,
  url: string | undefined,
  methodDynamic: boolean,
  urlDynamic: boolean,
): void {
  const fields = {
    client: knownField(client),
    method: method ? knownField(method) : unknownField("dynamic_method"),
    url: url ? knownField(url) : unknownField("dynamic_url"),
  };
  if (!methodDynamic && !method && client === "fetch") fields.method = knownField("GET");
  if (!methodDynamic && !method && (client === "http" || client === "https" || client === "got" || client === "undici")) {
    fields.method = knownField("GET");
  }

  const finding = findingFromNode({
    category: "networkCall",
    kind: client,
    status: statusFromFields(fields),
    node: call,
    repoRoot: context.repoRoot,
    symbol: client,
    fields,
  });
  output.findings.push(finding);
  if (fields.url.status === "unknown") {
    output.unknowns.push(
      makeUnknown({
        reason: "dynamic_url",
        category: "networkCall",
        node: call,
        repoRoot: context.repoRoot,
        relatedFindingId: finding.id,
      }),
    );
  }
  if (fields.method.status === "unknown") {
    output.unknowns.push(
      makeUnknown({
        reason: "dynamic_method",
        category: "networkCall",
        node: call,
        repoRoot: context.repoRoot,
        relatedFindingId: finding.id,
      }),
    );
  }
}

function secondArgObject(call: CallExpression): ObjectLiteralExpression | undefined {
  const argument = call.getArguments()[1];
  if (argument && Node.isObjectLiteralExpression(argument)) return argument;
  return undefined;
}

function firstArgObject(call: CallExpression): ObjectLiteralExpression | undefined {
  const argument = call.getArguments()[0];
  if (argument && Node.isObjectLiteralExpression(argument)) return argument;
  return undefined;
}

/**
 * Inventories static HTTP client calls and preserves partial method or URL evidence.
 */
export function extractNetworkCalls(context: ExtractorContext): ExtractorOutput {
  const output: ExtractorOutput = { findings: [], unknowns: [] };

  for (const call of context.sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const methodName = calleeName(call);
    const objectName = calleeObjectName(call);
    if (!methodName) continue;

    if (methodName === "fetch" && !objectName) {
      const urlArg = call.getArguments()[0];
      const url = urlArg && Node.isExpression(urlArg) ? staticString(urlArg) : undefined;
      const init = secondArgObject(call);
      const methodProperty = init?.getProperty("method");
      const method = objectMethod(init);
      const methodDynamic = Boolean(methodProperty) && method === undefined;
      recordNetwork(output, context, call, "fetch", method, url, methodDynamic, url === undefined);
      continue;
    }

    if (objectName === "axios" || methodName === "axios") {
      if (methodName === "axios") {
        const urlArg = call.getArguments()[0];
        const url = urlArg && Node.isExpression(urlArg) ? staticString(urlArg) : objectUrl(firstArgObject(call));
        const method = objectMethod(firstArgObject(call) ?? secondArgObject(call));
        recordNetwork(output, context, call, "axios", method, url, false, url === undefined);
        continue;
      }
      if (!AXIOS_METHODS.has(methodName)) continue;
      const urlArg = call.getArguments()[0];
      const url = urlArg && Node.isExpression(urlArg) ? staticString(urlArg) : undefined;
      const method = methodName === "request" ? objectMethod(secondArgObject(call) ?? firstArgObject(call)) : methodName.toUpperCase();
      recordNetwork(output, context, call, "axios", method, url, methodName === "request" && !method, url === undefined);
      continue;
    }

    if (objectName === "got" || methodName === "got") {
      const urlArg = call.getArguments()[0];
      const url = urlArg && Node.isExpression(urlArg) ? staticString(urlArg) : objectUrl(firstArgObject(call));
      const method = GOT_METHODS.has(methodName) ? methodName.toUpperCase() : objectMethod(secondArgObject(call));
      recordNetwork(output, context, call, "got", method, url, false, url === undefined);
      continue;
    }

    if ((objectName === "http" || objectName === "https") && (methodName === "request" || methodName === "get")) {
      const urlArg = call.getArguments()[0];
      const url =
        urlArg && Node.isExpression(urlArg)
          ? staticString(urlArg) ?? objectUrl(firstArgObject(call))
          : undefined;
      const options = firstArgObject(call) ?? secondArgObject(call);
      const method = methodName === "get" ? "GET" : objectMethod(options);
      recordNetwork(output, context, call, objectName, method, url, methodName === "request" && Boolean(options?.getProperty("method")) && !method, url === undefined);
      continue;
    }

    if ((objectName === "undici" || methodName === "request") && (objectName === "undici" || methodName === "request")) {
      if (objectName !== "undici" && methodName !== "request") continue;
      if (methodName === "request" && objectName && objectName !== "undici") continue;
      if (methodName !== "request") continue;
      const urlArg = call.getArguments()[0];
      const url = urlArg && Node.isExpression(urlArg) ? staticString(urlArg) : objectUrl(firstArgObject(call));
      const method = objectMethod(secondArgObject(call) ?? firstArgObject(call));
      recordNetwork(output, context, call, "undici", method, url, Boolean((secondArgObject(call) ?? firstArgObject(call))?.getProperty("method")) && !method, url === undefined);
    }
  }

  return output;
}
