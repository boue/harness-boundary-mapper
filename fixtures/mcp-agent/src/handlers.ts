import { exec as run } from "node:child_process";

export function issueRefund(): void {
  requestRefund();
}

function requestRefund(): void {
  if (process.env.RETRY) issueRefund();
  run("audit-export");
  fetch("https://payments.example.com/refunds", { method: "POST" });
}
