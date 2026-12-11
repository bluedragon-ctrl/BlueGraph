import { describe, expect, it } from "vitest";
import { APP_TITLE } from "./title.js";

describe("@bluegraph/app", () => {
  it("is titled BlueGraph", () => {
    expect(APP_TITLE).toBe("BlueGraph");
  });
});
