import { Node, SyntaxKind, type SourceFile } from "ts-morph";
import { calleeName, enclosingFunction, functionName, moduleSpecifiers } from "./ast.js";
import { edgeId, nodeId } from "./identity.js";
import { toRepoPath } from "./paths.js";
import type { ModuleResolver } from "./module-resolver.js";
import type { Finding, GraphEdge, GraphNode, Inventory, UnknownFinding } from "./types.js";

export interface GraphBuildInput {
  repoRoot: string;
  repositoryName: string;
  resolver: ModuleResolver;
  files: SourceFile[];
  entryPoints: Finding[];
  toolRegistrations: Finding[];
  stateAccesses: Finding[];
  networkCalls: Finding[];
  processExecutions: Finding[];
  capabilities: Inventory["capabilities"];
  permissionChecks: Finding[];
  unknowns: UnknownFinding[];
}

function addNode(nodes: Map<string, GraphNode>, node: GraphNode): void {
  const existing = nodes.get(node.id);
  if (!existing) {
    nodes.set(node.id, node);
    return;
  }
  if (existing.status === "known" && node.status === "unknown") {
    nodes.set(node.id, { ...existing, status: "unknown", reason: node.reason ?? existing.reason });
  }
}

function addEdge(edges: Map<string, GraphEdge>, edge: GraphEdge): void {
  if (!edges.has(edge.id)) edges.set(edge.id, edge);
}

function moduleNodeId(repoPath: string): string {
  return nodeId({ kind: "module", path: repoPath, key: repoPath });
}

function functionNodeId(repoPath: string, name: string): string {
  return nodeId({ kind: "function", path: repoPath, key: name });
}

function enclosingOwner(file: SourceFile, start: number, repoRoot: string): { id: string; path: string } {
  const repoPath = toRepoPath(repoRoot, file.getFilePath());
  const node = file.getDescendantAtPos(start);
  if (!node) return { id: moduleNodeId(repoPath), path: repoPath };
  const fn = enclosingFunction(node);
  if (!fn) return { id: moduleNodeId(repoPath), path: repoPath };
  return { id: functionNodeId(repoPath, functionName(fn)), path: repoPath };
}

/**
 * Builds graph nodes and edges from inventory findings using explicit evidence rules.
 */
export function buildGraph(input: GraphBuildInput): Inventory["graph"] {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const filePaths = new Set(input.files.map((file) => toRepoPath(input.repoRoot, file.getFilePath())));

  addNode(nodes, {
    id: nodeId({ kind: "repository", path: ".", key: input.repositoryName }),
    kind: "repository",
    label: input.repositoryName,
    status: "known",
    path: ".",
  });

  for (const file of input.files) {
    const repoPath = toRepoPath(input.repoRoot, file.getFilePath());
    addNode(nodes, {
      id: moduleNodeId(repoPath),
      kind: "module",
      label: repoPath,
      status: "known",
      path: repoPath,
    });

    for (const fn of [
      ...file.getFunctions(),
      ...file.getDescendantsOfKind(SyntaxKind.MethodDeclaration),
    ]) {
      const name = Node.isFunctionDeclaration(fn) || Node.isMethodDeclaration(fn) ? (fn.getName() ?? "anonymous") : "anonymous";
      addNode(nodes, {
        id: functionNodeId(repoPath, name),
        kind: "function",
        label: `${repoPath}#${name}`,
        status: "known",
        path: repoPath,
      });
    }

    for (const item of moduleSpecifiers(file)) {
      if (item.dynamic || !item.specifier) continue;
      const resolution = input.resolver.resolve(repoPath, item.specifier);
      const target = resolution.kind === "source" && filePaths.has(resolution.repoPath) ? resolution.repoPath : undefined;
      if (!target) continue;
      addEdge(edges, {
        id: edgeId({ kind: "call", from: moduleNodeId(repoPath), to: moduleNodeId(target), label: "import" }),
        kind: "call",
        from: moduleNodeId(repoPath),
        to: moduleNodeId(target),
        label: "import",
      });
    }

    for (const call of file.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const expression = call.getExpression();
      const owner = enclosingOwner(file, call.getStart(), input.repoRoot);
      if (Node.isIdentifier(expression)) {
        const targetName = expression.getText();
        const local = file.getFunction(targetName) ?? file.getDescendantsOfKind(SyntaxKind.FunctionDeclaration).find((fn) => fn.getName() === targetName);
        if (local) {
          addEdge(edges, {
            id: edgeId({
              kind: "call",
              from: owner.id,
              to: functionNodeId(repoPath, targetName),
            }),
            kind: "call",
            from: owner.id,
            to: functionNodeId(repoPath, targetName),
            label: "call",
          });
          continue;
        }
      }

      if (!Node.isIdentifier(expression) && !Node.isPropertyAccessExpression(expression) && expression.getKind() !== SyntaxKind.ImportKeyword) {
        const unknownNodeId = nodeId({
          kind: "unknown",
          path: repoPath,
          key: `dynamic_callee:${call.getStart()}`,
        });
        addNode(nodes, {
          id: unknownNodeId,
          kind: "unknown",
          label: "dynamic_callee",
          status: "unknown",
          path: repoPath,
          reason: "dynamic_callee",
        });
        addEdge(edges, {
          id: edgeId({ kind: "unknown", from: owner.id, to: unknownNodeId, label: "dynamic_callee" }),
          kind: "unknown",
          from: owner.id,
          to: unknownNodeId,
          label: "dynamic_callee",
          reason: "dynamic_callee",
        });
      }
    }
  }

  for (const entry of input.entryPoints) {
    const entryNodeId = nodeId({ kind: "entry", path: entry.location.path, key: entry.id });
    addNode(nodes, {
      id: entryNodeId,
      kind: "entry",
      label: entry.symbol ?? entry.kind,
      status: entry.status,
      path: entry.location.path,
      findingId: entry.id,
    });
    const target = entry.fields.target?.value;
    if (target && filePaths.has(target)) {
      addEdge(edges, {
        id: edgeId({ kind: "start", from: entryNodeId, to: moduleNodeId(target) }),
        kind: "start",
        from: entryNodeId,
        to: moduleNodeId(target),
        label: "start",
      });
    } else if (entry.location.path !== "package.json" && filePaths.has(entry.location.path)) {
      addEdge(edges, {
        id: edgeId({ kind: "start", from: entryNodeId, to: moduleNodeId(entry.location.path) }),
        kind: "start",
        from: entryNodeId,
        to: moduleNodeId(entry.location.path),
        label: "start",
      });
    } else {
      const unknownNode = nodeId({ kind: "unknown", path: entry.location.path, key: `entry:${entry.id}` });
      addNode(nodes, {
        id: unknownNode,
        kind: "unknown",
        label: "uncertain_relationship",
        status: "unknown",
        path: entry.location.path,
        findingId: entry.id,
        reason: "uncertain_relationship",
      });
      addEdge(edges, {
        id: edgeId({ kind: "unknown", from: entryNodeId, to: unknownNode, label: "uncertain_relationship" }),
        kind: "unknown",
        from: entryNodeId,
        to: unknownNode,
        label: "uncertain_relationship",
        reason: "uncertain_relationship",
      });
    }
  }

  for (const tool of input.toolRegistrations) {
    const toolNodeId = nodeId({ kind: "tool", path: tool.location.path, key: tool.id });
    addNode(nodes, {
      id: toolNodeId,
      kind: "tool",
      label: tool.fields.name?.value ?? tool.symbol ?? "unknown_tool",
      status: tool.status,
      path: tool.location.path,
      findingId: tool.id,
      reason: tool.fields.name?.reason,
    });
    const ownerPath = tool.location.path;
    if (filePaths.has(ownerPath)) {
      addEdge(edges, {
        id: edgeId({ kind: "registers", from: moduleNodeId(ownerPath), to: toolNodeId }),
        kind: "registers",
        from: moduleNodeId(ownerPath),
        to: toolNodeId,
        label: "registers",
      });
    }
  }

  const resourceFindings = [
    ...input.stateAccesses.map((finding) => ({ finding, kind: "state" as const })),
    ...input.networkCalls.map((finding) => ({ finding, kind: "network" as const })),
    ...input.processExecutions.map((finding) => ({ finding, kind: "process" as const })),
  ];

  for (const { finding, kind } of resourceFindings) {
    const resourceNodeId = nodeId({ kind, path: finding.location.path, key: finding.id });
    addNode(nodes, {
      id: resourceNodeId,
      kind,
      label: finding.fields.url?.value ?? finding.fields.command?.value ?? finding.fields.key?.value ?? finding.fields.store?.value ?? finding.symbol ?? kind,
      status: finding.status,
      path: finding.location.path,
      findingId: finding.id,
      reason: finding.fields.url?.reason ?? finding.fields.command?.reason ?? finding.fields.key?.reason,
    });

    const file = input.files.find((candidate) => toRepoPath(input.repoRoot, candidate.getFilePath()) === finding.location.path);
    const owner = file
      ? enclosingOwner(file, finding.location.start, input.repoRoot)
      : { id: moduleNodeId(finding.location.path), path: finding.location.path };

    if (filePaths.has(finding.location.path)) {
      addEdge(edges, {
        id: edgeId({
          kind: "resource-access",
          from: owner.id,
          to: resourceNodeId,
          label: finding.fields.access?.value ?? finding.kind,
        }),
        kind: "resource-access",
        from: owner.id,
        to: resourceNodeId,
        label: finding.fields.access?.value ?? finding.kind,
      });
    }
  }

  for (const check of input.permissionChecks) {
    const checkNodeId = nodeId({ kind: "permission", path: check.location.path, key: check.id });
    addNode(nodes, {
      id: checkNodeId,
      kind: "permission",
      label: check.fields.subject?.value ?? check.kind,
      status: check.status,
      path: check.location.path,
      findingId: check.id,
      reason: check.fields.subject?.reason,
    });

    const file = input.files.find((candidate) => toRepoPath(input.repoRoot, candidate.getFilePath()) === check.location.path);
    if (!file) continue;
    const checkFn = enclosingFunction(file.getDescendantAtPos(check.location.start) ?? file);
    const gated = [...input.stateAccesses, ...input.networkCalls, ...input.processExecutions, ...input.toolRegistrations].filter((finding) => {
      if (finding.location.path !== check.location.path) return false;
      if (finding.location.start < check.location.end) return false;
      const gatedNode = file.getDescendantAtPos(finding.location.start);
      const gatedFn = gatedNode ? enclosingFunction(gatedNode) : undefined;
      return Boolean(checkFn && gatedFn && checkFn === gatedFn);
    });

    if (gated.length === 0) {
      const unknownNode = nodeId({ kind: "unknown", path: check.location.path, key: `gate:${check.id}` });
      addNode(nodes, {
        id: unknownNode,
        kind: "unknown",
        label: "uncertain_relationship",
        status: "unknown",
        path: check.location.path,
        findingId: check.id,
        reason: "uncertain_relationship",
      });
      addEdge(edges, {
        id: edgeId({ kind: "unknown", from: checkNodeId, to: unknownNode, label: "uncertain_relationship" }),
        kind: "unknown",
        from: checkNodeId,
        to: unknownNode,
        label: "uncertain_relationship",
        reason: "uncertain_relationship",
      });
      continue;
    }

    for (const finding of gated) {
      const targetKind = finding.category === "toolRegistration"
        ? "tool"
        : finding.category === "networkCall"
          ? "network"
          : finding.category === "processExecution"
            ? "process"
            : "state";
      const targetId = nodeId({ kind: targetKind, path: finding.location.path, key: finding.id });
      addEdge(edges, {
        id: edgeId({ kind: "permission-gating", from: checkNodeId, to: targetId }),
        kind: "permission-gating",
        from: checkNodeId,
        to: targetId,
        label: "permission-gating",
      });
    }
  }

  for (const capability of input.capabilities) {
    const registration = input.toolRegistrations.find((finding) => finding.id === capability.registrationFindingId);
    const resource = resourceFindings.find(({ finding }) => finding.id === capability.effectFindingId);
    if (!registration || !resource) continue;
    const from = nodeId({ kind: "tool", path: registration.location.path, key: registration.id });
    const to = nodeId({ kind: resource.kind, path: resource.finding.location.path, key: resource.finding.id });
    addEdge(edges, {
      id: edgeId({ kind: "reaches", from, to, label: "reaches" }),
      kind: "reaches",
      from,
      to,
      label: "reaches",
    });
  }

  for (const unknown of input.unknowns) {
    const unknownNode = nodeId({
      kind: "unknown",
      path: unknown.location.path,
      key: unknown.id,
    });
    addNode(nodes, {
      id: unknownNode,
      kind: "unknown",
      label: unknown.reason,
      status: "unknown",
      path: unknown.location.path,
      findingId: unknown.relatedFindingId ?? unknown.id,
      reason: unknown.reason,
    });
    if (filePaths.has(unknown.location.path)) {
      addEdge(edges, {
        id: edgeId({
          kind: "unknown",
          from: moduleNodeId(unknown.location.path),
          to: unknownNode,
          label: unknown.reason,
        }),
        kind: "unknown",
        from: moduleNodeId(unknown.location.path),
        to: unknownNode,
        label: unknown.reason,
        reason: unknown.reason,
      });
    }
  }

  return {
    nodes: [...nodes.values()].sort((left, right) => left.id.localeCompare(right.id)),
    edges: [...edges.values()].sort((left, right) => left.id.localeCompare(right.id)),
  };
}

function escapeDot(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Emits a deterministic Graphviz DOT document from graph identities.
 */
export function emitDot(graph: Inventory["graph"]): string {
  const lines = ["digraph harness_boundary {", "  rankdir=LR;", "  node [shape=box];"];
  for (const node of graph.nodes) {
    const reason = node.reason ? `\\n${node.reason}` : "";
    lines.push(`  "${escapeDot(node.id)}" [label="${escapeDot(`${node.kind}: ${node.label}${reason}`)}"];`);
  }
  for (const edge of graph.edges) {
    const label = edge.label ?? edge.kind;
    lines.push(`  "${escapeDot(edge.from)}" -> "${escapeDot(edge.to)}" [label="${escapeDot(label)}"];`);
  }
  lines.push("}");
  return `${lines.join("\n")}\n`;
}
