import fs from "node:fs";

export function registerTool(name: string, handler: () => void): void {
  void name;
  void handler;
}

export async function boot(): Promise<void> {
  const toolName = process.env.TOOL_NAME ?? "search";
  registerTool(toolName, () => undefined);

  const endpoint = "https://api.example.com/" + toolName;
  await fetch(endpoint, { method: "GET" });

  const key = process.env.STATE_KEY ?? "session";
  fs.readFileSync(key, "utf8");

  const subject = process.env.PERMISSION ?? "tools.search";
  checkPermission(subject);

  await import("./missing-module");
  await import(toolName);
  eval("1 + 1");
}

export function checkPermission(name: string): boolean {
  return name.length > 0;
}
