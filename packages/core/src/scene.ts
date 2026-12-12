/**
 * The scene document: the single source of truth for a graph. The UI and the
 * MCP tools edit it; renderers only read it. Everything is in maths
 * coordinates; expressions are stored as text and compiled when rendering, so
 * a scene with a typo in an expression is still a valid scene (the UI shows
 * the error next to the item).
 *
 * Parameters (`a`, `b`, …) are items too: expressions may use their names, and
 * the value of a parameter is part of the scene, so a slider or Claude can
 * change a whole family of graphs by editing one number.
 *
 * A scene is 2D or 3D (`dimension`). A 2D scene shows `view`, a part of the
 * plane; a 3D scene shows `box` (the x, y and z ranges) seen through
 * `camera`. Each item kind belongs to one of them (parameters to both): a
 * surface in a 2D scene, or a function in a 3D one, is an error.
 */
import { z } from "zod";
import { parameterNameProblem } from "./expression.js";

/** Colour as `#rrggbb`. */
export const ColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour must look like #1f5fbf.");

export const ViewSchema = z
  .object({
    xMin: z.number().finite(),
    xMax: z.number().finite(),
    yMin: z.number().finite(),
    yMax: z.number().finite(),
  })
  .refine((v) => v.xMin < v.xMax, { message: "xMin must be less than xMax.", path: ["xMax"] })
  .refine((v) => v.yMin < v.yMax, { message: "yMin must be less than yMax.", path: ["yMax"] });

export const PaperSchema = z.enum(["plain", "squared"]);

/** The view of a new scene. */
export const DEFAULT_VIEW = { xMin: -10, xMax: 10, yMin: -7, yMax: 7 } as const;

/** 2D: a part of the plane. 3D: a box in space. */
export const DimensionSchema = z.enum(["2d", "3d"]);

/** The part of space a 3D scene shows. It is drawn as a cube whatever its ranges. */
export const BoxSchema = z
  .object({
    xMin: z.number().finite(),
    xMax: z.number().finite(),
    yMin: z.number().finite(),
    yMax: z.number().finite(),
    zMin: z.number().finite(),
    zMax: z.number().finite(),
  })
  .strict()
  .refine((b) => b.xMin < b.xMax, { message: "xMin must be less than xMax.", path: ["xMax"] })
  .refine((b) => b.yMin < b.yMax, { message: "yMin must be less than yMax.", path: ["yMax"] })
  .refine((b) => b.zMin < b.zMax, { message: "zMin must be less than zMax.", path: ["zMax"] });

/** The box of a new 3D scene. */
export const DEFAULT_BOX = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -5, zMax: 5 } as const;

/** Limits of the camera: elevation in degrees, zoom as a factor. */
export const CAMERA_LIMITS = { elevation: 90, zoomMin: 0.25, zoomMax: 8 } as const;

/** The camera of a new 3D scene: x towards the viewer on the lower left, y to the right, z up. */
export const DEFAULT_CAMERA = { azimuth: 30, elevation: 25, zoom: 1 } as const;

/**
 * Where a 3D scene is seen from. The camera looks at the middle of the box
 * from the direction given by `azimuth` (degrees counter-clockwise from the
 * x-axis, seen from above) and `elevation` (degrees above the xy-plane).
 * `zoom` 1 fits the whole box. The projection is parallel, as in school.
 */
export const CameraSchema = z
  .object({
    azimuth: z.number().finite().default(DEFAULT_CAMERA.azimuth),
    elevation: z.number().min(-CAMERA_LIMITS.elevation).max(CAMERA_LIMITS.elevation).default(DEFAULT_CAMERA.elevation),
    zoom: z.number().min(CAMERA_LIMITS.zoomMin).max(CAMERA_LIMITS.zoomMax).default(DEFAULT_CAMERA.zoom),
  })
  .strict();

/** Shading of a new region. */
export const REGION_DEFAULTS = { style: "hatch", tone: 0.5, angle: 45 } as const;

/** Limits x to min ≤ x ≤ max (either end may be left open). */
/** An end of an x-range: a number, or an expression in the parameters such as `a` or `2*b`. */
export const DomainBoundSchema = z.union([z.number().finite(), z.string()]);

/** An x-range, min ≤ x ≤ max; either end may be left out. */
export const DomainSchema = z
  .object({ min: DomainBoundSchema.optional(), max: DomainBoundSchema.optional() })
  .refine((d) => typeof d.min !== "number" || typeof d.max !== "number" || d.min < d.max, { message: "min must be less than max." });

/** A graph y = f(x). */
export const FunctionItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("function"),
    /** The right-hand side, for example `x^2 - 1` (a leading `y =` is accepted too). */
    expr: z.string(),
    color: ColorSchema.default("#1f5fbf"),
    visible: z.boolean().default(true),
    /** Draw only for min ≤ x ≤ max (the ends may use parameters). */
    domain: DomainSchema.optional(),
  })
  .strict();

/**
 * How a region is shaded: parallel pencil lines, two layers of them crossing,
 * or a soft smudged tone.
 */
export const ShadingStyleSchema = z.enum(["hatch", "crosshatch", "smudge"]);

/**
 * How the clean look draws a surface or a solid: lit and filled, without
 * lines on it, as a wire frame, see-through, or coloured by height (z).
 */
export const CLEAN_STYLES = ["shaded", "smooth", "wireframe", "transparent", "height"] as const;
export const CleanStyleSchema = z.enum(CLEAN_STYLES);

const regionFields = {
  id: z.string().min(1),
  kind: z.literal("region"),
  color: ColorSchema.default("#1f5fbf"),
  visible: z.boolean().default(true),
  style: ShadingStyleSchema.default(REGION_DEFAULTS.style),
  /** How dark the shading is: 0 = light, 1 = dark (denser lines, more pencil). */
  tone: z.number().min(0).max(1).default(REGION_DEFAULTS.tone),
  /** Direction of the hatching on the page, in degrees counter-clockwise from the x-axis. */
  angle: z.number().finite().default(REGION_DEFAULTS.angle),
  /** Shade only for min ≤ x ≤ max; the ends may use parameters ("from 0 to a"). */
  domain: DomainSchema.optional(),
};

/**
 * The region between the graphs of `f` and `g` (whichever is on top), for
 * example the area under a curve (`g` = 0, the x-axis) or between two curves.
 * Use `domain` for the x-range, as in "from x = 0 to x = 2". Either graph
 * may be a function item, by id (`fId`, `gId`): the shading then follows that
 * function when it changes, and stays inside its domain.
 */
export const BetweenRegionSchema = z
  .object({
    ...regionFields,
    shape: z.literal("between"),
    /** The id of the function item that is the first graph (instead of `f`). */
    fId: z.string().optional(),
    /** The id of the function item that is the second graph (instead of `g`). */
    gId: z.string().optional(),
    f: z.string().default(""),
    g: z.string().default("0"),
  })
  .strict();

/**
 * The points satisfying an inequality in y: `y > 2x + 1`, `y <= sin(x)` or
 * `x^2 < y < x + 2`. The boundary is drawn too: dashed where the inequality
 * is strict (the boundary is not part of the region), solid where it is not.
 */
export const InequalityRegionSchema = z
  .object({
    ...regionFields,
    shape: z.literal("inequality"),
    inequality: z.string(),
  })
  .strict();

/** A shaded region of the plane. */
export const RegionItemSchema = z.discriminatedUnion("shape", [BetweenRegionSchema, InequalityRegionSchema]);

/**
 * A curve given by an equation in x and y, such as `x^2 + y^2 = 25` or
 * `y^2 = x^3 - x` (a side may be left out: `x^2 + y^2 - 25` means "= 0").
 */
export const ImplicitItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("implicit"),
    equation: z.string(),
    color: ColorSchema.default("#1f5fbf"),
    visible: z.boolean().default(true),
  })
  .strict();

/** Defaults of the t-range of parametric and polar curves (texts, so `2*pi` stays readable). */
export const CURVE_RANGE_DEFAULTS = { tMin: "0", tMax: "2*pi" } as const;

/** A parametric curve (x(t), y(t)) for tMin ≤ t ≤ tMax. The ends are expressions (`pi`, `2*pi`, `a`). */
export const ParametricItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("parametric"),
    /** x as an expression in t, e.g. `3cos(t)`. */
    x: z.string(),
    y: z.string(),
    tMin: z.string().default(CURVE_RANGE_DEFAULTS.tMin),
    tMax: z.string().default(CURVE_RANGE_DEFAULTS.tMax),
    color: ColorSchema.default("#1f5fbf"),
    visible: z.boolean().default(true),
  })
  .strict();

/** A polar curve r = f(theta) for thetaMin ≤ theta ≤ thetaMax (radians); r may be negative. */
export const PolarItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("polar"),
    /** r as an expression in theta, e.g. `1 + cos(theta)`. */
    r: z.string(),
    tMin: z.string().default(CURVE_RANGE_DEFAULTS.tMin),
    tMax: z.string().default(CURVE_RANGE_DEFAULTS.tMax),
    color: ColorSchema.default("#1f5fbf"),
    visible: z.boolean().default(true),
  })
  .strict();

/** Defaults of a new parameter (a slider). */
export const PARAMETER_DEFAULTS = { value: 1, min: -5, max: 5, step: 0.1 } as const;

/**
 * A number that expressions may use under its one-letter name, such as the
 * `a` in `a·x^2`. The slider runs from `min` to `max` in steps of `step`.
 */
export const ParameterItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("parameter"),
    name: z.string().superRefine((name, ctx) => {
      const problem = parameterNameProblem(name);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),
    value: z.number().finite().default(PARAMETER_DEFAULTS.value),
    min: z.number().finite().default(PARAMETER_DEFAULTS.min),
    max: z.number().finite().default(PARAMETER_DEFAULTS.max),
    step: z.number().finite().positive().default(PARAMETER_DEFAULTS.step),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (!(p.min < p.max)) ctx.addIssue({ code: "custom", message: "min must be less than max.", path: ["max"] });
    else if (p.value < p.min || p.value > p.max) ctx.addIssue({ code: "custom", message: `value must be between min (${p.min}) and max (${p.max}).`, path: ["value"] });
  });

/** A marked point; the coordinates are expressions, so they may use parameters (`a`, `2a + 1`). */
export const PointItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("point"),
    x: z.string(),
    y: z.string(),
    /** Written next to the point. */
    label: z.string().optional(),
    color: ColorSchema.default("#c0392b"),
    visible: z.boolean().default(true),
  })
  .strict();

/** Handwritten text with its left end at (x, y). */
export const LabelItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("label"),
    x: z.number().finite(),
    y: z.number().finite(),
    text: z.string(),
    color: ColorSchema.default("#38383c"),
    visible: z.boolean().default(true),
  })
  .strict();

/**
 * The tangent line of a graph at x = `at` (an expression, so it may use
 * parameters). The graph is the function item with id `fId` when that is
 * given, so the tangent follows the function when it changes; otherwise it
 * is y = `f`.
 */
export const TangentItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("tangent"),
    /** The id of the function item the tangent touches (instead of `f`). */
    fId: z.string().optional(),
    /** The graph as an expression in x, when the tangent is not of a function item. */
    f: z.string().default(""),
    at: z.string().default("0"),
    color: ColorSchema.default("#c0392b"),
    visible: z.boolean().default(true),
  })
  .strict();

/** A surface z = f(x, y) in a 3D scene. */
export const SurfaceItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("surface"),
    /** The right-hand side, for example `x^2 - y^2` (a leading `z =` is accepted too). */
    expr: z.string(),
    color: ColorSchema.default("#1f5fbf"),
    /** How the pencil look shades it: lines in one direction, crossing layers where darker, or a smudged tone. */
    style: ShadingStyleSchema.default("crosshatch"),
    /** How the clean look draws it; left out means shaded. */
    clean: CleanStyleSchema.optional(),
    visible: z.boolean().default(true),
  })
  .strict();

/** The shapes of a solid item. */
export const SOLID_SHAPES = ["cube", "cuboid", "prism", "pyramid", "cylinder", "cone", "sphere"] as const;
export const SolidShapeSchema = z.enum(SOLID_SHAPES);

const positive = z.number().finite().positive();

/**
 * A solid in a 3D scene. (x, y, z) is the middle of its base (the middle of
 * a sphere); the base lies in a horizontal plane and the solid stands on it.
 * Which size fields count depends on the shape (see `solidSpec`): cube `side`;
 * cuboid `width` (along x), `depth` (along y) and `height`; prism and pyramid
 * a regular base with `sides` corners of edge `side`, and `height`; cylinder
 * and cone `radius` and `height`; sphere `radius`. Fields that are left out
 * take a default.
 */
export const SolidItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("solid"),
    shape: SolidShapeSchema,
    x: z.number().finite().default(0),
    y: z.number().finite().default(0),
    z: z.number().finite().default(0),
    side: positive.optional(),
    width: positive.optional(),
    depth: positive.optional(),
    height: positive.optional(),
    radius: positive.optional(),
    sides: z.number().int().min(3).max(12).optional(),
    /** Letters (A, B, C, …) at the corners of a solid with corners. */
    labels: z.boolean().default(true),
    color: ColorSchema.default("#1f5fbf"),
    style: ShadingStyleSchema.default("crosshatch"),
    /** How the clean look draws it; left out means shaded. */
    clean: CleanStyleSchema.optional(),
    visible: z.boolean().default(true),
  })
  .strict();

/** Defaults of a new solid of revolution (the range is text, so it may use `pi` or parameters). */
export const REVOLUTION_DEFAULTS = { from: "0", to: "2", axis: "x" } as const;

/**
 * A solid of revolution in a 3D scene: the region between the graph of
 * y = f(x) and the x-axis, for x from `from` to `to`, turned once around the
 * x-axis or the y-axis (the axis passes through the origin). `curve` shows
 * the generating curve y = f(x) in the xy-plane, and the axis.
 */
export const RevolutionItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("revolution"),
    /** f(x), for example `sqrt(x)` (a leading `y =` is accepted too). */
    expr: z.string(),
    from: z.string().default(REVOLUTION_DEFAULTS.from),
    to: z.string().default(REVOLUTION_DEFAULTS.to),
    axis: z.enum(["x", "y"]).default(REVOLUTION_DEFAULTS.axis),
    curve: z.boolean().default(true),
    color: ColorSchema.default("#1f5fbf"),
    style: ShadingStyleSchema.default("crosshatch"),
    /** How the clean look draws it; left out means shaded. */
    clean: CleanStyleSchema.optional(),
    visible: z.boolean().default(true),
  })
  .strict();

/** The kinds of section: a plane cut of a solid, slices of a surface, and a cone cut by a plane. */
export const SECTION_SHAPES = ["cut", "slice", "conic"] as const;

/** Defaults of a new conic section: each half of the double cone is `height` tall with `radius` at its end; the plane is `distance` from the apex. */
export const CONIC_DEFAULTS = { height: 4, radius: 2, tilt: 0, distance: 1.5 } as const;

const sectionFields = {
  id: z.string().min(1),
  kind: z.literal("section"),
  color: ColorSchema.default("#c0392b"),
  /** How the shaded section (a cut's polygon, the inside of a conic) is drawn in the pencil look. */
  style: ShadingStyleSchema.default("hatch"),
  visible: z.boolean().default(true),
};

const Point3Schema = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

/**
 * A plane cut of a solid (`of` is the id of a solid or a solid of
 * revolution): the plane is given by an `equation` linear in x, y and z
 * (`x + y + z = 3`, `z = 2`) or by three `points` on it. The section, where
 * the plane goes through the solid, is shaded; the solid stays whole.
 */
export const CutSectionSchema = z
  .object({
    ...sectionFields,
    shape: z.literal("cut"),
    of: z.string(),
    equation: z.string().optional(),
    points: z.array(Point3Schema).length(3).optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    if ((s.equation === undefined) === (s.points === undefined)) ctx.addIssue({ code: "custom", message: "Give the plane either as an equation or as three points.", path: ["equation"] });
  });

/**
 * Slices of a surface (`of` is the id of a surface z = f(x, y)) by planes
 * x = c or y = c (traces, curves on the surface) or z = c (contour lines).
 * `at` holds the values of c, separated by commas (`-2, 0, 2`); each may be
 * an expression. `plane` shows the cutting planes.
 */
export const SliceSectionSchema = z
  .object({
    ...sectionFields,
    shape: z.literal("slice"),
    of: z.string(),
    axis: z.enum(["x", "y", "z"]).default("z"),
    at: z.string().default("0"),
    plane: z.boolean().default(true),
  })
  .strict();

/**
 * A double cone cut by a plane: the conic sections. The apex is at
 * (x, y, z) and the axis is upright; each half of the cone is `height` tall
 * and `radius` wide at its end. The plane is tilted by `tilt` degrees from
 * the horizontal (turning around a line parallel to the y-axis) and lies
 * `distance` from the apex (both may use parameters). Tilt 0 gives a circle, less than 90° minus the
 * cone's half-angle an ellipse, exactly that a parabola, more a hyperbola.
 * `inset` shows the curve in the plane beside the picture.
 */
export const ConicSectionSchema = z
  .object({
    ...sectionFields,
    shape: z.literal("conic"),
    x: z.number().finite().default(0),
    y: z.number().finite().default(0),
    z: z.number().finite().default(0),
    height: z.number().finite().positive().default(CONIC_DEFAULTS.height),
    radius: z.number().finite().positive().default(CONIC_DEFAULTS.radius),
    /** A number, or an expression in the parameters such as `a`; `resolveConic` works it out. */
    tilt: z.union([z.number().min(0).max(90), z.string()]).default(CONIC_DEFAULTS.tilt),
    distance: z.union([z.number().finite(), z.string()]).default(CONIC_DEFAULTS.distance),
    plane: z.boolean().default(true),
    inset: z.boolean().default(true),
  })
  .strict();

/** A section in a 3D scene. */
export const SectionItemSchema = z.discriminatedUnion("shape", [CutSectionSchema, SliceSectionSchema, ConicSectionSchema]);

export const ItemSchema = z.discriminatedUnion("kind", [
  FunctionItemSchema,
  RegionItemSchema,
  ParameterItemSchema,
  PointItemSchema,
  LabelItemSchema,
  TangentItemSchema,
  ImplicitItemSchema,
  ParametricItemSchema,
  PolarItemSchema,
  SurfaceItemSchema,
  SolidItemSchema,
  RevolutionItemSchema,
  SectionItemSchema,
]);

/** Item kinds of 3D scenes; parameters belong to both. */
const ITEM_KINDS_3D: ReadonlySet<string> = new Set(["surface", "solid", "revolution", "section"]);

/** Whether an item of this kind may be in a scene of `dimension`. */
export function kindFitsDimension(kind: Item["kind"], dimension: Dimension): boolean {
  if (kind === "parameter") return true;
  return ITEM_KINDS_3D.has(kind) === (dimension === "3d");
}

/** What an item of this kind is called in messages. */
export function itemNoun(kind: Item["kind"]): string {
  return kind === "revolution" ? "solid of revolution" : kind;
}

/** Why an item of this kind cannot be in a scene of `dimension`, or null if it can. */
export function dimensionProblem(kind: Item["kind"], dimension: Dimension): string | null {
  if (kindFitsDimension(kind, dimension)) return null;
  const noun = itemNoun(kind);
  return dimension === "2d"
    ? `A ${noun} belongs to a 3D graph; switch the graph to 3D first (dimension "3d").`
    : `A ${noun} belongs to a 2D graph; a 3D graph has surfaces (z = f(x, y)), solids, solids of revolution, sections and parameters.`;
}

export const SceneSchema = z
  .object({
    version: z.literal(1).default(1),
    /** Seeds all randomness of the pencil look (with each item's id). */
    seed: z.number().int().default(1),
    dimension: DimensionSchema.default("2d"),
    /** 2D: the part of the plane that is shown. */
    view: ViewSchema.default({ ...DEFAULT_VIEW }),
    /** 3D: the part of space that is shown, and where it is seen from. */
    box: BoxSchema.default({ ...DEFAULT_BOX }),
    camera: CameraSchema.default({ ...DEFAULT_CAMERA }),
    axes: z.boolean().default(true),
    grid: z.boolean().default(true),
    paper: PaperSchema.default("squared"),
    /** 0 = loose sketch, 1 = ruler-precise. */
    neatness: z.number().min(0).max(1).default(0.7),
    items: z.array(ItemSchema).default([]),
  })
  .strict()
  .superRefine((scene, ctx) => {
    const seen = new Set<string>();
    scene.items.forEach((item, i) => {
      const problem = dimensionProblem(item.kind, scene.dimension);
      if (problem) ctx.addIssue({ code: "custom", message: problem, path: ["items", i, "kind"] });
      if (seen.has(item.id)) ctx.addIssue({ code: "custom", message: `Duplicate item id "${item.id}".`, path: ["items", i, "id"] });
      seen.add(item.id);
    });
    const names = new Set<string>();
    scene.items.forEach((item, i) => {
      if (item.kind !== "parameter") return;
      if (names.has(item.name)) ctx.addIssue({ code: "custom", message: `Duplicate parameter name "${item.name}".`, path: ["items", i, "name"] });
      names.add(item.name);
    });
  });

export type View = z.infer<typeof ViewSchema>;
export type Dimension = z.infer<typeof DimensionSchema>;
export type Box = z.infer<typeof BoxSchema>;
export type Camera = z.infer<typeof CameraSchema>;
export type SurfaceItem = z.infer<typeof SurfaceItemSchema>;
export type SolidItem = z.infer<typeof SolidItemSchema>;
export type SolidShape = z.infer<typeof SolidShapeSchema>;
export type RevolutionItem = z.infer<typeof RevolutionItemSchema>;
export type RevolutionAxis = RevolutionItem["axis"];
export type CutSection = z.infer<typeof CutSectionSchema>;
export type SliceSection = z.infer<typeof SliceSectionSchema>;
export type ConicSection = z.infer<typeof ConicSectionSchema>;
export type SectionItem = z.infer<typeof SectionItemSchema>;
export type SectionShape = SectionItem["shape"];
export type SliceAxis = SliceSection["axis"];
export type Point3 = z.infer<typeof Point3Schema>;
export type Paper = z.infer<typeof PaperSchema>;
export type Domain = z.infer<typeof DomainSchema>;
export type FunctionItem = z.infer<typeof FunctionItemSchema>;
export type ShadingStyle = z.infer<typeof ShadingStyleSchema>;
export type CleanStyle = z.infer<typeof CleanStyleSchema>;
export type BetweenRegion = z.infer<typeof BetweenRegionSchema>;
export type InequalityRegion = z.infer<typeof InequalityRegionSchema>;
export type RegionItem = z.infer<typeof RegionItemSchema>;
export type ParameterItem = z.infer<typeof ParameterItemSchema>;
export type PointItem = z.infer<typeof PointItemSchema>;
export type LabelItem = z.infer<typeof LabelItemSchema>;
export type TangentItem = z.infer<typeof TangentItemSchema>;
export type ImplicitItem = z.infer<typeof ImplicitItemSchema>;
export type ParametricItem = z.infer<typeof ParametricItemSchema>;
export type PolarItem = z.infer<typeof PolarItemSchema>;
/** Curves other than y = f(x), drawn as polylines. */
export type CurveItem = ImplicitItem | ParametricItem | PolarItem;
export type Item = z.infer<typeof ItemSchema>;
/** Items that are drawn in a pencil colour (all but parameters). */
export type DrawnItem = Exclude<Item, ParameterItem>;
export type Scene = z.infer<typeof SceneSchema>;
/** A scene as written by hand or by Claude: defaults may be left out. */
export type SceneInput = z.input<typeof SceneSchema>;

export type ParseSceneResult = { ok: true; scene: Scene } | { ok: false; errors: string[] };

/** Validates a scene and fills in defaults. Errors are one line each, with the path. */
export function parseScene(input: unknown): ParseSceneResult {
  const result = SceneSchema.safeParse(input);
  if (result.success) return { ok: true, scene: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => (issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message)),
  };
}

/** An empty scene with all defaults (2D unless `dimension` says otherwise). */
export function createScene(dimension: Dimension = "2d"): Scene {
  return SceneSchema.parse({ dimension });
}

/** The parameters of a scene by name, as expressions get them. */
export function sceneParams(scene: Pick<Scene, "items">): Record<string, number> {
  const params: Record<string, number> = {};
  for (const item of scene.items) if (item.kind === "parameter") params[item.name] = item.value;
  return params;
}
