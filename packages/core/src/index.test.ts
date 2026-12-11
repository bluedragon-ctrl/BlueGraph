import { describe, expect, it } from "vitest";
import { CORE_PACKAGE } from "./index.js";

describe("@bluegraph/core", () => {
  it("exports its package name", () => {
    expect(CORE_PACKAGE).toBe("@bluegraph/core");
  });
});
