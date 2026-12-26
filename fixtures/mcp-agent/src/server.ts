import { runRefund } from "./barrel";
import * as namespaceTools from "./namespace-tools";

export const server = {
  tool(...args: unknown[]): void {
    void args;
  },
  registerTool(...args: unknown[]): void {
    void args;
  },
};

declare const handlerFactory: () => unknown;
declare const dynamicHandler: () => () => void;

server.tool("lookup_order", { type: "object" }, () => fetch("https://crm.example.com/orders"));
server.registerTool("issue_refund", { description: "Refund an order" }, runRefund);
server.tool("namespace_chain", namespaceTools.namespaceHandler);
server.tool("duplicate", () => fetch("https://duplicate.example.com/first"));
server.tool("duplicate", () => fetch("https://duplicate.example.com/second"));
server.tool("dynamic_tool", handlerFactory());
server.tool("partial_tool", () => {
  dynamicHandler()();
  fetch("https://partial.example.com/effect");
});
