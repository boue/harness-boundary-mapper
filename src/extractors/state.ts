import { Node, SyntaxKind, type CallExpression } from "ts-morph";
import { calleeName, calleeObjectName, staticString } from "../ast.js";
import { knownField, statusFromFields, unknownField } from "../fields.js";
import { findingFromNode, makeUnknown, type ExtractorContext, type ExtractorOutput } from "./shared.js";

const FS_READ = new Set(["readFile", "readFileSync", "readdir", "readdirSync", "stat", "statSync", "access", "accessSync"]);
const FS_WRITE = new Set(["writeFile", "writeFileSync", "appendFile", "appendFileSync", "mkdir", "mkdirSync", "rm", "rmSync", "unlink", "unlinkSync"]);
const STORE_METHODS_READ = new Set(["get", "getItem"]);
const STORE_METHODS_WRITE = new Set(["set", "setItem", "put", "delete", "removeItem"]);
const STORE_OBJECT = /(store|cache|db|database|redis|sqlite|localStorage|sessionStorage)$/i;

function accessKind(method: string): "read" | "write" | "mixed" {
  if (FS_READ.has(method) || STORE_METHODS_READ.has(method)) return "read";
  if (FS_WRITE.has(method) || STORE_METHODS_WRITE.has(method)) return "write";
  return "mixed";
}

function recordState(
  output: ExtractorOutput,
  context: ExtractorContext,
  call: CallExpression,
  store: string,
  method: string,
  key: string | undefined,
): void {
  const fields = {
    store: knownField(store),
    method: knownField(method),
    access: knownField(accessKind(method)),
    key: key ? knownField(key) : unknownField("dynamic_state_key"),
  };
  const finding = findingFromNode({
    category: "stateAccess",
    kind: accessKind(method),
    status: statusFromFields(fields),
    node: call,
    repoRoot: context.repoRoot,
    symbol: `${store}.${method}`,
    fields,
  });
  output.findings.push(finding);
  if (!key) {
    output.unknowns.push(
      makeUnknown({
        reason: "dynamic_state_key",
        category: "stateAccess",
        node: call,
        repoRoot: context.repoRoot,
        relatedFindingId: finding.id,
      }),
    );
  }
}

function firstArgKey(call: CallExpression): string | undefined {
  const argument = call.getArguments()[0];
  if (!argument || !Node.isExpression(argument)) return undefined;
  return staticString(argument);
}

/**
 * Inventories static filesystem, web storage, and named store access.
 */
export function extractStateAccess(context: ExtractorContext): ExtractorOutput {
  const output: ExtractorOutput = { findings: [], unknowns: [] };

  for (const call of context.sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const method = calleeName(call);
    const objectName = calleeObjectName(call);
    if (!method) continue;

    const isFsObject = objectName === "fs" || objectName === "promises" || objectName === "fsp";
    const isFsBare = !objectName && (FS_READ.has(method) || FS_WRITE.has(method));
    if ((isFsObject || isFsBare) && (FS_READ.has(method) || FS_WRITE.has(method))) {
      recordState(output, context, call, "fs", method, firstArgKey(call));
      continue;
    }

    if ((objectName === "localStorage" || objectName === "sessionStorage") && (STORE_METHODS_READ.has(method) || STORE_METHODS_WRITE.has(method))) {
      recordState(output, context, call, objectName, method, firstArgKey(call));
      continue;
    }

    if (objectName && STORE_OBJECT.test(objectName) && (STORE_METHODS_READ.has(method) || STORE_METHODS_WRITE.has(method) || method === "put" || method === "delete")) {
      recordState(output, context, call, objectName, method, firstArgKey(call));
    }
  }

  return output;
}
