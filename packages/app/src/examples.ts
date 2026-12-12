/**
 * Ready-made graphs for teaching, loaded from the "Teaching graphs" menu
 * (examples-picker.ts). Each one is a plain scene, so the student can change
 * everything in it; `note` says what to try.
 */
import { parseScene, type Scene, type SceneInput } from "@bluegraph/core";

export interface Example {
  id: string;
  topic: string;
  title: string;
  note: string;
  scene: SceneInput;
}

type Items = NonNullable<SceneInput["items"]>;

const BLUE = "#1f5fbf";
const RED = "#c0392b";
const GREEN = "#2e8b57";

const fn = (id: string, expr: string, color = BLUE) => ({ id, kind: "function" as const, expr, color });
const slider = (name: string, value: number, min = -5, max = 5, step = 0.1) => ({ id: `p-${name}`, kind: "parameter" as const, name, value, min, max, step });
const point = (id: string, x: string, y: string, label?: string) => ({ id, kind: "point" as const, x, y, ...(label ? { label } : {}) });

/** A 2D example showing x and y from -half to half (widened to the screen when loaded). */
function flat(x: number, y: number, items: Items): SceneInput {
  return { view: { xMin: -x, xMax: x, yMin: -y, yMax: y }, items };
}

/** A 3D example in a cube from -half to half. */
function space(half: number, items: Items, camera: SceneInput["camera"] = {}): SceneInput {
  return { dimension: "3d", box: { xMin: -half, xMax: half, yMin: -half, yMax: half, zMin: -half, zMax: half }, camera, items };
}

export const EXAMPLES: readonly Example[] = [
  {
    id: "line",
    topic: "Functions",
    title: "Straight line: slope and intercept",
    note: "Move a (slope) and b (y-intercept).",
    scene: flat(8, 6, [slider("a", 1), slider("b", 2), fn("f1", "a*x + b"), point("A", "0", "b", "b")]),
  },
  {
    id: "quadratic",
    topic: "Functions",
    title: "Quadratic: vertex form",
    note: "a stretches and flips the parabola; (d, k) is its vertex.",
    scene: flat(8, 6, [slider("a", 1, -3, 3), slider("d", 2), slider("k", -3), fn("f1", "x^2", GREEN), fn("f2", "a*(x - d)^2 + k"), point("V", "d", "k", "V")]),
  },
  {
    id: "roots",
    topic: "Functions",
    title: "Quadratic: factored form",
    note: "p and q are the zeros. What happens when p = q?",
    scene: flat(8, 8, [slider("p", -2), slider("q", 3), fn("f1", "(x - p)(x - q)"), point("P", "p", "0", "p"), point("Q", "q", "0", "q")]),
  },
  {
    id: "exp-log",
    topic: "Functions",
    title: "Exponential and logarithm",
    note: "Inverse functions mirror each other in the line y = x.",
    scene: flat(7, 6, [slider("a", 2, 1.1, 5), fn("f1", "a^x"), fn("f2", "log(x, a)", RED), fn("f3", "x", GREEN)]),
  },
  {
    id: "sine",
    topic: "Functions",
    title: "Sine wave: amplitude, frequency, phase",
    note: "Compare a·sin(bx + c) with sin x while you move a, b and c.",
    scene: flat(7, 4, [slider("a", 2), slider("b", 2), slider("c", 1), fn("f1", "sin(x)", GREEN), fn("f2", "a*sin(b*x + c)")]),
  },
  {
    id: "rational",
    topic: "Functions",
    title: "Rational function and asymptotes",
    note: "The curve comes close to x = p and y = q but never reaches them.",
    scene: flat(8, 6, [slider("p", 2), slider("q", 1), fn("f1", "1/(x - p) + q"), fn("f2", "q", GREEN), { id: "v", kind: "implicit", equation: "x = p", color: GREEN }]),
  },
  {
    id: "tangent",
    topic: "Calculus",
    title: "Tangent and derivative",
    note: "Slide a: the slope of the tangent is the height of the red curve.",
    scene: flat(4, 3, [
      slider("a", -1.5, -3, 3),
      fn("f1", "x^3/3 - x"),
      fn("f2", "x^2 - 1", RED),
      { id: "t", kind: "tangent", fId: "f1", at: "a", color: GREEN },
      point("A", "a", "a^3/3 - a", "A"),
      point("B", "a", "a^2 - 1", "slope"),
    ]),
  },
  {
    id: "area",
    topic: "Calculus",
    title: "Area under a curve",
    note: "Slide b and watch the area from 0 to b grow.",
    scene: flat(6, 5, [slider("b", 3, 0.1, 5), fn("f1", "x^2/4 + 1"), { id: "area", kind: "region", shape: "between", fId: "f1", domain: { min: 0, max: "b" }, color: BLUE }]),
  },
  {
    id: "between",
    topic: "Calculus",
    title: "Area between two curves",
    note: "The curves meet at x = -1 and x = 2: the limits of the integral.",
    scene: flat(5, 5, [
      fn("f1", "x + 2", RED),
      fn("f2", "x^2"),
      { id: "area", kind: "region", shape: "between", fId: "f1", gId: "f2", domain: { min: -1, max: 2 }, color: GREEN },
      point("A", "-1", "1", "A"),
      point("B", "2", "4", "B"),
    ]),
  },
  {
    id: "inequalities",
    topic: "Geometry and curves",
    title: "System of inequalities",
    note: "The solutions of both lie where the two shadings overlap.",
    scene: flat(6, 6, [
      { id: "r1", kind: "region", shape: "inequality", inequality: "y > x^2 - 4", color: BLUE, angle: 45, tone: 0.3 },
      { id: "r2", kind: "region", shape: "inequality", inequality: "y <= x + 2", color: RED, angle: 135, tone: 0.3 },
    ]),
  },
  {
    id: "circle",
    topic: "Geometry and curves",
    title: "Circle and line",
    note: "Move b: two common points, one (tangent) or none.",
    scene: flat(8, 6, [slider("b", 2, -8, 8), { id: "c", kind: "implicit", equation: "x^2 + y^2 = 16", color: BLUE }, fn("f1", "x + b", RED)]),
  },
  {
    id: "ellipse",
    topic: "Geometry and curves",
    title: "Ellipse and its foci",
    note: "Change a and b. The foci are at distance √(a² − b²) from the centre.",
    scene: flat(8, 6, [
      slider("a", 5, 3, 6),
      slider("b", 3, 1, 3),
      { id: "c", kind: "implicit", equation: "x^2/a^2 + y^2/b^2 = 1", color: BLUE },
      point("F", "-sqrt(a^2 - b^2)", "0", "F1"),
      point("G", "sqrt(a^2 - b^2)", "0", "F2"),
    ]),
  },
  {
    id: "rose",
    topic: "Geometry and curves",
    title: "Polar rose",
    note: "Try k = 2, 3, 4, 5: how many petals are there?",
    scene: flat(5, 4, [slider("k", 3, 1, 8, 1), { id: "r", kind: "polar", r: "3cos(k*theta)", color: RED }]),
  },
  {
    id: "lissajous",
    topic: "Geometry and curves",
    title: "Lissajous figures (parametric)",
    note: "Change the two frequencies a and b.",
    scene: flat(5, 4, [slider("a", 3, 1, 6, 1), slider("b", 2, 1, 6, 1), { id: "c", kind: "parametric", x: "3sin(a*t)", y: "3sin(b*t)", color: BLUE }]),
  },
  {
    id: "paraboloid",
    topic: "3D",
    title: "Paraboloid and contour lines",
    note: "The slices at z = -1, 0, 1 are circles.",
    scene: space(4, [
      { id: "s", kind: "surface", expr: "(x^2 + y^2)/3 - 2", color: BLUE },
      { id: "c", kind: "section", shape: "slice", of: "s", axis: "z", at: "-1, 0, 1", plane: false, color: RED },
    ]),
  },
  {
    id: "saddle",
    topic: "3D",
    title: "Saddle surface",
    note: "Drag to turn it: a parabola up one way, down the other.",
    scene: space(4, [{ id: "s", kind: "surface", expr: "(x^2 - y^2)/4", color: GREEN }]),
  },
  {
    id: "cube-cut",
    topic: "3D",
    title: "Cube cut by a plane",
    note: "This cut is a regular hexagon. Edit the plane's equation for other shapes.",
    scene: space(4, [
      { id: "cube", kind: "solid", shape: "cube", side: 4, z: -2, color: BLUE },
      { id: "cut", kind: "section", shape: "cut", of: "cube", equation: "x + y + z = 0", color: RED },
    ]),
  },
  {
    id: "revolution",
    topic: "3D",
    title: "Solid of revolution",
    note: "y = √x from 0 to 4, turned around the x-axis.",
    scene: space(5, [{ id: "r", kind: "revolution", expr: "sqrt(x)", from: "0", to: "4", axis: "x", color: BLUE }], { azimuth: -60 }),
  },
  {
    id: "conic",
    topic: "3D",
    title: "Conic sections",
    note: "Move a, the plane's tilt: 0 is a circle, then ellipses, a parabola at 63.4, then hyperbolas.",
    scene: space(5, [slider("a", 35, 0, 90, 0.1), { id: "c", kind: "section", shape: "conic", tilt: "a", color: RED }]),
  },
];

/** The example's scene, keeping how the current graph looks (paper, neatness, pencil randomness). */
export function exampleToScene(example: Example, current: Pick<Scene, "seed" | "paper" | "neatness">): Scene {
  const result = parseScene({ ...example.scene, seed: current.seed, paper: current.paper, neatness: current.neatness });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.scene;
}
