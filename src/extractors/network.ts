import { Node, SyntaxKind, type CallExpression, type ObjectLiteralExpression } from "ts-morph";
import { calleeName, calleeObjectName, staticString } from "../ast.js";
import type { AxiosInstanceBinding } from "../bindings.js";
import { knownField, statusFromFields, unknownField } from "../fields.js";
import { findingFromNode, makeUnknown, type ExtractorContext, type ExtractorOutput } from "./shared.js";

const AXIOS_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "request"]);
const GOT_METHODS = new Set(["get", "post", "put", "patch", "delete", "head"]);

function objectMethod(object: ObjectLiteralExpression | undefined): string | undefined {
  if (!object) return undefined;
  const property = object.getProperty("method");
  if (!property || !Node.isPropertyAssignment(property)) return undefined;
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
  return argument && Node.isObjectLiteralExpression(argument) ? argument : undefined;
}

function firstArgObject(call: CallExpression): ObjectLiteralExpression | undefined {
  const argument = call.getArguments()[0];
  return argument && Node.isObjectLiteralExpression(argument) ? argument : undefined;
}

function staticUrlArgument(call: CallExpression): string | undefined {
  const argument = call.getArguments()[0];
  return argument && Node.isExpression(argument) ? staticString(argument) : undefined;
}

function axiosInstanceUrl(call: CallExpression, binding: AxiosInstanceBinding): string | undefined {
  const requestUrl = staticUrlArgument(call);
  if (!requestUrl) return undefined;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(requestUrl)) return requestUrl;
  if (binding.dynamicBaseURL) return undefined;
  if (!binding.baseURL) return requestUrl;
  return `${binding.baseURL.replace(/\/+$/, "")}/${requestUrl.replace(/^\/+/, "")}`;
}

export function extractNetworkCalls(context: ExtractorContext): ExtractorOutput {
  const output: ExtractorOutput = { findings: [], unknowns: [] };

  for (const call of context.sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const instance = context.bindings.axiosInstance(call);
    if (instance && AXIOS_METHODS.has(instance.method)) {
      const method = instance.method === "request" ? objectMethod(secondArgObject(call) ?? firstArgObject(call)) : instance.method.toUpperCase();
      const url = axiosInstanceUrl(call, instance.binding);
      recordNetwork(output, context, call, "axios", method, url, instance.method === "request" && !method, url === undefined);
      continue;
    }

    const api = context.bindings.resolveCall(call);
    if (!api) {
      if (calleeName(call) === "fetch" && !calleeObjectName(call) && !context.bindings.hasImport("fetch")) {
        const init = secondArgObject(call);
        const methodProperty = init?.getProperty("method");
        const method = objectMethod(init);
        const url = staticUrlArgument(call);
        recordNetwork(output, context, call, "fetch", method, url, Boolean(methodProperty) && method === undefined, url === undefined);
      }
      continue;
    }

    if (api.module === "axios") {
      if (api.exportName === "default") {
        const url = staticUrlArgument(call) ?? objectUrl(firstArgObject(call));
        const method = objectMethod(firstArgObject(call) ?? secondArgObject(call));
        recordNetwork(output, context, call, "axios", method, url, false, url === undefined);
        continue;
      }
      if (!AXIOS_METHODS.has(api.exportName)) continue;
      const url = staticUrlArgument(call);
      const method = api.exportName === "request" ? objectMethod(secondArgObject(call) ?? firstArgObject(call)) : api.exportName.toUpperCase();
      recordNetwork(output, context, call, "axios", method, url, api.exportName === "request" && !method, url === undefined);
      continue;
    }

    if (api.module === "got") {
      const url = staticUrlArgument(call) ?? objectUrl(firstArgObject(call));
      const method = GOT_METHODS.has(api.exportName) ? api.exportName.toUpperCase() : objectMethod(secondArgObject(call));
      recordNetwork(output, context, call, "got", method, url, false, url === undefined);
      continue;
    }

    if ((api.module === "http" || api.module === "https") && (api.exportName === "request" || api.exportName === "get")) {
      const url = staticUrlArgument(call) ?? objectUrl(firstArgObject(call));
      const options = firstArgObject(call) ?? secondArgObject(call);
      const method = api.exportName === "get" ? "GET" : objectMethod(options);
      recordNetwork(output, context, call, api.module, method, url, api.exportName === "request" && Boolean(options?.getProperty("method")) && !method, url === undefined);
      continue;
    }

    if (api.module === "undici" && api.exportName === "request") {
      const url = staticUrlArgument(call) ?? objectUrl(firstArgObject(call));
      const method = objectMethod(secondArgObject(call) ?? firstArgObject(call));
      recordNetwork(output, context, call, "undici", method, url, Boolean((secondArgObject(call) ?? firstArgObject(call))?.getProperty("method")) && !method, url === undefined);
    }
  }

  return output;
}
