import { describe, expect, it } from "vitest";
import { hostCensusSchemaErrors, hostDiffSchemaErrors } from "../src/hosts/validate.ts";

const census = {
  schemaVersion: "1.0.0",
  hostMatrixVersion: "host-v1",
  projectPath: "/work",
  status: "complete",
  summary: "zero declarations in scanned slots",
  limitations: [],
  notScanned: [],
  slots: [{ id: "claude-project", host: "claude", scope: "project", outcome: "absent" }],
  declarations: [],
  groups: [],
};

const diff = {
  schemaVersion: "1.0.0",
  status: "complete",
  base: { hostMatrixVersion: "host-v1", projectPath: "/work" },
  head: { hostMatrixVersion: "host-v1", projectPath: "/work" },
  slots: [{ id: "claude-project", base: "absent", head: "absent" }],
  changes: [],
  limitations: [],
};

describe("host schemas", () => {
  it("rejects properties outside the census allowlist", () => {
    expect(hostCensusSchemaErrors(census)).toEqual([]);
    expect(hostCensusSchemaErrors({ ...census, readPaths: ["/secret"] }).length).toBeGreaterThan(0);
    expect(hostCensusSchemaErrors({
      ...census,
      slots: [{ ...census.slots[0], path: "/Users/secret/.claude.json" }],
    }).length).toBeGreaterThan(0);
  });

  it("rejects properties outside the diff allowlist", () => {
    expect(hostDiffSchemaErrors(diff)).toEqual([]);
    expect(hostDiffSchemaErrors({ ...diff, excerpt: "token=secret" }).length).toBeGreaterThan(0);
    expect(hostDiffSchemaErrors({
      ...diff,
      changes: [{ id: "1:a", class: "changed", fields: ["command"], command: "secret" }],
    }).length).toBeGreaterThan(0);
  });
});
