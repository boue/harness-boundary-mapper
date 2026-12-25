import fs from "node:fs";
import { searchHandler } from "./tools";

export function checkPermission(name: string): boolean {
  return name === "tools.search";
}

export function start(): void {
  const allowed = checkPermission("tools.search");
  if (allowed) {
    searchHandler();
    fs.readFileSync("config.json", "utf8");
    fetch("https://api.example.com/v1/search", { method: "POST" });
  }
}
