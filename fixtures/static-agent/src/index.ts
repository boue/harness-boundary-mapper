import { createServer } from "node:http";
import { start } from "./agent";

export function main(): void {
  start();
}

createServer().listen(3000);
main();
