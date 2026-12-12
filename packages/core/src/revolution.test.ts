import { describe, expect, it } from "vitest";
import { insideProfile, revolutionGeometry, revolutionInside, revolutionSilhouette, revolutionVolume } from "./revolution.js";
import { RevolutionItemSchema, type RevolutionItem } from "./scene.js";
import { clipSolidMesh, type SolidMesh } from "./solids.js";
import { dot, normalizeVector, type Vec3 } from "./space.js";

const revolution = (fields: Partial<RevolutionItem> & { expr: string }): RevolutionItem => RevolutionItemSchema.parse({ id: "v", kind: "revolution", ...fields });

function geometry(fields: Partial<RevolutionItem> & { expr: string }) {
  const g = revolutionGeometry(revolution(fields));
  if (!g.ok) throw new Error(g.error.message);
  return g;
}

function newell(points: Vec3[]): Vec3 {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [nx, ny, nz];
}

/** Every face that is not degenerate turns its corners counter-clockwise seen from where its normals point. */
function expectOutward(mesh: SolidMesh): void {
  let checked = 0;
  for (const face of mesh.faces) {
    const n = newell(face.corners.map((i) => mesh.vertices[i]!));
    if (Math.hypot(...n) < 1e-9) continue;
    const given = face.normals ? face.normals.reduce<Vec3>((s, m) => [s[0] + m[0], s[1] + m[1], s[2] + m[2]], [0, 0, 0]) : n;
    expect(dot(normalizeVector(n), normalizeVector(given))).toBeGreaterThan(0.5);
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
}

/** The volume a closed mesh encloses (divergence theorem). */
function meshVolume(mesh: SolidMesh): number {
  let sum = 0;
  for (const face of mesh.faces) {
    const p = face.corners.map((i) => mesh.vertices[i]!);
    for (let k = 1; k + 1 < p.length; k++) sum += dot(p[0]!, [p[k]![1] * p[k + 1]![2] - p[k]![2] * p[k + 1]![1], p[k]![2] * p[k + 1]![0] - p[k]![0] * p[k + 1]![2], p[k]![0] * p[k + 1]![1] - p[k]![1] * p[k + 1]![0]]);
  }
  return sum / 6;
}

describe("revolutionGeometry", () => {
  it("turns y = 2 on [0, 3] around the x-axis into a cylinder with outward faces and two rims", () => {
    const { mesh, shape } = geometry({ expr: "2", from: "0", to: "3" });
    expectOutward(mesh);
    expect(mesh.creases).toHaveLength(2);
    expect(shape.profile).toContainEqual([0, 0]);
    // A cylinder of radius 2 and length 3, a little less as a 48-gon.
    expect(meshVolume(mesh)).toBeCloseTo(12 * Math.PI, 0);
    for (const v of mesh.vertices) expect(Math.hypot(v[1], v[2])).toBeLessThanOrEqual(2 + 1e-9);
  });

  it("puts the generating curve in the xy-plane and the axis along the x-axis", () => {
    const { shape } = geometry({ expr: "sqrt(x)", from: "0", to: "4" });
    expect(shape.curve[0]).toEqual([0, 0, 0]);
    expect(shape.curve.at(-1)).toEqual([4, 2, 0]);
    expect(shape.axisLine[0][1]).toBe(0);
    expect(shape.axisLine[0][0]).toBeLessThan(0);
    expect(shape.axisLine[1][0]).toBeGreaterThan(4);
  });

  it("turns a region around the y-axis into a ring with a hole (shells)", () => {
    const { mesh } = geometry({ expr: "2", from: "1", to: "3", axis: "y" });
    expectOutward(mesh);
    // Outer and inner wall, each with a top and a bottom rim.
    expect(mesh.creases).toHaveLength(4);
    expect(meshVolume(mesh)).toBeCloseTo(16 * Math.PI, -1);
    for (const v of mesh.vertices) expect(v[1]).toBeGreaterThanOrEqual(0);
  });

  it("keeps the faces outward where f changes sign", () => {
    expectOutward(geometry({ expr: "sin(x)", from: "0", to: "2*pi" }).mesh);
    expectOutward(geometry({ expr: "x - 1", from: "0", to: "2", axis: "y" }).mesh);
  });

  it("explains texts and ranges it cannot use", () => {
    const fail = (fields: Partial<RevolutionItem> & { expr: string }) => {
      const g = revolutionGeometry(revolution(fields));
      if (g.ok) throw new Error("expected an error");
      return g;
    };
    expect(fail({ expr: "2*(x" }).field).toBe("expr");
    expect(fail({ expr: "x", from: "2", to: "1" }).field).toBe("to");
    expect(fail({ expr: "x", from: "q" }).field).toBe("from");
    expect(fail({ expr: "x", from: "-1", to: "1", axis: "y" }).error.message).toMatch(/one side of x = 0/);
    expect(fail({ expr: "sqrt(x)", from: "-1", to: "1" }).error.message).toMatch(/not defined/);
  });

  it("reads the range and f with parameters", () => {
    const g = revolutionGeometry(revolution({ expr: "a", from: "0", to: "2a" }), { a: 1.5 });
    expect(g.ok && g.shape.to).toBe(3);
  });
});

describe("revolutionVolume", () => {
  it("uses discs around the x-axis and shells around the y-axis", () => {
    expect(revolutionVolume(revolution({ expr: "x", from: "0", to: "3" }))).toBeCloseTo(9 * Math.PI, 6);
    expect(revolutionVolume(revolution({ expr: "sqrt(9 - x^2)", from: "-3", to: "3" }))).toBeCloseTo(36 * Math.PI, 3);
    expect(revolutionVolume(revolution({ expr: "2", from: "1", to: "3", axis: "y" }))).toBeCloseTo(16 * Math.PI, 6);
    expect(revolutionVolume(revolution({ expr: "x^2", from: "-2", to: "0", axis: "y" }))).toBeCloseTo(8 * Math.PI, 6);
    expect(revolutionVolume(revolution({ expr: "1/x", from: "-1", to: "1" }))).toBeNull();
  });
});

describe("profile", () => {
  it("knows its inside", () => {
    const square: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    expect(insideProfile(square, 0.5, 0.5)).toBe(true);
    expect(insideProfile(square, 1.5, 0.5)).toBe(false);
  });

  it("measures how far a point is inside the solid", () => {
    const { shape } = geometry({ expr: "2", from: "0", to: "4" });
    const inside = revolutionInside(shape);
    expect(inside([2, 0, 0.5])).toBeCloseTo(1.5);
    expect(inside([2, 0, 3])).toBeCloseTo(-1);
    // Along the axis, the ends count but the axis itself does not.
    expect(inside([0.5, 0, 0])).toBeCloseTo(0.5);
  });
});

describe("revolutionSilhouette", () => {
  const box = { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -4, zMax: 4 };

  it("gives a cylinder two straight outlines along it", () => {
    const { shape } = geometry({ expr: "2", from: "0", to: "3" });
    const toViewer = normalizeVector([0.8, 0.4, 0.45]);
    const lines = revolutionSilhouette(shape, box, toViewer);
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line[0]![0]).toBeCloseTo(0);
      expect(line.at(-1)![0]).toBeCloseTo(3);
      for (const point of line) {
        // The outline is where the radial direction is square to the viewer.
        const radial = normalizeVector([0, point[1], point[2]]);
        expect(dot(radial, toViewer)).toBeCloseTo(0, 6);
      }
    }
  });

  it("has none when seen along the axis", () => {
    const { shape } = geometry({ expr: "2", from: "0", to: "3" });
    expect(revolutionSilhouette(shape, box, [1, 0, 0])).toEqual([]);
  });
});

describe("clipSolidMesh for solids that are not convex", () => {
  it("caps a solid cut by a wall and keeps everything in the box", () => {
    const { mesh, shape } = geometry({ expr: "3 + sin(2x)", from: "-3", to: "3" });
    const box = { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -2, zMax: 2 };
    const clipped = clipSolidMesh(mesh, box, revolutionInside(shape));
    for (const [x, y, z] of clipped.vertices) {
      expect(Math.abs(x)).toBeLessThanOrEqual(4 + 1e-9);
      expect(Math.abs(y)).toBeLessThanOrEqual(4 + 1e-9);
      expect(Math.abs(z)).toBeLessThanOrEqual(2 + 1e-9);
    }
    const onTop = clipped.faces.filter((f) => f.corners.every((i) => Math.abs(clipped.vertices[i]![2] - 2) < 1e-9));
    expect(onTop.length).toBeGreaterThan(0);
    // Counter-clockwise seen from above (outside the box); a sliver may be flat.
    for (const face of onTop) expect(newell(face.corners.map((i) => clipped.vertices[i]!))[2]).toBeGreaterThanOrEqual(0);
    // The cut outline is drawn: creases on the top wall.
    expect(clipped.creases.some((line) => line.every((i) => Math.abs(clipped.vertices[i]![2] - 2) < 1e-9))).toBe(true);
    // Still closed, so its volume is that of the part in the box (between the volume of the slab |z| ≤ 2 of a radius-2 cylinder and the whole).
    const v = meshVolume(clipped);
    expect(v).toBeGreaterThan(Math.PI * 4 * 6);
    expect(v).toBeLessThan(meshVolume(mesh));
  });
});
