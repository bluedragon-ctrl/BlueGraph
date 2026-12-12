# CLAUDE.md

BlueGraph: a browser app where school students draw 2D and 3D function graphs
that look like coloured pencil on paper. Claude controls it through a local
MCP server.

**Read `docs/PLAN.md` first.** It holds the decisions, the architecture and the
numbered steps. Work on one step per branch and PR, and tick its box in the
same PR.

## Rules

- UI text and code comments in English. Expressions use English notation (decimal point, `tan`, `ln`).
- `packages/core`, `packages/pencil`, `packages/sketch` and `packages/mcp` must not use DOM globals: they run in Node too. Canvas access goes through the structural types in `packages/pencil` (`CanvasLike`, `Context2DLike`, `CanvasFactory`).
- The scene document (zod schema in `packages/core`) is the single source of truth. The UI and the MCP tools both edit it; renderers only read it.
- Claude never draws strokes: MCP tools work in maths coordinates.
- Rendering is deterministic: all randomness (wobble, hatching, pencil grain) is seeded from the scene and the item id.
- `packages/pencil` is a copy of Vanbot's `packages/paint` (see its `ORIGIN.md`). Changes to it are allowed; note larger ones in `ORIGIN.md`.
- Keep the clean renderer and the lite pencil painter (`sketchScene` + `paintLite`) fast enough for every pointer move. The pencil renderer runs in a Web Worker and only after interaction stops.

## Testing

- vitest for all packages. Maths and geometry get unit tests.
- Visual changes get reference-image tests (pattern from Vanbot's `visual.test.ts`). Update images only for intended changes, and put a screenshot in the PR.
- Before opening a PR: `npm run typecheck`, `npm test`, `npm run build`.

## Commands

Node >= 20, npm workspaces. Run from the repo root:

- `npm ci` – install exactly what `package-lock.json` says.
- `npm run dev` – Vite dev server for `packages/app` (http://localhost:5173).
- `npm run typecheck` – `tsc` in every package (tests included).
- `npm test` – vitest in every package.
- `npm run build` – builds core, pencil, sketch, mcp (to `dist/`) and the app, in that order.
- One package: `npm test -w @bluegraph/core` (same for `typecheck`, `build`).
- `npm run build:mcp` – builds what the MCP server needs; `npm run smoke -w @bluegraph/mcp` then runs it over stdio.
- `npm run mcp-config` – prints (or with `-- --write` adds) the Claude Desktop entry.

Workspace packages resolve each other's TypeScript sources through the `source`
export condition (tsconfig `customConditions`, vitest and Vite configs), so
tests, typecheck and dev need no build first. `tsconfig.build.json` turns the
condition off, so builds use the other packages' `dist/` declarations.

npm 10.9 (bundled with Node 22) crashes resolving vitest 4's peer
dependencies (`Cannot read properties of null (reading 'edgesOut')`). When
adding or changing dependencies, use npm 11: `npx npm@11 install ...`.
`npm ci` with npm 10 works fine from the lockfile.
