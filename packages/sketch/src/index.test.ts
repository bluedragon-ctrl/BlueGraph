import { describe, expect, it } from "vitest";
import { SKETCH_DEPENDS_ON, SKETCH_PACKAGE } from "./index.js";

describe("@bluegraph/sketch", () => {
  it("exports its package name and resolves @bluegraph/core", () => {
    expect(SKETCH_PACKAGE).toBe("@bluegraph/sketch");
    expect(SKETCH_DEPENDS_ON).toEqual(["@bluegraph/core"]);
  });
});
