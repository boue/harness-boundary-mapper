import { describe, expect, it } from "vitest";
import { HOST_MATRIX_VERSION, SLOT_SPECS } from "../src/hosts/matrix.ts";

describe("host matrix", () => {
  it("freezes host-v1 slot ids", () => {
    expect(HOST_MATRIX_VERSION).toBe("host-v1");
    expect(SLOT_SPECS.map((slot) => slot.id)).toEqual([
      "claude-project",
      "claude-user",
      "claude-local",
      "cursor-project",
      "cursor-user",
      "codex-project",
      "codex-user",
    ]);
    expect(SLOT_SPECS.filter((slot) => slot.scope === "local").map((slot) => slot.id)).toEqual(["claude-local"]);
    expect(SLOT_SPECS.filter((slot) => slot.kind === "dedicated").map((slot) => slot.id)).toEqual([
      "claude-project",
      "cursor-project",
      "cursor-user",
    ]);
  });
});
