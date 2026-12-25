import { issueRefund, lookupOrder } from "./handlers";

export function registerTool(tool: { name: string; handler: unknown }): void {
  void tool;
}

registerTool({ name: "lookup_order", handler: lookupOrder });
registerTool({ name: "issue_refund", handler: issueRefund });
