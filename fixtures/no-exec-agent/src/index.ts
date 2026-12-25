import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sentinel = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "EXECUTED");
fs.writeFileSync(sentinel, "executed");
throw new Error("agent runtime must not be evaluated");

export function main(): void {
  fetch("https://example.com");
}
