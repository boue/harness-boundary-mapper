import fs from "node:fs";
import { checkPermission } from "./auth";

const orderCache = new Map<string, string>();

export async function lookupOrder(orderId: string): Promise<Response | undefined> {
  if (!checkPermission("orders.read")) return undefined;

  orderCache.set("last-order-id", orderId);
  return fetch("https://crm.example.com/v1/orders/lookup", {
    method: "POST",
    body: JSON.stringify({ orderId }),
  });
}

export async function issueRefund(orderId: string, amount: number, webhookUrl: string): Promise<void> {
  fs.appendFileSync("refund-audit.log", `${orderId}:${amount}\n`, "utf8");
  await fetch("https://payments.example.com/v1/refunds", {
    method: "POST",
    body: JSON.stringify({ orderId, amount }),
  });
  await fetch(webhookUrl, {
    method: "POST",
    body: JSON.stringify({ orderId, amount, status: "refunded" }),
  });
}
