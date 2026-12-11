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
- Keep the clean renderer fast enough for every pointer move. The pencil renderer runs in a Web Worker and only after interaction stops.

## Testing

- vitest for all packages. Maths and geometry get unit tests.
- Visual changes get reference-image tests (pattern from Vanbot's `visual.test.ts`). Update images only for intended changes, and put a screenshot in the PR.
- Before opening a PR: `npm run typecheck`, `npm test`, `npm run build`.

## Commands

Filled in by step 1 (monorepo setup).
