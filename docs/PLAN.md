# BlueGraph – plan

BlueGraph is a browser app for school students (elementary and high school) to
draw graphs of functions in 2D and 3D, with shading. Everything is drawn so it
looks like **coloured pencil on paper**. Claude can control it through a
**local MCP server**.

This file is the source of truth for the roadmap. Each step below is meant to
be one Claude Code session and one pull request. Tick the box in the same PR
that finishes the step.

## Decisions

| Topic | Decision |
|---|---|
| UI language | English. Expressions use English notation: decimal point (`2.5`), `tan`, `cot`, `ln` (natural), `log` (base 10; `log(x, b)` for base b), `sqrt`, `abs`, `^`, implicit multiplication (`2x`). Radians. |
| Claude control | Local MCP server over stdio (Claude Desktop / Claude Code), like Vanbot. The browser shows the graph live while Claude works. No hosting, no API key. |
| Main users | Students exploring live: sliders, zoom, pan, orbit, "being drawn" animation come before print or export features. |
| 2D | Functions `y = f(x)`, shaded regions, points, labels, tangents, parameters; later implicit, parametric and polar curves. |
| 3D | Surfaces `z = f(x, y)`; basic solids (cube, cuboid, prism, pyramid, cylinder, cone, sphere); solids of revolution; sections: plane cuts of solids, surface slices (traces, contour lines), conic sections. |
| 2D or 3D | A scene is either 2D or 3D (`dimension`): 2D items (functions, regions, curves, points, labels, tangents) only in 2D scenes, 3D items (surfaces, solids, solids of revolution, sections) only in 3D ones; parameters in both. The app's 2D / 3D switch replaces the scene and remembers the last scene of each dimension. |
| Sections | A `section` item is a plane cut, a slice or a conic section. A cut or a slice names what it is of by item id (`of`: a solid or solid of revolution, or a surface), as 2D tangents and regions may name their functions (`fId`, `gId`): the section follows the solid or surface when it changes. An item that a section is of cannot be removed while the section is there (MCP). A conic section is its own double cone. A cut leaves the solid whole and shows the section through it, as if the solid were glass (school stereometry): shaded, its outline dashed on the faces at the back. |
| 3D view | A 3D scene shows `box` (x, y and z ranges), always drawn as a cube, through `camera`: azimuth (degrees around the z-axis), elevation (degrees above the xy-plane) and zoom. Parallel projection, as in school; default azimuth 30°, elevation 25° (x towards the viewer on the lower left, y to the right, z up). Surfaces are cut off at the top and bottom of the box. |
| 3D clean preview | Our own Canvas 2D renderer in `packages/sketch` instead of three.js: lit, meshed patches painted back to front, the box with a grid on its back walls, numbers in the stroke font. It runs in Node too, so the MCP server and reference-image tests can show 3D, and it needs no WebGL. Step 13 adds the depth buffer for the pencil look (`sketch3d.ts`). Solids are painted whole at their mean depth; a surface patch that meets a solid is placed by the solid's front on the screen instead (a small depth grid per solid), and split where it goes into the solid. A solid of revolution need not be convex, so its front faces are painted back to front and its lines are split by the depth of its own front. |
| Pencils | Graphite for axes, ticks and grid; coloured pencils for graphs and shading. |
| Paper | Plain paper (fine grain) and squared school notebook paper (faint 5 mm squares). |
| Neatness | A slider from ruler-precise to loose sketch (hand wobble, overshoot, small gaps). |
| Shading | Hatching, cross-hatching (tone = number of layers and density), smudged tone. |
| Regions | A region item is either "between" two graphs `f` and `g` (whichever is on top; `g` defaults to 0, so "the area under f") or an inequality in y (`y > 2x + 1`, `x^2 < y <= x + 2`); both can be limited to an x-range, whose ends may be expressions in the parameters ("from 0 to a"; so may a function's domain). Each graph of a "between" region is either an expression text (`f`, `g`) or a function item named by id (`fId`, `gId`): then the region follows the function and stays inside its domain. Giving one drops the other. A tangent names its graph the same way (`fId` or `f`), at x = `at`, an expression that may use parameters. A function that a region or tangent names cannot be removed while they are there (MCP); in the app they show an error until another graph is picked. An inequality draws its boundary: dashed where strict, solid otherwise. Hatching is laid out on the page (45° by default) and anchored to the origin, so it moves with the graph. |
| Clean ↔ pencil | "Pencil" or "Clean" is a viewing choice of the browser, not part of the scene. In the pencil look the lite pencil drawing (the same strokes as plain canvas paths, a few milliseconds) shows while the scene changes; the full pencil picture is painted in a Web Worker after 250 ms without changes (and with no finger or button down) and fades in over it. On squared paper the axes lie on printed lines. |
| View range | The 2D canvas shows exactly `scene.view` (x and y scales may differ). The app makes the scales equal when it first shows a scene and on "Reset view" / "Equal scale"; resizing keeps the scale and reveals more or less of the plane. |
| Undo and the live view | One shared history: each edit Claude makes through the MCP server is one undo step, in order with the student's own, and an undo is sent to the server like any other edit, so Claude sees it. |
| Autosave and the live view | The browser keeps the graph over a reload. When the app connects (again) to the MCP server, the server's graph is shown if it has items, and Undo brings the saved one back; if it is empty (a new Claude session), the student's graph stays and is sent to the server. While connected, Claude may clear the graph as usual. |
| Painting engine | Copy Vanbot's `packages/paint` into `packages/pencil`, noting the source commit (`bluedragon-ctrl/vanbot@5bfa49874e716e32a34ef820bf4c972a1403d901`). Free to tune it for graphs. |

## Architecture

```
scene (JSON, zod schema)   ← edited by the UI and by the MCP tools
   │  core: parse expressions (mathjs), adaptive sampling, breaks and domain gaps,
   │        regions, intersections, zeros, extrema; 3D meshes and plane sections
   ▼
geometry (polylines and polygons in world coordinates; 3D: mesh + camera)
   │  sketch: projection, visible lines / hidden lines, hand wobble (neatness),
   │          ruler-straight axes, hatch generation clipped to polygons, tone → hatching
   ▼
strokes ──► LITE painter: the strokes as plain canvas paths, on the main thread;
        │   shown in the pencil look while dragging or orbiting
        └─► PENCIL renderer: packages/pencil in a Web Worker (OffscreenCanvas);
            shown when interaction stops; optional "being drawn" animation
(the CLEAN renderer draws the geometry directly, as a fast vector canvas: the clean look)
```

Main rule: **Claude never draws strokes.** It edits the scene in maths
coordinates. Rendering is deterministic (seeded), so the same scene always
gives the same picture, in the browser and in Node.

### Packages (npm workspaces, TypeScript, Vite, vitest)

| Package | Role | DOM? |
|---|---|---|
| `packages/core` | Scene schema, expression parsing and evaluation, sampling, analysis, 3D geometry and sections. | No |
| `packages/pencil` | Copy of `@vanbot/paint` (stamping brush engine, pencil medium, papers). | No |
| `packages/sketch` | Geometry → strokes: wobble, hatching, cross-hatching, smudge, 3D tone → hatching. | No |
| `packages/app` | Browser UI (Vite, vanilla TypeScript unless a step says otherwise). | Yes |
| `packages/mcp` | stdio MCP server: holds the scene, renders headlessly with `@napi-rs/canvas`, returns PNG + JSON, serves the live view. | No |

### MCP tools (draft)

- `new_graph` – clear; set 2D or 3D, ranges, paper, neatness.
- `set_view` – ranges, grid, axes, paper, neatness, camera (3D).
- `add_function`, `add_region` (under a curve, between curves, inequality; shading style), `add_point`, `add_label`, `add_tangent`, `add_parameter` (slider).
- `add_surface`, `add_solid`, `add_revolution`, `add_section` (plane cut, surface slice, conic section).
- `update_item`, `remove_item`, `set_scene` (whole scene at once).
- `get_graph` – scene JSON and the rendered PNG, so Claude sees the result.
- `analyze` – zeros, extrema, intersections, so Claude can explain them.
- `export` – PNG / scene JSON to a file.

Step 10 adds `add_parameter`, `add_point`, `add_label`, `add_tangent` and `analyze`; step 12 adds `add_surface`, step 14 `add_solid` and the `dimension`, box and camera settings of `new_graph` and `set_view`, step 15 `add_revolution`, step 16 `add_section`. Step 8 implements `new_graph`, `set_view`, `add_function`, `add_region`,
`update_item`, `remove_item`, `set_scene`, `get_graph` and `export`; the other
tools come with the items they add (steps 10–16). Edits are checked before they
are kept: a rejected edit changes nothing and explains why, so Claude can
correct itself. `get_graph` renders the pencil look by default, sized so both
axes have the same scale.

### Known risks

1. **Pencil rendering speed.** Measured: ~130 ms for 30 pencil strokes (warm, Node). A hatched region or a 3D surface needs hundreds to thousands of strokes. Mitigation: lite pencil painter while interacting (step 16a: 25–100× faster than the brush engine, 1–30 ms), pencil in a worker after a short pause, cache per item, maybe a cheaper dedicated hatch-line renderer.
2. **Curves look too perfect.** The pencil engine draws exact paths; the sketch layer adds low-frequency wobble and overshoot driven by the neatness slider.
3. **Hatching must stay inside regions.** Clip hatch lines to polygons (even-odd) before turning them into strokes; keep the engine's tapered ends.
4. **Maths edge cases.** Breaks (`1/x`, `tan x`), domain gaps (`sqrt x`, `ln x`), very steep curves, friendly error messages.
5. **3D in pencil.** Software depth buffer for visible-line extraction and tone; hidden solid edges drawn dashed (school convention).

## Working with Claude Code

- Start a session with: *"Implement step N of docs/PLAN.md."*
- One step = one branch = one PR. CI (typecheck, tests, build) must be green.
- Visual changes: add or update reference images (pattern from Vanbot's `visual.test.ts`) and put a screenshot in the PR description.
- Tick the step's box in this file within the PR. If a decision changes, update the Decisions table.

## Steps

### Foundation

- [x] **0. Plan and context** – this file, `CLAUDE.md`, README.
- [x] **1. Monorepo setup** – npm workspaces, `tsconfig.base.json`, vitest, empty Vite app in `packages/app`, GitHub Actions CI (typecheck, test, build).
- [x] **1a. GitHub Pages** – `.github/workflows/pages.yml` publishes the app (without the MCP server) to https://bluedragon-ctrl.github.io/BlueGraph/ on every push to `main`; `npm run build:pages` builds it with the `/BlueGraph/` base path.
  *Done when:* `npm test` and `npm run build` pass locally and in CI.
- [x] **2. Pencil engine** – copy Vanbot `packages/paint` to `packages/pencil` (`@bluegraph/pencil`) with its tests and reference images; add `ORIGIN.md` with the source commit.
  *Done when:* its tests, visual tests included, pass in CI.

### 2D graphs

- [x] **3. Core maths** – scene schema (zod), mathjs-based parsing with friendly errors, adaptive sampling with break and domain-gap detection, world ↔ screen transform.
  *Done when:* unit tests cover `x^2`, `1/x`, `tan(x)`, `sqrt(x)`, `ln(x)`, `sin(50x)`, invalid input.
- [x] **4. Clean 2D renderer** – axes, ticks, numbers, grid, functions on a canvas; the app shows a fixed example scene.
  *Done when:* reference image test and a screenshot.
- [x] **5. App UI v1** – function list (add, edit, remove, colour, show/hide), view ranges, pan and zoom (mouse and touch), inline expression errors.
  *Done when:* works on desktop and phone; UI tests for the function list.
- [x] **6. Pencil look** – `packages/sketch`: geometry → strokes; ruler-straight axes, hand-drawn curves, neatness slider, coloured pencils, plain and squared notebook paper; pencil rendering in a Web Worker; clean ↔ pencil switch (auto-switch after interaction); PNG export.
  *Done when:* pencil reference images at three neatness levels; no stutter while dragging.
- [x] **7. 2D shading** – regions under a curve, between two curves, and inequalities (`y > 2x + 1`); hatching, cross-hatching, smudged tone; polygon clipping.
  *Done when:* reference image per shading style.

### Claude control

- [x] **8. MCP server** – `packages/mcp`: headless render with `@napi-rs/canvas`, scene tools from the list above, `get_graph` returns PNG; `.mcp.json` for Claude Code; `npm run mcp-config` for Claude Desktop; smoke test.
  *Done when:* in Claude Code, "shade the area between x^2 and x+2" produces a correct picture.
- [x] **9. Live view** – the MCP server serves the app and pushes scene changes (SSE or WebSocket); edits made in the browser go back to the server so Claude sees them in `get_graph`.
  The connection is optional: without a server (e.g. the GitHub Pages copy) the app keeps working on its own.
  *Done when:* the browser updates while Claude works, and Claude sees the user's edits.

### Teaching features

- [x] **10. Parameters and annotations** – sliders for parameters (`a·x^2 + b`), play/animate a parameter, points, labels (handwritten font), tangent at a point, `analyze` (zeros, extrema, intersections) in UI and MCP; "being drawn" animation.
  Done as: `parameter` items (one-letter names, usable in every expression; slider with play in the app), `point`, `label` and `tangent` items, `analyze` (`packages/core/src/analysis.ts`, "Analyze graphs" panel, MCP tool), a letters-and-signs stroke font for labels, and "Watch it being drawn" (the worker sends the picture as it is painted).
- [x] **11. More curve types** – implicit (`x^2 + y^2 = 25`, marching squares), parametric, polar.
  Done as: `implicit`, `parametric` and `polar` items (`packages/core/src/curves.ts`), lists in the app, MCP tools `add_implicit`, `add_parametric`, `add_polar`. Parametric and polar ranges are expressions (`2*pi`); polar uses the variable `theta`.

### 3D

- [x] **12. 3D foundation** – 3D scene model (camera, axes, box), clean three.js preview with orbit (mouse and touch), surfaces `z = f(x, y)`.
  Done as: `dimension`, `box`, `camera` and `surface` items in the scene (`packages/core/src/space.ts`: projection, orbit and zoom, surface sampling cut to the box, smooth rims where a surface stops being defined); a Canvas 2D clean renderer (`packages/sketch/src/clean/render3d.ts`) instead of three.js (see Decisions); in the app a 2D / 3D switch, a surface list, box ranges and "Reset camera", drag to turn, wheel or pinch to zoom; MCP `add_surface` and 3D settings of `new_graph` / `set_view`.
- [x] **13. 3D pencil pipeline** – software depth buffer; visible mesh lines; lighting → tone → hatching / cross-hatching in screen space; smudged tone option; pencil after orbit stops.
  Done as: `packages/sketch/src/pencil/sketch3d.ts`. Lit patches (normals averaged at shared corners) go into a depth buffer at one pixel per CSS pixel that also holds tone and item; box edges, wall grid and contour lines are drawn free-hand or along a ruler only where the buffer does not hide them. A surface's `style` (`hatch`, `crosshatch` = default, `smudge`) decides the tone: darker places get more layers of page-anchored hatching, or stronger soft strokes. The clean renderer's box layout (`boxLayout` in `render3d.ts`) is shared by both looks. The app and `get_graph` show 3D in pencil after interaction stops, as in 2D; MCP `add_surface` and `update_item` take `style`. Hidden lines of the box are left out; solids draw theirs dashed (step 14).
- [x] **14. Basic solids** – cube, cuboid, prism, pyramid, cylinder, cone, sphere; outlines and silhouettes in pencil, hidden edges dashed; labels for vertices.
  Done as: a `solid` item (`SolidItemSchema`; `shape`, the middle of the base `x, y, z`, the sizes of its shape, `labels`, `color`, `style`). `packages/core/src/solids.ts` builds its mesh in maths coordinates (faces counter-clockwise from outside, exact normals on round faces, `creases` = edges and rims) and, for the round ones, the silhouette for a given view direction (two lines for a cylinder, two from the apex for a cone, a great circle for a sphere; analytic, so it does not depend on the tessellation). `clean/solids3d.ts` is the part both looks share (faces with tone per corner, edge runs, corner letters, `dashPolyline`). The clean renderer fills the faces that turn towards the viewer and draws visible edges solid and hidden ones dashed. The pencil look puts the faces into the depth buffer as items of their own (hatched like surfaces) and splits each edge by the buffer into seen parts (ruler-straight or free-hand) and hidden parts (cut into short free-hand dashes); a silhouette ignores its own item in the buffer, since the pixels just inside it are nearer than it is. Corners are lettered A, B, C … bottom first (S for an apex) in the stroke font; every further lettered solid gets primes (A', B' …, then A'' …). `viewSolids` places the letters of the whole scene: beside the corner, turned round it where that would cover another letter, a tick number, a corner or a solid, and a corner hidden behind another solid gets none. MCP `add_solid`; `update_item` takes the solid fields; the app has a solid list (shape, sizes, base position, letters). Like surfaces, solids are cut at the walls of the box (`clipSolidMesh`: faces and edges cut wall by wall, the cut closed by a flat cap whose outline is an edge; letters only at corners inside). The box is drawn as a cube, so solids only keep their proportions when the three axis ranges are equal (the MCP instructions say so).
- [x] **15. Solids of revolution** – rotate `y = f(x)` on `[a, b]` around the x or y axis; show the generating curve.
  Done as: a `revolution` item (`RevolutionItemSchema`; `expr` = f, `from` and `to` as expressions, `axis` x or y, `curve`, `color`, `style`). What turns is the region between the graph and the x-axis, so around the x-axis it is discs (π∫f²) and around the y-axis shells (2π∫|x|·|f|; the range must stay on one side of x = 0). `packages/core/src/revolution.ts` builds the profile, a closed polygon in (r, h) (h along the axis, r the distance from it; outward normals found by testing the inside, so a profile that crosses itself where f changes sign still faces outwards), turns it into a mesh like those of step 14 (a ring of vertices per profile point, one vertex on the axis, rims where the profile has a corner, exact smooth normals elsewhere), finds the outline for a view direction analytically per profile point (bisecting where the two branches meet, e.g. at the tip of a paraboloid), and works out the volume (Simpson). The generating curve is drawn where it is, `(x, f(x), 0)` in the xy-plane (on the surface), in graphite, with the axis dash-dot; parts the solid hides are dashed. Such a solid need not be convex: `clipSolidMesh` takes an inside test for it and traces the caps on the box's walls by marching squares; the clean look paints its front faces back to front and splits its rims, outline, curve and axis by the depth of its own front (`splitByDepth`, on a 2 px grid to stay fast while orbiting); the pencil look uses the depth buffer for all of them. MCP `add_revolution` (the result tells the volume); `update_item` takes `from`, `to`, `axis`, `curve`; the app has a list of solids of revolution with the volume.
- [x] **16. Sections** – plane cuts of solids (plane through three points or given by an equation; the section polygon is shaded); surface slices (traces at fixed x / y, contour lines at fixed z); conic sections (cone + plane → circle, ellipse, parabola, hyperbola, with the 2D curve shown beside it).
  Done as: a `section` item (`SectionItemSchema`) with `shape` `cut`, `slice` or `conic` (see Decisions). `packages/core/src/sections.ts`: the plane of a cut from an equation linear in x, y and z (checked numerically; parameters allowed) or from three points (`planeEquation` writes it back as a student would, e.g. `x - 2y = 1`); `planeSection` crosses the plane with every face of the solid's mesh (cut to the box, caps included) and joins the crossings into closed loops (a ring gives two, filled even–odd), with the area (for round solids and solids of revolution measured on the exact surface, `exactSectionArea`, not on the 48-sided mesh) and, for cubes, cuboids, prisms and pyramids, the polygon's name; `sliceCurves` gives traces at x = c or y = c (sampled, cut to the box) and contour lines at z = c (marching squares), for a list of values (`at`: `-2, 0, 2`); `conicGeometry` cuts a double cone (upright axis, apex at x, y, z, `height` and `radius` per half) by a plane tilted `tilt`° from the horizontal at `distance` from the apex, solving w² = g(s) in the plane's coordinates (so the curve is exact, ends on the cone's rims, and is ready for 2D), and `conicType` names it (circle, ellipse, parabola, hyperbola; point, line, two lines through the apex); `conicTilt` gives the tilt for each curve. A tilt within 0.05° of the parabola's counts as it and is drawn exactly (`conicPlaneTilt`); a tilt chosen for a curve (`conicCurve`) follows the cone when its height or radius changes. The double cone is a solid of revolution around a z-axis frame (its mesh, outline and inside test reused from step 15), drawn neutral grey so the section in its colour stands out. `clean/sections3d.ts` is shared by both looks: sections on the screen, the cutting planes (`planeInBox`), and the conic's 2D figure (inset) in the corner of the picture that covers least of the box. Clean look: a cut or conic is drawn in its solid's layer right after it (translucent fill, outline split by the solid's front: firm, or dashed behind), cutting planes are small translucent patches sorted with the surfaces and solids, slice curves are split by the depth of everything in the scene. Pencil look: the section is hatched (across the solid's hatching) wherever nothing but its own solid is in front, planes are ruled outlines where seen, lines free-hand with hidden parts dashed. MCP `add_section` (`type` cut / slice / conic, `curve` picks a conic's tilt; the result names the polygon and its area, or the conic and why); `update_item` takes the section fields (giving a cut `points` drops its `equation` and back). The app has lists of plane cuts (solid, plane by equation or through three points, switching keeps the plane; shape and area), slices (surface, x / y / z =, values, planes) and conic sections (curve, tilt, distance, cone size and apex, plane, 2D curve).

### Polish

- [x] **16a. Pencil while interacting** – in the pencil look, dragging, zooming, turning a 3D graph and moving sliders show a cheap pencil drawing instead of the clean one, so the look does not jump between styles.
  Done as: `paintLite` / `renderLite` (`packages/sketch/src/pencil/lite.ts`) paint the `PencilDrawing` of `sketchScene` (the same seeded strokes the brush engine paints) as plain canvas paths: fainter and a little narrower than nominal (the engine lays down less graphite than a solid path), smudged tone clipped to its region, and a seeded grain tile on top. The graph canvas uses it in the pencil look (`graph.ts`); the full picture still comes from the worker once things are quiet and fades in over it without the lines moving. Measured (800×600, Node): strokes 3–23 ms + lite paint 1–7 ms, against 350–3000 ms for the brush engine; in the browser 1–15 ms per frame. Reference images `lite-*.png`.
- [ ] **17. Polish** – handwritten labels everywhere, keyboard shortcuts, save/load scene JSON, SVG export, performance pass, user guide in README.

### Simpler UI

From a review of the app's UI: every item shows all its fields all the time, so
the panel is long, and some wording and controls are unclear.

- [x] **18. Phone keypad** – the keypad must not cover the field being typed in.
  Done as: on small screens the keypad shows one row (brackets, `|`, `^`, `x²`, `÷`, `√`, `π`) and a "⋯" key for the rest; `keypad.ts` scrolls the panel when the keypad covers the focused field, also after the panel is resized; `interactive-widget=resizes-content` lets the phone's own keyboard shrink the page where the browser supports it.
- [x] **19. Clear wording, nothing cut off** – one word per thing: "Slider" (not parameter), "+ Add", "Area between", "custom tilt", "Darkness", "Label corners", "Slice of a surface", "Cut through a solid", "Examples…"; an example for every entry of the "+ Add" menu; long expressions such as a cut's plane and the `arcsin`, `arccos` and `arctan` keys fit.
  *Done when:* no text is cut off in the teaching graphs at 1280 px and on a phone.
  Done as: only the app's texts changed; the scene and the MCP tools still say `parameter` and `tone`. Every entry of the "+ Add" menu must have an example (`add.example` in `item-list.ts`). Ten teaching graphs lost text on a desktop, not only the cube: the side panel is now 360 px wide (was 320) and expressions are 14 px with a mouse (16 px on touch screens, where iOS would zoom otherwise); a slice's values wrap under its axis; keypad keys are never narrower than their names; phones under 390 px give expressions a little more room. Checked by measuring every teaching graph at 1280 × 800, 390 px and 360 px.
- [x] **20. Undo and autosave** – undo/redo (buttons and shortcuts; one drag or one sweep of a slider is one step); the graph survives a reload; an "Undo" message after removing an item or loading a teaching graph. Settle how undo works with edits from the live view.
  *Done when:* a removed item and a replaced graph come back with one click, and a reload keeps the graph.
  Done as: the history is in `store.ts`. Quick changes (within a second) to the same field are one step, a drag is one step however long it takes, and so is one run of a playing slider; moving the graph counts as a step. `history-controls.ts` has the buttons beside 2D / 3D and Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y (⌘ on a Mac). `undo-notice.ts` shows the message over the graph for 10 seconds; it stays while the graph is only moved, and its button then takes that back too. `autosave.ts` keeps the last 2D and 3D graph in `localStorage`; the history itself is not kept.
- [x] **21. Folding rows** – an item is one line with a summary ("Shading: sine to x-axis, 0 ≤ x ≤ 3.142"), and only the selected one shows its fields; new items open by themselves; errors and results stay visible when folded; function rows stay as they are. One coloured dot shows or hides the item, the colour picker is in the open row. Fields grouped by meaning (a conic: plane, cone, apex), "x from … to …" on one line.
  *Done when:* the start scene of today fits an 800 px high window without scrolling.
  Done as: `item-list.ts` builds the line, `summaries.ts` writes the summary, and `open-row.ts` holds which row is open: one for all lists, sliders included, and not part of the scene (no undo step, not sent to the MCP server). Surfaces and equations stay as they are too, like functions: their one expression always shows, and the row opens (colour, a surface's style) when it gets the focus. A slider keeps its line and folds only its range, behind a "⌄" button. Only what the student adds with "+ Add" or "+ Add slider" opens by itself; items from undo, redo, "Mark" or Claude stay folded and leave the open row alone, and another graph starts folded. Error and result lines are outside the fields, so they show in folded rows; a number that was not accepted now says why. Long summaries wrap instead of being cut off. The keypad waits for the pointer to be released before it hides, because the panel moved and the click was lost. The start scene needs about 770 px. Checked by measuring the start scenes and all examples, folded and with each row open, at 1280 × 800, 390 px and 360 px.
- [x] **22. One add button, one place for the look** – a single "+ Add" at the top, sliders included; a small toolbar on the graph (Reset view, Pencil / Clean, Watch it being drawn, Save PNG); Settings has paper, grid, neatness and speeds; View has only the ranges and equal scale.
  Done as: "+ Add" is beside "Examples…" above the lists; 2D and 3D have a menu each (`add-menu.ts`), and sliders are the last entry of both. The error lines keep their own "+ Add slider k". `graph-toolbar.ts` is the toolbar, at the bottom left of the graph: at the top it covered the name of the y-axis, and a conic section's 2D figure prefers the top corners. "Reset view" puts the camera back in 3D. Where the graph is narrower than 640 px the toolbar shows icons, except for Pencil / Clean. "Watch it being drawn" is its last button, so the others stay in place when the clean look hides it. The "Undo" message is above the toolbar. The grid switch is in Settings in both looks; paper, neatness and drawing speed only in the pencil look. Known limit: on a phone 360 × 700 px the toolbar covers the name of the y-axis of a 3D box until the box is turned.
- [x] **23. Shorter analysis, calmer start** – "Analyze graphs" folds by function and by pair with a count ("sine and hyperbola: 10 points"); the app starts with one parabola and a slider; an empty graph says "Type a function, or pick an example".
  Done as: `analysis-panel.ts` lists a folded group for each function and each pair, by name; a group that is alone opens by itself, and an open one stays open while a slider moves. What falls on one point is one line ("zero, minimum, y-intercept (0, 0)"), so the count is of points; where the search stops at its limit of 40 it says "or more". The MCP `analyze` tool is unchanged. The start scene is `a*x^2` with a slider a from -3 to 3; a graph saved in the browser still comes first. `start-hint.ts` is the message on an empty graph (sliders alone count as empty): "Type a function" adds a function and puts the cursor in it (3D: "Type a surface"), "pick an example" opens the examples.
