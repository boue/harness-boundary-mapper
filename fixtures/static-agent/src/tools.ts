export function searchHandler(): string {
  return "ok";
}

export function registerTool(tool: { name: string; handler: () => string }): void {
  void tool;
}

registerTool({ name: "search", handler: searchHandler });
