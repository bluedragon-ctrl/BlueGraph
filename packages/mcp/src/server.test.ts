/**
 * The server through a real MCP client (in memory): the tools, their results
 * and the picture of "shade the area between x^2 and x + 2".
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { beforeEach, describe, expect, it } from "vitest";
import { createServer } from "./server.js";
import { GraphSession } from "./session.js";

interface Content {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

let session: GraphSession;
let client: Client;

beforeEach(async () => {
  session = new GraphSession();
  const server = createServer(session);
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
});

async function call(name: string, args: Record<string, unknown> = {}): Promise<{ content: Content[]; isError?: boolean }> {
  return (await client.callTool({ name, arguments: args })) as { content: Content[]; isError?: boolean };
}

function textOf(result: { content: Content[] }): string {
  return result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
}

describe("BlueGraph MCP server", () => {
  it("lists its tools and explains the notation", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["add_function", "add_implicit", "add_label", "add_parameter", "add_parametric", "add_point", "add_polar", "add_region", "add_revolution", "add_section", "add_solid", "add_surface", "add_tangent", "analyze", "export", "get_graph", "live_view", "new_graph", "remove_item", "set_scene", "set_view", "update_item"]);
    expect(client.getInstructions()).toMatch(/ln = natural log/);
  });

  it("edits the scene and reports what it did", async () => {
    expect(textOf(await call("add_function", { expr: "x^2" }))).toBe("Added f1: y = x^2 (#1f5fbf).");
    expect(textOf(await call("update_item", { id: "f1", color: "#c0392b" }))).toBe("Updated f1: y = x^2 (#c0392b).");
    expect(textOf(await call("remove_item", { id: "f1" }))).toBe("Removed f1.");
    expect(session.scene.items).toEqual([]);
  });

  it("explains a rejected edit as an error and changes nothing", async () => {
    const result = await call("add_function", { expr: "2sn(x)" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/^Nothing changed\.\n- f1: expression "2sn\(x\)": /);
    expect(session.scene.items).toEqual([]);
  });

  it("takes a whole scene and warns about expressions it cannot draw", async () => {
    const result = await call("set_scene", { scene: { items: [{ id: "a", kind: "function", expr: "x +" }] } });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toMatch(/Scene replaced\.\nThese items cannot be drawn:\n- a: expression "x \+"/);
  });

  it("shades the area between x^2 and x + 2 correctly", async () => {
    await call("new_graph", { xMin: -3, xMax: 4, yMin: -1, yMax: 6 });
    await call("add_function", { expr: "x^2" });
    await call("add_function", { expr: "x + 2" });
    await call("add_region", { f: "x + 2", g: "x^2", domain: { min: -1, max: 2 } });
    const result = await call("get_graph", { look: "clean" });
    const image = result.content.find((c) => c.type === "image")!;
    expect(image.mimeType).toBe("image/png");
    expect(textOf(result)).toMatch(/Picture: 720 × 720 px, clean look\./);
    expect(JSON.parse(textOf(result).split("Scene:\n")[1]!)).toEqual(session.scene);

    const img = await loadImage(Buffer.from(image.data!, "base64"));
    const canvas = createCanvas(img.width, img.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    // Blue hatching near (x, y) in maths coordinates: count bluish pixels in a 30 px window.
    const blueAround = (x: number, y: number): number => {
      const px = ((x + 3) / 7) * img.width;
      const py = ((6 - y) / 7) * img.height;
      const { data } = ctx.getImageData(Math.round(px) - 15, Math.round(py) - 15, 30, 30);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 2]! > data[i]! + 40) n++;
      return n;
    };
    expect(blueAround(0.5, 1.5)).toBeGreaterThan(40); // inside: x^2 < y < x + 2
    expect(blueAround(1, 2)).toBeGreaterThan(40); // inside, at x = 1 (1 < y < 3)
    expect(blueAround(1, 0.5)).toBe(0); // under x^2
    expect(blueAround(-2, 1)).toBe(0); // left of the region
    expect(blueAround(0.5, 4)).toBe(0); // above x + 2
    expect(blueAround(3, 1)).toBe(0); // right of the region
  });

  it("renders the pencil look by default, sized to the view", async () => {
    await call("new_graph", { xMin: -4, xMax: 4, yMin: -2, yMax: 2 });
    await call("add_function", { expr: "sin(x)" });
    const result = await call("get_graph", {});
    expect(textOf(result)).toMatch(/Picture: 720 × 360 px, pencil look\./);
  });

  it("exports the scene and the picture", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bluegraph-"));
    await call("add_function", { expr: "x^2" });
    expect(textOf(await call("export", { path: join(dir, "graph.json") }))).toMatch(/Saved the scene/);
    expect(JSON.parse(readFileSync(join(dir, "graph.json"), "utf8"))).toEqual(session.scene);
    expect(textOf(await call("export", { path: join(dir, "out", "graph.png"), look: "clean", width: 200, height: 150 }))).toMatch(/Saved a 400 × 300 px picture/);
    expect(readFileSync(join(dir, "out", "graph.png")).subarray(1, 4).toString()).toBe("PNG");
    expect((await call("export", { path: join(dir, "graph.txt") })).isError).toBe(true);
  });

  it("draws solids in a 3D graph and changes them", async () => {
    await call("new_graph", { dimension: "3d", xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 });
    expect(textOf(await call("add_solid", { shape: "pyramid", side: 3, height: 4, x: 1 }))).toBe("Added b1: pyramid at (1, 0, 0) (#1f5fbf).");
    expect(textOf(await call("update_item", { id: "b1", shape: "cone", radius: 1.5, z: 1 }))).toBe("Updated b1: cone at (1, 0, 1) (#1f5fbf).");
    const bad = await call("update_item", { id: "b1", expr: "x" });
    expect(bad.isError).toBe(true);
    expect(textOf(bad)).toMatch(/A solid has no field "expr"/);
    expect((await call("add_solid", { shape: "cube", sides: 2 })).isError).toBe(true);
    const result = await call("get_graph");
    expect(result.content[0]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(textOf(result)).toMatch(/"kind":"solid"/);
    await call("new_graph", {});
    const flat = await call("add_solid", { shape: "cube" });
    expect(flat.isError).toBe(true);
    expect(textOf(flat)).toMatch(/belongs to a 3D graph/);
  });

  it("draws a solid of revolution and tells its volume", async () => {
    await call("new_graph", { dimension: "3d", xMin: -1, xMax: 5, yMin: -3, yMax: 3, zMin: -3, zMax: 3, azimuth: -60 });
    expect(textOf(await call("add_revolution", { expr: "sqrt(x)", from: 0, to: "4" }))).toBe(
      "Added v1: solid of revolution of y = sqrt(x) for 0 ≤ x ≤ 4 around the x-axis (#1f5fbf, volume ≈ 25.13).",
    );
    expect(textOf(await call("update_item", { id: "v1", from: 1, axis: "y" }))).toMatch(/for 1 ≤ x ≤ 4 around the y-axis/);
    const result = await call("get_graph", { look: "clean" });
    expect(result.content[0]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(textOf(result)).toMatch(/v1: solid of revolution .* volume ≈/);
    expect(textOf(result)).not.toMatch(/cannot be drawn/);
  });

  it("draws sections: a plane cut of a cube and a conic", async () => {
    await call("new_graph", { dimension: "3d", xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -1, zMax: 3 });
    await call("add_solid", { shape: "cube" });
    expect(textOf(await call("add_section", { type: "cut", points: [[1, -1, 0], [1, 1, 0], [-1, 0, 2]] }))).toMatch(/^Added sec1: plane cut of b1 by the plane through \(1, -1, 0\), \(1, 1, 0\), \(-1, 0, 2\) \(x \+ z = 1\): a quadrilateral, area ≈ 5\.657/);
    expect(textOf(await call("add_section", { type: "conic", curve: "ellipse", distance: 1 }))).toMatch(/conic section: an ellipse/);
    expect(textOf(await call("update_item", { id: "sec2", tilt: 90 }))).toMatch(/a hyperbola/);
    const result = await call("get_graph", { look: "clean" });
    expect(result.content[0]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(textOf(result)).not.toMatch(/cannot be drawn/);
  });

  it("draws a surface in a 3D graph and shows it in pencil", async () => {
    expect(textOf(await call("new_graph", { dimension: "3d", zMin: -3, zMax: 3 }))).toMatch(/New empty 3D graph/);
    expect(textOf(await call("add_surface", { expr: "x^2/5 - y^2/5" }))).toBe("Added s1: surface z = x^2/5 - y^2/5 (#1f5fbf).");
    const result = await call("get_graph");
    expect(result.content[0]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(textOf(result)).toMatch(/Picture: 720 × 600 px, pencil look\./);
    expect(textOf(result)).toMatch(/"dimension":"3d"/);
    const wrong = await call("add_function", { expr: "x" });
    expect(wrong.isError).toBe(true);
    expect(textOf(wrong)).toMatch(/belongs to a 2D graph/);
  });
});
