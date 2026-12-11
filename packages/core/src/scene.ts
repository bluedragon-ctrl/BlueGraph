/**
 * The scene document: the single source of truth for a graph. The UI and the
 * MCP tools edit it; renderers only read it. Everything is in maths
 * coordinates; expressions are stored as text and compiled when rendering, so
 * a scene with a typo in an expression is still a valid scene (the UI shows
 * the error next to the item).
 *
 * Later steps add item kinds (regions, points, labels, parameters, 3D) to the
 * `items` union.
 */
import { z } from "zod";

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

/** A graph y = f(x). */
export const FunctionItemSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("function"),
    /** The right-hand side, for example `x^2 - 1` (a leading `y =` is accepted too). */
    expr: z.string(),
    color: ColorSchema.default("#1f5fbf"),
    visible: z.boolean().default(true),
    /** Draw only for min ≤ x ≤ max. */
    domain: z
      .object({ min: z.number().finite().optional(), max: z.number().finite().optional() })
      .refine((d) => d.min === undefined || d.max === undefined || d.min < d.max, { message: "min must be less than max." })
      .optional(),
  })
  .strict();

export const ItemSchema = z.discriminatedUnion("kind", [FunctionItemSchema]);

export const SceneSchema = z
  .object({
    version: z.literal(1).default(1),
    /** Seeds all randomness of the pencil look (with each item's id). */
    seed: z.number().int().default(1),
    dimension: z.literal("2d").default("2d"),
    view: ViewSchema.default({ xMin: -10, xMax: 10, yMin: -7, yMax: 7 }),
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
      if (seen.has(item.id)) ctx.addIssue({ code: "custom", message: `Duplicate item id "${item.id}".`, path: ["items", i, "id"] });
      seen.add(item.id);
    });
  });

export type View = z.infer<typeof ViewSchema>;
export type Paper = z.infer<typeof PaperSchema>;
export type FunctionItem = z.infer<typeof FunctionItemSchema>;
export type Item = z.infer<typeof ItemSchema>;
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

/** An empty 2D scene with all defaults. */
export function createScene(): Scene {
  return SceneSchema.parse({});
}
