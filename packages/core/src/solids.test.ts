import { describe, expect, it } from "vitest";
import { createProjection } from "./space.js";
import { SOLID_SHAPES, parseScene, type SolidItem, type SolidShape } from "./scene.js";
import { newSolid } from "./edit.js";
import { createScene } from "./scene.js";
import { clipPolylineToBox, clipSolidMesh, faceNormals, regularPolygon, solidMesh, solidSilhouette, solidSpec, type SolidMesh } from "./solids.js";

function solid(shape: SolidShape, extra: Partial<SolidItem> = {}): SolidItem {
  return newSolid(createScene("3d"), { shape, ...extra });
}

describe("solid meshes", () => {
  it("has outward-facing faces for every shape (so back faces can be told from front ones)", () => {
    for (const shape of SOLID_SHAPES) {
      const item = solid(shape, { x: 1, y: -2, z: 0.5 });
      const mesh = solidMesh(item);
      const middle = mesh.vertices.reduce((s, v) => [s[0] + v[0] / mesh.vertices.length, s[1] + v[1] / mesh.vertices.length, s[2] + v[2] / mesh.vertices.length], [0, 0, 0]);
      // The sphere's vertices are symmetric; for the others the mean of the vertices lies inside (the shapes are convex).
      for (const face of mesh.faces) {
        const normals = faceNormals(mesh, face, [1, 1, 1]);
        face.corners.forEach((i, k) => {
          const v = mesh.vertices[i]!;
          const n = normals[k]!;
          const outward = n[0] * (v[0] - middle[0]) + n[1] * (v[1] - middle[1]) + n[2] * (v[2] - middle[2]);
          expect(outward, `${shape} face ${face.corners.join(",")}`).toBeGreaterThan(-1e-9);
        });
      }
    }
  });

  it("builds a cube with eight lettered corners, twelve edges and six faces", () => {
    const mesh = solidMesh(solid("cube", { side: 2 }));
    expect(mesh.vertices).toHaveLength(8);
    expect(mesh.faces).toHaveLength(6);
    expect(mesh.creases).toHaveLength(12);
    expect(mesh.labels.map((l) => l.text).join("")).toBe("ABCDEFGH");
    // The base is axis-parallel and centred on (x, y); the cube stands on z.
    expect(mesh.vertices.slice(0, 4)).toEqual([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]]);
    expect(mesh.vertices[4]).toEqual([-1, -1, 2]);
  });

  it("gives a cuboid its width along x, depth along y and height along z", () => {
    const mesh = solidMesh(solid("cuboid", { width: 4, depth: 2, height: 1, x: 10 }));
    const xs = mesh.vertices.map((v) => v[0]);
    const ys = mesh.vertices.map((v) => v[1]);
    const zs = mesh.vertices.map((v) => v[2]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([8, 12]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([-1, 1]);
    expect([Math.min(...zs), Math.max(...zs)]).toEqual([0, 1]);
  });

  it("builds prisms and pyramids on a regular base with the given edge", () => {
    const prism = solidMesh(solid("prism", { sides: 5, side: 3 }));
    expect(prism.vertices).toHaveLength(10);
    expect(prism.faces).toHaveLength(7);
    expect(prism.creases).toHaveLength(15);
    const edge = (a: number, b: number) => Math.hypot(...(prism.vertices[a]!.map((v, i) => v - prism.vertices[b]![i]!) as [number, number, number]));
    expect(edge(0, 1)).toBeCloseTo(3);
    expect(edge(0, 5)).toBeCloseTo(3); // the default height of a prism

    const pyramid = solidMesh(solid("pyramid", { sides: 4, side: 2, height: 3 }));
    expect(pyramid.vertices).toHaveLength(5);
    expect(pyramid.faces).toHaveLength(5);
    expect(pyramid.creases).toHaveLength(8);
    expect(pyramid.labels.map((l) => l.text).join("")).toBe("ABCDS");
    expect(pyramid.vertices[4]).toEqual([0, 0, 3]);
  });

  it("leaves the letters out when asked, and has none on round solids but the apex of a cone", () => {
    expect(solidMesh(solid("cube", { labels: false })).labels).toEqual([]);
    expect(solidMesh(solid("cylinder")).labels).toEqual([]);
    expect(solidMesh(solid("sphere")).labels).toEqual([]);
    expect(solidMesh(solid("cone")).labels.map((l) => l.text)).toEqual(["S"]);
  });

  it("puts the middle of a sphere at (x, y, z) and its points at the radius", () => {
    const mesh = solidMesh(solid("sphere", { x: 1, y: 2, z: 3, radius: 2 }));
    for (const v of mesh.vertices) expect(Math.hypot(v[0] - 1, v[1] - 2, v[2] - 3)).toBeCloseTo(2);
  });

  it("makes regular polygons of the right edge, squares axis-parallel", () => {
    const square = regularPolygon(4, 2).map(([x, y]) => [Math.round(x * 1e9) / 1e9, Math.round(y * 1e9) / 1e9]);
    expect(square).toEqual([[1, -1], [1, 1], [-1, 1], [-1, -1]]);
    const hex = regularPolygon(6, 1);
    expect(Math.hypot(hex[0]![0] - hex[1]![0], hex[0]![1] - hex[1]![1])).toBeCloseTo(1);
  });

  it("fills in sizes by shape", () => {
    expect(solidSpec({ shape: "cube", side: 3 })).toMatchObject({ width: 3, depth: 3, height: 3 });
    expect(solidSpec({ shape: "prism" }).sides).toBe(3);
    expect(solidSpec({ shape: "pyramid" }).sides).toBe(4);
    expect(solidSpec({ shape: "sphere" }).radius).toBe(1.5);
  });
});

describe("silhouettes", () => {
  const box = { xMin: -4, xMax: 4, yMin: -2, yMax: 2, zMin: 0, zMax: 6 };
  const half: [number, number, number] = [4, 2, 3];
  const p = createProjection(box, { azimuth: 35, elevation: 28, zoom: 1 }, 400, 400);

  /** Dot product of the normalized-coordinates normal with the viewing direction. */
  const turn = (n: readonly [number, number, number]) => (n[0] * half[0] * p.toViewer[0] + n[1] * half[1] * p.toViewer[1] + n[2] * half[2] * p.toViewer[2]) / Math.hypot(n[0] * half[0], n[1] * half[1], n[2] * half[2]);

  it("lies where a cylinder's side turns away from the viewer", () => {
    const item = solid("cylinder", { x: 1, y: 0.5, radius: 1, height: 3 });
    const lines = solidSilhouette(item, box, p.toViewer);
    expect(lines).toHaveLength(2);
    for (const [bottom, top] of lines) {
      expect(bottom![2]).toBe(0);
      expect(top![2]).toBe(3);
      expect(turn([bottom![0] - 1, bottom![1] - 0.5, 0])).toBeCloseTo(0, 9);
    }
  });

  it("runs from a cone's apex to the points where its side turns away", () => {
    const item = solid("cone", { radius: 1.2, height: 3 });
    const lines = solidSilhouette(item, box, p.toViewer);
    expect(lines).toHaveLength(2);
    for (const [rim, apex] of lines) {
      expect(apex).toEqual([0, 0, 3]);
      const angle = Math.atan2(rim![1], rim![0]);
      expect(turn([3 * Math.cos(angle), 3 * Math.sin(angle), 1.2])).toBeCloseTo(0, 9);
    }
  });

  it("is a great circle for a sphere", () => {
    const item = solid("sphere", { x: 1, y: 1, z: 2, radius: 1.5 });
    const [circle] = solidSilhouette(item, box, p.toViewer);
    expect(circle!.length).toBeGreaterThan(50);
    for (const q of circle!) {
      const d: [number, number, number] = [q[0] - 1, q[1] - 1, q[2] - 2];
      expect(Math.hypot(...d)).toBeCloseTo(1.5);
      expect(turn(d)).toBeCloseTo(0, 9);
    }
  });

  it("has none for solids with corners, nor for a cone seen so steeply that its base is the outline", () => {
    expect(solidSilhouette(solid("cube"), box, p.toViewer)).toEqual([]);
    expect(solidSilhouette(solid("cone", { radius: 1, height: 3 }), box, [0, 0, 1])).toEqual([]);
  });
});

describe("solid items in a scene", () => {
  it("belong to 3D scenes, with defaults for what is left out", () => {
    const parsed = parseScene({ dimension: "3d", items: [{ id: "b1", kind: "solid", shape: "cube" }] });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.scene.items[0]).toMatchObject({ x: 0, y: 0, z: 0, labels: true, style: "crosshatch", visible: true });
    expect(parseScene({ items: [{ id: "b1", kind: "solid", shape: "cube" }] }).ok).toBe(false);
  });

  it("must have positive sizes, a known shape and 3 to 12 sides", () => {
    const bad = (extra: object) => parseScene({ dimension: "3d", items: [{ id: "b", kind: "solid", shape: "cone", ...extra }] }).ok;
    expect(bad({ radius: 0 })).toBe(false);
    expect(bad({ height: -1 })).toBe(false);
    expect(bad({ sides: 2 })).toBe(false);
    expect(bad({ sides: 4.5 })).toBe(false);
    expect(parseScene({ dimension: "3d", items: [{ id: "b", kind: "solid", shape: "torus" }] }).ok).toBe(false);
    expect(bad({ radius: 2, height: 4 })).toBe(true);
  });

});

describe("solids cut at the box", () => {
  const box = { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 };
  /** Each edge of a closed mesh borders exactly two faces, once in each direction. */
  const expectClosed = (mesh: SolidMesh, what: string) => {
    const edges = new Map<string, number>();
    for (const face of mesh.faces) face.corners.forEach((a, k) => {
      const key = `${a}>${face.corners[(k + 1) % face.corners.length]}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
    for (const [key, count] of edges) {
      const [a, b] = key.split(">");
      expect(count, `${what}: ${key}`).toBe(1);
      expect(edges.get(`${b}>${a}`), `${what}: ${key} has no twin`).toBe(1);
    }
  };

  it("leaves a solid inside the box as it is", () => {
    const mesh = solidMesh(solid("cube"));
    expect(clipSolidMesh(mesh, box)).toBe(mesh);
  });

  it("cuts a cuboid at the top of the box and closes it with a lid there", () => {
    const mesh = clipSolidMesh(solidMesh(solid("cuboid", { width: 2, depth: 2, height: 10 })), box);
    expect(mesh.vertices.every((v) => v[2] <= 8 + 1e-9)).toBe(true);
    expect(mesh.faces).toHaveLength(6);
    const lid = mesh.faces.find((f) => f.corners.every((i) => Math.abs(mesh.vertices[i]![2] - 8) < 1e-9))!;
    expect(faceNormals(mesh, lid, [1, 1, 1])[0]![2]).toBeCloseTo(1);
    // Bottom, the four upright edges, and the outline of the lid.
    expect(mesh.creases.reduce((n, line) => n + line.length - 1, 0)).toBe(12);
    expect(mesh.labels.map((l) => l.text).join("")).toBe("ABCD");
    expectClosed(mesh, "cuboid");
  });

  it("keeps every shape closed when walls cut it, also at an edge of the box", () => {
    for (const shape of SOLID_SHAPES) {
      const mesh = clipSolidMesh(solidMesh(solid(shape, { x: 3.5, y: 3.2, z: -0.5, side: 2, radius: 1.5, height: 3 })), box);
      expect(mesh.faces.length, shape).toBeGreaterThan(0);
      for (const v of mesh.vertices) {
        expect(v[0], shape).toBeLessThanOrEqual(4 + 1e-9);
        expect(v[1], shape).toBeLessThanOrEqual(4 + 1e-9);
        expect(v[2], shape).toBeGreaterThanOrEqual(-1e-9);
      }
      expectClosed(mesh, shape);
    }
  });

  it("drops a solid outside the box", () => {
    const mesh = clipSolidMesh(solidMesh(solid("cube", { x: 10 })), box);
    expect(mesh.faces).toEqual([]);
    expect(mesh.vertices).toEqual([]);
  });

  it("cuts a polyline into the parts inside the box", () => {
    const parts = clipPolylineToBox([[-6, 0, 1], [0, 0, 1], [0, 0, 10], [0, 1, 4]], box);
    expect(parts).toHaveLength(2);
    expect(parts[0]![0]).toEqual([-4, 0, 1]);
    expect(parts[0]![2]![2]).toBeCloseTo(8);
    expect(parts[1]![0]![2]).toBeCloseTo(8);
    expect(parts[1]![1]).toEqual([0, 1, 4]);
  });
});
