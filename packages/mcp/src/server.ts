/**
 * The BlueGraph MCP server: tools that edit the scene in maths coordinates
 * and a tool that renders it, so Claude can see the picture it made. Claude
 * never draws strokes; it only edits the scene.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { CLEAN_STYLES, EXPRESSION_FUNCTIONS, SOLID_SHAPES, sceneParams } from "@bluegraph/core";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { renderScene, type Look } from "./render.js";
import { GraphSession, describeAnalysis, describeItem, sceneProblems, type EditResult } from "./session.js";

export const SERVER_NAME = "bluegraph";
export const SERVER_VERSION = "0.1.0";

export const INSTRUCTIONS = `BlueGraph draws function graphs in 2D and 3D that look like coloured pencil on paper, for school students.
You edit a scene in maths coordinates; the server draws it. Call get_graph to look at the picture after your edits.

Expression notation (English): decimal point (2.5), ^ for powers, implicit multiplication (2x, 3sin(x)), radians,
ln = natural log, log = base 10, log(x, b) = base b, constants pi and e.
Functions: ${EXPRESSION_FUNCTIONS.join(", ")}.
Functions are written as the right-hand side of y = ..., e.g. "x^2 - 3". A leading "y =" is accepted.

Regions: "between" shades the area between f and g (whichever is on top; g defaults to 0, so it is the area under f);
use domain {min, max} for the x-range ("from x = 0 to x = 2"); its ends may be expressions in the parameters ("from 0 to a").
Instead of writing a graph out again, name a function that is already on the graph by its id: fId and gId for regions,
fId for tangents. The region or tangent then follows the function when it changes and stays inside its domain. An inequality region shades y > 2x + 1,
y <= sin(x) or x^2 < y <= x + 2 and draws its boundary dashed where strict. To shade the area enclosed by two
curves, use their intersections as the domain.

Parameters: add_parameter makes a one-letter number (a, b, k, ...) that expressions can use, such as "a*x^2 + b".
Add the parameter first, then the functions that use it; the student gets a slider, and update_item with a new value
redraws every graph that uses it. Points (add_point; coordinates may use parameters), handwritten labels (add_label),
and tangents (add_tangent: the tangent line of a function at x = at; give fId, the function's id, and at, which may use a parameter
so a slider moves the tangent along the graph) annotate the graph. analyze lists zeros, local maxima
and minima, y-intercepts and intersections of the visible functions, so you can explain them and mark them with add_point.

Other curves: add_implicit for an equation in x and y ("x^2 + y^2 = 25", "y^2 = x^3 - x"; marching squares, so any equation works),
add_parametric for (x(t), y(t)) and add_polar for r = f(theta). The ranges of t and theta are expressions (default 0 to 2*pi).

3D: new_graph with dimension "3d" starts a 3D graph: a box with x, y and z ranges (xMin ... zMax, default -5 to 5),
always drawn as a cube, seen through a camera (azimuth: degrees around the z-axis, 0 = looking from the x-axis,
default 30; elevation: degrees above the xy-plane, default 25; zoom, default 1). add_surface draws z = f(x, y),
such as "x^2 - y^2" or "sin(x)*cos(y)"; it is cut off at the top and bottom of the box. Parameters work in 3D too.
add_solid draws a cube, cuboid, prism, pyramid, cylinder, cone or sphere standing at (x, y, z); corners get letters A, B, C, ...
(S for an apex; later solids A', B', ...), hidden edges are dashed, round solids get an outline; like surfaces, they are cut off at the walls of the box. Because the box is drawn as a cube, give the three axes
equal ranges (for example -4 to 4 and z from 0 to 8) or the solids look stretched.
add_revolution turns the region between y = f(x) and the x-axis, for x from "from" to "to", once around the x-axis or the y-axis
(the axes of the box: the solid lies along that axis), and shows the generating curve y = f(x) in the xy-plane and the axis;
the result tells the volume. To see a solid around the x-axis from the side with x to the right, use a camera azimuth of about -60
(the generating curve, at positive y, is then behind the solid and dashed); azimuth 60 shows it in front, with x running to the left.
add_section makes sections (3D): type "cut" cuts a solid or solid of revolution (of = its id) by a plane, given by an equation linear in x, y, z
("x + y + z = 3", "z = 2") or by three points on it; the section is shaded and the result names its polygon (triangle ... hexagon) and its area.
The solid stays whole and looks like glass: the section shows through it, its outline dashed on the faces at the back.
Type "slice" slices a surface (of = its id) by planes x = c or y = c (traces, curves on the surface) or z = c (contour lines); at lists the values ("-2, 0, 2").
Type "conic" draws a double cone (apex at x, y, z; height and radius of each half) cut by a plane tilted tilt degrees from the horizontal, distance from the apex
(positive: above the apex, falling towards +x); curve "circle", "ellipse", "parabola" or "hyperbola" chooses the tilt for you. The curve is also drawn in 2D in a small
figure beside the picture with its name. tilt and distance may use parameters (add_parameter first), so a slider moves the plane. A circle needs tilt 0, an ellipse less tilt than the cone's side, a parabola exactly as steep, a hyperbola steeper (it cuts both halves).
A graph is either 2D or 3D: functions, regions, curves, points, labels and tangents belong to 2D graphs, surfaces, solids, solids of revolution and sections to 3D ones.

Colours are #rrggbb. Regions drawn from an existing function take its colour unless you give one.`;

const DomainInput = z
  .object({
    min: z.union([z.number(), z.string()]).optional().describe('Left end of the x-range (open if left out): a number or an expression in the parameters, e.g. "a".'),
    max: z.union([z.number(), z.string()]).optional().describe('Right end of the x-range (open if left out): a number or an expression in the parameters, e.g. "a".'),
  })
  .describe("Limit to min ≤ x ≤ max.");

const ViewFields = {
  xMin: z.number().optional().describe("2D: left edge of the visible plane. 3D: start of the box's x range."),
  xMax: z.number().optional().describe("2D: right edge. 3D: end of the x range."),
  yMin: z.number().optional().describe("2D: bottom edge. 3D: start of the y range."),
  yMax: z.number().optional().describe("2D: top edge. 3D: end of the y range."),
  zMin: z.number().optional().describe("3D only: bottom of the box."),
  zMax: z.number().optional().describe("3D only: top of the box."),
  azimuth: z.number().optional().describe("3D only: camera direction in degrees around the z-axis (0 = looking from the x-axis; default 30)."),
  elevation: z.number().min(-90).max(90).optional().describe("3D only: camera height in degrees above the xy-plane (default 25; 90 = from straight above)."),
  zoom: z.number().min(0.25).max(8).optional().describe("3D only: 1 fits the box (default), 2 is twice as large."),
  grid: z.boolean().optional().describe("Faint grid lines at the labelled ticks."),
  axes: z.boolean().optional().describe("Draw the x- and y-axis."),
  paper: z.enum(["plain", "squared"]).optional().describe("Plain paper or squared school notebook paper."),
  neatness: z.number().min(0).max(1).optional().describe("0 = loose sketch, 1 = ruler-precise (default 0.7)."),
};

const ShadingFields = {
  color: z.string().optional().describe("Pencil colour as #rrggbb."),
  style: z.enum(["hatch", "crosshatch", "smudge"]).optional().describe("Parallel lines, two crossing layers of lines, or a soft smudged tone (default hatch)."),
  tone: z.number().min(0).max(1).optional().describe("How dark: 0 = light, 1 = dark (default 0.5)."),
  angle: z.number().optional().describe("Direction of the hatch lines in degrees counter-clockwise from the x-axis (default 45)."),
};

const CleanField = z
  .enum(CLEAN_STYLES)
  .optional()
  .describe('How the clean look draws it: shaded (default), smooth (no lines on it), wireframe, transparent (see-through) or height (colour by z). The pencil look ignores it.');

const RenderFields = {
  look: z.enum(["pencil", "clean"]).optional().describe("pencil (default): how the student sees it at rest; clean: the fast vector drawing. 3D graphs have the pencil look too: contour lines and shaded tone (hatching, cross-hatching or smudge, see add_surface)."),
  width: z.number().int().positive().optional().describe("Width in pixels; by default it follows the view so both axes have the same scale (3D: 720 × 600)."),
  height: z.number().int().positive().optional().describe("Height in pixels."),
};

function text(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }] };
}

function failure(errors: string[]): CallToolResult {
  return { content: [{ type: "text", text: `Nothing changed.\n${errors.map((e) => `- ${e}`).join("\n")}` }], isError: true };
}

/** The tool result of an edit, with any expressions in the scene that cannot be read. */
function edited(session: GraphSession, result: EditResult): CallToolResult {
  if (!result.ok) return failure(result.errors);
  const problems = sceneProblems(session.scene);
  const note = problems.length > 0 ? `\nThese items cannot be drawn:\n${problems.map((p) => `- ${p}`).join("\n")}` : "";
  return text(result.message + note);
}

/** Creates the server with its tools; `session` holds the scene (a new empty one by default). */
export function createServer(session: GraphSession = new GraphSession(), liveUrl?: () => string): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "live_view",
    {
      title: "Live view",
      description: "Returns the address of the live view: open it in a browser to watch the graph while you edit it. Edits the student makes there are visible to get_graph.",
      annotations: { readOnlyHint: true },
    },
    async () => (liveUrl ? text(`Live view: ${liveUrl()}\nIt updates while you edit the graph, and the student's changes in it show up in get_graph.`) : failure(["The live view is not running."])),
  );

  server.registerTool(
    "new_graph",
    {
      title: "New graph",
      description:
        'Clears the graph and starts an empty one, 2D unless dimension is "3d". Unset settings take their defaults: ' +
        "2D: x from -10 to 10, y from -7 to 7; 3D: x, y and z from -5 to 5, azimuth 30, elevation 25, zoom 1; grid and axes on, squared paper, neatness 0.7.",
      inputSchema: { dimension: z.enum(["2d", "3d"]).optional().describe("2d (default): graphs in the plane; 3d: surfaces in a box."), ...ViewFields },
      annotations: { destructiveHint: true, idempotentHint: true },
    },
    async (args) => edited(session, session.newGraph(args)),
  );

  server.registerTool(
    "set_view",
    {
      title: "Set view",
      description:
        "Changes the visible part of the plane (2D: any of xMin, xMax, yMin, yMax) or the box and camera (3D: xMin ... zMax, azimuth, elevation, zoom), " +
        "the grid, axes, paper or neatness. Unset settings stay as they are. To switch between 2D and 3D use new_graph.",
      inputSchema: ViewFields,
      annotations: { idempotentHint: true },
    },
    async (args) => edited(session, session.setView(args)),
  );

  server.registerTool(
    "add_function",
    {
      title: "Add function",
      description: "Draws the graph of y = f(x) in coloured pencil. Returns the new item's id.",
      inputSchema: {
        expr: z.string().describe('The right-hand side of y = ..., e.g. "x^2 - 3", "2sin(x)", "1/x", "ln(x)".'),
        id: z.string().min(1).optional().describe("A name for the item (default f1, f2, ...)."),
        color: z.string().optional().describe("Pencil colour as #rrggbb (default: the next unused pencil)."),
        domain: DomainInput.optional(),
      },
    },
    async ({ domain, ...args }) => edited(session, session.addFunction({ ...args, ...(domain ? { domain } : {}) })),
  );

  server.registerTool(
    "add_region",
    {
      title: "Add shaded region",
      description:
        "Shades a region with coloured pencil: the area between two graphs (each either a function already on the graph, by id: fId and gId, " +
        "or an expression: f and g; the second one defaults to the x-axis), or the points satisfying an inequality in y (give inequality). " +
        "Limit it to an x-range with domain; its ends may use parameters. " +
        'Examples: area under f1 from 0 to 2: fId="f1", domain {min: 0, max: 2}. Between f1 and f2: fId="f1", gId="f2", domain {min: -1, max: 2}. ' +
        'Area under x^2 from 0 to a: f="x^2", domain {min: 0, max: "a"}. Inequality: "y > 2x + 1".',
      inputSchema: {
        fId: z.string().optional().describe("The id of a function on the graph that is one boundary (instead of f)."),
        gId: z.string().optional().describe("The id of a function on the graph that is the other boundary (instead of g)."),
        f: z.string().optional().describe("One boundary graph, as the right-hand side of y = ..."),
        g: z.string().optional().describe('The other boundary graph (default "0", the x-axis).'),
        inequality: z.string().optional().describe('Instead of f and g: an inequality in y, e.g. "y > 2x + 1" or "x^2 < y <= x + 2".'),
        id: z.string().min(1).optional().describe("A name for the item (default r1, r2, ...)."),
        ...ShadingFields,
        domain: DomainInput.optional(),
      },
    },
    async ({ domain, ...args }) => edited(session, session.addRegion({ ...args, ...(domain ? { domain } : {}) })),
  );

  const RangeFields = {
    tMin: z.union([z.number(), z.string()]).optional().describe("Start of the range, a number or expression such as pi (default 0)."),
    tMax: z.union([z.number(), z.string()]).optional().describe("End of the range, a number or expression such as 2*pi (default 2*pi)."),
    id: z.string().min(1).optional().describe("A name for the item (default c1, c2, ...)."),
    color: z.string().optional().describe("Pencil colour as #rrggbb."),
  };

  server.registerTool(
    "add_implicit",
    {
      title: "Add implicit curve",
      description: 'Draws the curve of an equation in x and y, e.g. "x^2 + y^2 = 25" (circle), "x*y = 4", "y^2 = x^3 - x". Parameters may be used. A side may be left out ("= 0").',
      inputSchema: {
        equation: z.string().describe("The equation with one = sign."),
        id: z.string().min(1).optional().describe("A name for the item (default c1, c2, ...)."),
        color: z.string().optional().describe("Pencil colour as #rrggbb."),
      },
    },
    async (args) => edited(session, session.addImplicit(args)),
  );

  server.registerTool(
    "add_parametric",
    {
      title: "Add parametric curve",
      description: 'Draws the curve (x(t), y(t)) for tMin ≤ t ≤ tMax, e.g. x = "3cos(t)", y = "2sin(t)" (an ellipse) or a Lissajous figure.',
      inputSchema: {
        x: z.string().describe("x as an expression in t."),
        y: z.string().describe("y as an expression in t."),
        ...RangeFields,
      },
    },
    async ({ tMin, tMax, ...rest }) => edited(session, session.addParametric({ ...rest, ...(tMin !== undefined ? { tMin } : {}), ...(tMax !== undefined ? { tMax } : {}) })),
  );

  server.registerTool(
    "add_polar",
    {
      title: "Add polar curve",
      description: 'Draws the polar curve r = f(theta) (radians) for tMin ≤ theta ≤ tMax, e.g. r = "1 + cos(theta)" (cardioid), "2sin(3theta)" (rose). r may be negative.',
      inputSchema: {
        r: z.string().describe("r as an expression in theta."),
        ...RangeFields,
      },
    },
    async ({ tMin, tMax, ...rest }) => edited(session, session.addPolar({ ...rest, ...(tMin !== undefined ? { tMin } : {}), ...(tMax !== undefined ? { tMax } : {}) })),
  );

  server.registerTool(
    "add_surface",
    {
      title: "Add surface",
      description: 'Draws the surface z = f(x, y) in a 3D graph (start one with new_graph and dimension "3d"), e.g. "x^2 - y^2" (saddle), "sin(x)*cos(y)", "sqrt(9 - x^2 - y^2)" (hemisphere). Parameters may be used.',
      inputSchema: {
        expr: z.string().describe('The right-hand side of z = ..., an expression in x and y. A leading "z =" is accepted.'),
        id: z.string().min(1).optional().describe("A name for the item (default s1, s2, ...)."),
        color: z.string().optional().describe("Pencil colour as #rrggbb (default: the next unused pencil)."),
        style: ShadingFields.style.describe("How the pencil look shades the surface: one layer of lines, crossing layers where it is darker, or a soft smudged tone (default crosshatch)."),
        clean: CleanField,
      },
    },
    async (args) => edited(session, session.addSurface(args)),
  );

  server.registerTool(
    "add_solid",
    {
      title: "Add solid",
      description:
        'Draws a solid in a 3D graph (start one with new_graph and dimension "3d"). It stands on its base, whose middle is (x, y, z) (default the origin; for a sphere that is its middle). ' +
        "Sizes by shape: cube: side; cuboid: width (along x), depth (along y), height; prism: sides (3 to 12, default 3), side (edge of the regular base), height; " +
        "pyramid: sides (default 4), side, height; cylinder and cone: radius, height; sphere: radius. Sizes left out take a default. " +
        "Corners get letters A, B, C, ... (bottom first, S for an apex) unless labels is false; the second lettered solid gets A', B', ..., the third A'', ... " +
        "Edges hidden behind the solid are dashed. " +
        "A solid is cut off at the walls of the box (the cut is drawn as a flat face), so make the box big enough for it.",
      inputSchema: {
        shape: z.enum(SOLID_SHAPES).describe("cube, cuboid, prism, pyramid, cylinder, cone or sphere."),
        x: z.number().optional().describe("x of the middle of the base (default 0)."),
        y: z.number().optional().describe("y of the middle of the base (default 0)."),
        z: z.number().optional().describe("Height of the base (default 0)."),
        side: z.number().positive().optional().describe("Edge of a cube, or of the regular base of a prism or pyramid (default 2)."),
        width: z.number().positive().optional().describe("Cuboid: length along x (default 3)."),
        depth: z.number().positive().optional().describe("Cuboid: length along y (default 2)."),
        height: z.number().positive().optional().describe("Height (default 3; 2 for a cuboid)."),
        radius: z.number().positive().optional().describe("Cylinder, cone and sphere (default 1; 1.5 for a sphere)."),
        sides: z.number().int().min(3).max(12).optional().describe("Corners of the base of a prism (default 3) or pyramid (default 4)."),
        labels: z.boolean().optional().describe("Letters at the corners (default true)."),
        id: z.string().min(1).optional().describe("A name for the item (default b1, b2, ...)."),
        color: z.string().optional().describe("Pencil colour as #rrggbb (default: the next unused pencil)."),
        style: ShadingFields.style.describe("How the pencil look shades it: one layer of lines, crossing layers where it is darker, or a soft smudged tone (default crosshatch)."),
        clean: CleanField,
      },
    },
    async (args) => edited(session, session.addSolid(args)),
  );

  server.registerTool(
    "add_revolution",
    {
      title: "Add solid of revolution",
      description:
        'Draws a solid of revolution in a 3D graph (start one with new_graph and dimension "3d"): the region between the graph of y = f(x) and the x-axis, for x from "from" to "to", ' +
        "turned once around the x-axis (discs: volume = pi * integral of f(x)^2) or the y-axis (shells: volume = 2 pi * integral of |x| f(x); then from and to must lie on one side of x = 0). " +
        'Examples: "sqrt(x)" from 0 to 4 around x (a paraboloid), "x" from 0 to 3 (a cone), "sqrt(9 - x^2)" from -3 to 3 (a sphere), "x^2" from 0 to 2 around y (a bowl). ' +
        "The generating curve y = f(x) is drawn in the xy-plane with the axis (dash-dot) unless curve is false; hidden lines are dashed. Like other solids it is cut off at the walls of the box. " +
        "The result tells the volume. Parameters may be used in f, from and to.",
      inputSchema: {
        expr: z.string().describe('f(x), an expression in x; a leading "y =" is accepted.'),
        from: z.union([z.number(), z.string()]).optional().describe('Start of the x-range, a number or an expression such as "pi" (default 0).'),
        to: z.union([z.number(), z.string()]).optional().describe("End of the x-range (default 2)."),
        axis: z.enum(["x", "y"]).optional().describe("The axis to turn around (default x)."),
        curve: z.boolean().optional().describe("Show the generating curve and the axis (default true)."),
        id: z.string().min(1).optional().describe("A name for the item (default v1, v2, ...)."),
        color: z.string().optional().describe("Pencil colour as #rrggbb (default: the next unused pencil)."),
        style: ShadingFields.style.describe("How the pencil look shades it: one layer of lines, crossing layers where it is darker, or a soft smudged tone (default crosshatch)."),
        clean: CleanField,
      },
    },
    async (args) => edited(session, session.addRevolution(args)),
  );

  server.registerTool(
    "add_section",
    {
      title: "Add section",
      description:
        'Draws a section in a 3D graph. type "cut": the plane cut of a solid or solid of revolution (of = its id, default the last one); give the plane as equation ' +
        '(linear in x, y, z: "x + y + z = 3", "z = 1.5", "x - y = 0") or as three points [[x, y, z], ...] (they are marked). The section is shaded and outlined (dashed on the hidden faces); ' +
        "the result tells its shape (triangle, quadrilateral, ... for solids with flat faces) and its area. " +
        'type "slice": slices of a surface (of = its id, default the last one) by the planes axis = c for each value c in at ("1" or "-2, 0, 2"): x or y gives traces (curves on the surface), z gives contour lines; plane shows the cutting planes. ' +
        'type "conic": a double cone with an upright axis, apex at (x, y, z) (default the origin), each half height tall (default 4) and radius wide at its end (default 2), cut by a plane ' +
        "tilted tilt degrees from the horizontal (0 to 90) at distance from the apex (default 1.5; positive is above the apex and on the +x side). curve chooses the tilt for a circle, ellipse, parabola or hyperbola. " +
        "The conic is shown on the cone, with the plane, and in 2D beside the picture (inset). The result names the curve.",
      inputSchema: {
        type: z.enum(["cut", "slice", "conic"]).describe("cut (a solid by a plane), slice (a surface by planes x, y or z = c), conic (a double cone by a plane)."),
        of: z.string().optional().describe("cut: id of the solid or solid of revolution; slice: id of the surface (default: the last one)."),
        equation: z.string().optional().describe('cut: the plane, e.g. "x + y + z = 3" or "z = 2" (parameters may be used).'),
        points: z.array(z.tuple([z.number(), z.number(), z.number()])).length(3).optional().describe("cut: three points of the plane instead of an equation, e.g. [[1, 0, 0], [0, 1, 0], [0, 0, 1]]."),
        axis: z.enum(["x", "y", "z"]).optional().describe("slice: x or y = c (traces) or z = c (contour lines; default)."),
        at: z.union([z.number(), z.string()]).optional().describe('slice: the values of c, separated by commas, e.g. "-2, 0, 2" (default 0).'),
        plane: z.boolean().optional().describe("slice and conic: show the cutting plane (default true)."),
        x: z.number().optional().describe("conic: apex x (default 0)."),
        y: z.number().optional().describe("conic: apex y (default 0)."),
        z: z.number().optional().describe("conic: apex z (default 0)."),
        height: z.number().positive().optional().describe("conic: height of each half of the cone (default 4)."),
        radius: z.number().positive().optional().describe("conic: radius at the end of each half (default 2)."),
        tilt: z.union([z.number().min(0).max(90), z.string()]).optional().describe("conic: the plane's tilt in degrees from the horizontal (default 0, a circle), a number or an expression in the parameters such as a."),
        distance: z.union([z.number(), z.string()]).optional().describe("conic: distance of the plane from the apex (default 1.5; 0 gives a point, a line or two lines), a number or an expression."),
        curve: z.enum(["circle", "ellipse", "parabola", "hyperbola"]).optional().describe("conic: the curve to cut; chooses the tilt."),
        inset: z.boolean().optional().describe("conic: show the curve in 2D beside the picture (default true)."),
        id: z.string().min(1).optional().describe("A name for the item (default sec1, sec2, ...)."),
        color: z.string().optional().describe("Pencil colour as #rrggbb (default: the next unused pencil)."),
        style: ShadingFields.style.describe("How the pencil look shades the section: one layer of lines (default), crossing layers, or a soft smudged tone."),
      },
    },
    async ({ type, at, ...rest }) => edited(session, session.addSection({ shape: type, ...rest, ...(at !== undefined ? { at: String(at) } : {}) })),
  );

  server.registerTool(
    "add_parameter",
    {
      title: "Add parameter",
      description:
        "Adds a parameter: a number with a one-letter name (not x, y or e) that expressions of functions, regions, points and tangents may use, " +
        'for example name "a" and then add_function "a*x^2". The student sees a slider. Change the value later with update_item. ' +
        "The item id is the name unless given.",
      inputSchema: {
        name: z.string().optional().describe("One letter, such as a, b, k (default: the next free letter)."),
        value: z.number().optional().describe("Start value (default 1)."),
        min: z.number().optional().describe("Left end of the slider (default -5)."),
        max: z.number().optional().describe("Right end of the slider (default 5)."),
        step: z.number().positive().optional().describe("Slider step (default 0.1)."),
        id: z.string().min(1).optional(),
      },
    },
    async (args) => edited(session, session.addParameter(args)),
  );

  server.registerTool(
    "add_point",
    {
      title: "Add point",
      description: 'Marks a point with a dot and an optional handwritten label next to it. x and y are numbers or expressions in the parameters, e.g. x = 2, y = "a*2^2".',
      inputSchema: {
        x: z.union([z.number(), z.string()]).describe("x coordinate."),
        y: z.union([z.number(), z.string()]).describe("y coordinate."),
        label: z.string().optional().describe('Text next to the point, e.g. "A" or "(2, 4)".'),
        id: z.string().min(1).optional().describe("A name for the item (default pt1, pt2, ...)."),
        color: z.string().optional().describe("Pencil colour as #rrggbb."),
      },
    },
    async (args) => edited(session, session.addPoint(args)),
  );

  server.registerTool(
    "add_label",
    {
      title: "Add label",
      description: "Writes handwritten text on the graph with its left end at (x, y). Letters, digits and the signs ( ) = , : ' / ^ < > * + - . are drawn; other characters are left out.",
      inputSchema: {
        text: z.string().describe('The text, e.g. "y = x^2".'),
        x: z.number().optional().describe("x of the left end of the text (default: middle of the view)."),
        y: z.number().optional().describe("y of the middle of the text (default: middle of the view)."),
        id: z.string().min(1).optional().describe("A name for the item (default l1, l2, ...)."),
        color: z.string().optional().describe("Pencil colour as #rrggbb (default graphite)."),
      },
    },
    async (args) => edited(session, session.addLabel(args)),
  );

  server.registerTool(
    "add_tangent",
    {
      title: "Add tangent",
      description:
        "Draws the tangent line of a graph at x = at, with a dot at the point of tangency. " +
        "Name a function that is on the graph by its id (fId), or give the graph as an expression (f); the default is the last function. " +
        'at may be an expression in the parameters: with at = "a" the slider of a moves the tangent along the graph.',
      inputSchema: {
        fId: z.string().optional().describe('The id of the function to touch, e.g. "f1" (default: the last function).'),
        f: z.string().optional().describe('Instead of fId: the graph, as the right-hand side of y = ..., e.g. "x^2".'),
        at: z.union([z.number(), z.string()]).optional().describe('x of the point of tangency: a number or an expression in the parameters, e.g. 1 or "a" (default 0).'),
        id: z.string().min(1).optional().describe("A name for the item (default t1, t2, ...)."),
        color: z.string().optional().describe("Pencil colour as #rrggbb (default: the colour of the function)."),
      },
    },
    async (args) => edited(session, session.addTangent(args)),
  );

  server.registerTool(
    "analyze",
    {
      title: "Analyze",
      description:
        "Finds, for every visible function, where it crosses the x-axis (zeros), its local maxima and minima and its y-intercept, " +
        "and where each pair of graphs meet. Looks at the visible x-range (and each function's own domain) unless xMin / xMax are given. " +
        "Use it to explain a graph or to mark the points with add_point.",
      inputSchema: {
        xMin: z.number().optional().describe("Look from this x (default: the left edge of the view)."),
        xMax: z.number().optional().describe("Look up to this x (default: the right edge of the view)."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ xMin, xMax }) => text(describeAnalysis(session.scene, { ...(xMin !== undefined ? { xMin } : {}), ...(xMax !== undefined ? { xMax } : {}) })),
  );

  server.registerTool(
    "update_item",
    {
      title: "Update item",
      description:
        "Changes some fields of an item; the others stay. Functions have expr, color, visible, domain; " +
        "regions have f, g, fId, gId, inequality, color, visible, style, tone, angle, domain. domain: null removes the x-range. " +
        "A region's or tangent's graph is an expression (f, g) or a function by id (fId, gId); giving one drops the other. " +
        "Giving a between-region an inequality (or an inequality region f) changes its kind. " +
        "Parameters have name, value, min, max, step (set value to move the slider); points x, y, label (null removes it), color, visible; " +
        "labels x, y, text, color, visible; tangents fId, f, at, color, visible; implicit curves equation, color, visible; " +
        "parametric curves x, y, tMin, tMax, color, visible; polar curves r, tMin, tMax, color, visible; surfaces expr, color, style, clean, visible; solids shape, x, y, z, side, width, depth, height, radius, sides, labels, color, style, clean, visible; " +
        "solids of revolution expr, from, to, axis, curve, color, style, clean, visible; " +
        "sections: cuts of, equation, points (giving one drops the other), color, style, visible; slices of, axis, at, plane, color, style, visible; " +
        "conic sections x, y, z, height, radius, tilt, distance, plane, inset, color, style, visible.",
      inputSchema: {
        id: z.string().describe("The item to change."),
        expr: z.string().optional(),
        f: z.string().optional(),
        g: z.string().optional(),
        fId: z.string().optional().describe("Tangent, region: the id of the function that is the (first) graph."),
        gId: z.string().optional().describe("Region: the id of the function that is the second graph."),
        inequality: z.string().optional(),
        equation: z.string().optional(),
        r: z.string().optional(),
        tMin: z.union([z.number(), z.string()]).optional(),
        tMax: z.union([z.number(), z.string()]).optional(),
        name: z.string().optional(),
        value: z.number().optional(),
        min: z.number().optional(),
        max: z.number().optional(),
        step: z.number().positive().optional(),
        x: z.union([z.number(), z.string()]).optional(),
        y: z.union([z.number(), z.string()]).optional(),
        label: z.string().nullable().optional(),
        text: z.string().optional(),
        at: z.union([z.number(), z.string()]).optional(),
        shape: z.enum(SOLID_SHAPES).optional().describe("Solid: its shape."),
        z: z.number().optional().describe("Solid: height of the base. Conic section: apex z."),
        side: z.number().positive().optional().describe("Solid: edge of a cube, or of the base of a prism or pyramid."),
        width: z.number().positive().optional().describe("Solid: cuboid length along x."),
        depth: z.number().positive().optional().describe("Solid: cuboid length along y."),
        height: z.number().positive().optional().describe("Solid: height. Conic section: height of each half of the cone."),
        radius: z.number().positive().optional().describe("Solid: radius of a cylinder, cone or sphere. Conic section: radius of the cone at its ends."),
        sides: z.number().int().min(3).max(12).optional().describe("Solid: corners of the base of a prism or pyramid."),
        labels: z.boolean().optional().describe("Solid: letters at the corners."),
        from: z.union([z.number(), z.string()]).optional().describe("Solid of revolution: start of the x-range."),
        to: z.union([z.number(), z.string()]).optional().describe("Solid of revolution: end of the x-range."),
        axis: z.enum(["x", "y", "z"]).optional().describe("Solid of revolution: the axis it turns around (x or y). Slice: x, y or z = at."),
        of: z.string().optional().describe("Section: the id of the solid (cut) or surface (slice)."),
        points: z.array(z.tuple([z.number(), z.number(), z.number()])).length(3).optional().describe("Plane cut: three points of the plane (replaces equation)."),
        tilt: z.union([z.number().min(0).max(90), z.string()]).optional().describe("Conic section: tilt of the plane in degrees; may use parameters."),
        distance: z.union([z.number(), z.string()]).optional().describe("Conic section: distance of the plane from the apex; may use parameters."),
        plane: z.boolean().optional().describe("Slice, conic section: show the cutting plane."),
        inset: z.boolean().optional().describe("Conic section: show the curve in 2D beside the picture."),
        curve: z.boolean().optional().describe("Solid of revolution: show the generating curve and the axis."),
        color: z.string().optional().describe("Pencil colour as #rrggbb."),
        visible: z.boolean().optional().describe("Show or hide the item."),
        style: ShadingFields.style,
        clean: CleanField,
        tone: ShadingFields.tone,
        angle: ShadingFields.angle,
        domain: DomainInput.nullable().optional(),
      },
    },
    async ({ id, at, ...patch }) => edited(session, session.updateItem(id, { ...patch, ...(at !== undefined ? { at: String(at) } : {}) })),
  );

  server.registerTool(
    "remove_item",
    {
      title: "Remove item",
      description: "Removes an item (function, region, curve, parameter, point, label, tangent, surface, solid, solid of revolution or section) by id. A parameter that expressions still use, a function that a tangent or region names by id, or a solid or surface that a section is of, cannot be removed.",
      inputSchema: { id: z.string() },
      annotations: { destructiveHint: true },
    },
    async ({ id }) => edited(session, session.removeItem(id)),
  );

  server.registerTool(
    "set_scene",
    {
      title: "Set whole scene",
      description:
        "Replaces the whole scene with a scene document (the JSON get_graph returns; defaults may be left out). " +
        'Example: {"view": {"xMin": -5, "xMax": 5, "yMin": -2, "yMax": 6}, "items": [{"id": "f1", "kind": "function", "expr": "x^2"}, ' +
        '{"id": "r1", "kind": "region", "shape": "between", "fId": "f1", "domain": {"min": 0, "max": 2}}]}. ' +
        'Regions: shape "between" with fId and gId (ids of functions) or f and g (expressions), or shape "inequality" with inequality; optional color, style, tone, angle, domain (ends may be expressions such as "a"), visible. ' +
        'Other items: {"kind": "parameter", "id": "a", "name": "a", "value": 2, "min": -5, "max": 5, "step": 0.1}, {"kind": "point", "id": "pt1", "x": "1", "y": "a", "label": "A"}, ' +
        '{"kind": "label", "id": "l1", "x": 1, "y": 2, "text": "hello"}, {"kind": "tangent", "id": "t1", "fId": "f1", "at": "a"} (or "f": "x^2" instead of fId), {"kind": "implicit", "id": "c1", "equation": "x^2 + y^2 = 25"}, {"kind": "parametric", "id": "c2", "x": "cos(t)", "y": "sin(t)", "tMin": "0", "tMax": "2*pi"}, {"kind": "polar", "id": "c3", "r": "1 + cos(theta)"}. Put parameters before the items that use them. ' +
        '3D: {"dimension": "3d", "box": {"xMin": -3, "xMax": 3, "yMin": -3, "yMax": 3, "zMin": -2, "zMax": 2}, "camera": {"azimuth": 30, "elevation": 25, "zoom": 1}, "items": [{"kind": "surface", "id": "s1", "expr": "x^2 - y^2"}]}. ' +
        'Sections: {"kind": "section", "shape": "cut", "id": "sec1", "of": "b1", "equation": "x + y + z = 3"} (or "points": [[1, 0, 0], [0, 1, 0], [0, 0, 1]]), ' +
        '{"kind": "section", "shape": "slice", "id": "sec2", "of": "s1", "axis": "z", "at": "-1, 0, 1"}, {"kind": "section", "shape": "conic", "id": "sec3", "tilt": 30, "distance": 1.5}.',
      inputSchema: { scene: z.record(z.string(), z.unknown()).describe("The scene document.") },
      annotations: { destructiveHint: true, idempotentHint: true },
    },
    async ({ scene }) => edited(session, session.setScene(scene)),
  );

  server.registerTool(
    "get_graph",
    {
      title: "Get graph",
      description: "Returns the scene as JSON and the rendered picture as PNG, so you can check what the student sees.",
      inputSchema: RenderFields,
      annotations: { readOnlyHint: true },
    },
    async ({ look, width, height }) => {
      const scene = session.scene;
      const image = renderScene(scene, { look: look as Look | undefined, width, height });
      const problems = sceneProblems(scene);
      const lines = [
        `Picture: ${image.width} × ${image.height} px, ${image.look} look.`,
        scene.items.length > 0 ? `Items:\n${scene.items.map((i) => `- ${describeItem(i, sceneParams(scene), scene)}`).join("\n")}` : "The graph has no items yet.",
        ...(problems.length > 0 ? [`These items cannot be drawn:\n${problems.map((p) => `- ${p}`).join("\n")}`] : []),
        `Scene:\n${JSON.stringify(scene)}`,
      ];
      return {
        content: [
          { type: "image", data: image.png.toString("base64"), mimeType: "image/png" },
          { type: "text", text: lines.join("\n\n") },
        ],
      };
    },
  );

  server.registerTool(
    "export",
    {
      title: "Export",
      description: "Saves the picture as PNG or the scene as JSON to a file on this computer. The format follows the file extension (.png or .json) unless given.",
      inputSchema: {
        path: z.string().describe("File to write; relative paths are relative to the server's working directory."),
        format: z.enum(["png", "json"]).optional(),
        ...RenderFields,
        scale: z.number().min(0.25).max(4).optional().describe("Pixels per point of the PNG (default 2, sharp when printed or zoomed)."),
      },
    },
    async ({ path, format, look, width, height, scale }) => {
      const file = resolve(path);
      const kind = format ?? (extname(file).toLowerCase() === ".json" ? "json" : extname(file).toLowerCase() === ".png" ? "png" : null);
      if (!kind) return failure([`Cannot tell the format from "${path}": use a .png or .json file, or give format.`]);
      try {
        mkdirSync(dirname(file), { recursive: true });
        if (kind === "json") {
          writeFileSync(file, `${JSON.stringify(session.scene, null, 2)}\n`);
          return text(`Saved the scene to ${file}.`);
        }
        const image = renderScene(session.scene, { look: look as Look | undefined, width, height, scale: scale ?? 2 });
        writeFileSync(file, image.png);
        return text(`Saved a ${image.width} × ${image.height} px picture to ${file}.`);
      } catch (error) {
        return failure([`Could not write ${file}: ${error instanceof Error ? error.message : String(error)}`]);
      }
    },
  );

  return server;
}
