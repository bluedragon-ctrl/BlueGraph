# Origin

`@bluegraph/pencil` is a copy of `@vanbot/paint`, the brush and paper engine of
Vanbot.

- **Source:** https://github.com/bluedragon-ctrl/vanbot, directory `packages/paint`
- **Commit:** `5bfa49874e716e32a34ef820bf4c972a1403d901` (2026-12-10)
- **Copied:** 2026-12-11
- **Licence:** MIT, like Vanbot and BlueGraph (see the `LICENSE` file at the
  root of both repositories). The MIT notice of the original applies to this
  copy as well.

The engine's behaviour, media and papers are unchanged from that commit; the
reference images in `src/__fixtures__/visual/` are Vanbot's, byte for byte.
The pencil look of step 6 uses the engine as it is: the tuning for graphs
(stroke widths, opacities, hand wobble, a weaker paper relief in the finishing
pass) lives in `@bluegraph/sketch`.

## Changes since copy

Step 2 (initial copy) – only renames and configuration:

- Package renamed `@vanbot/paint` → `@bluegraph/pencil` (`package.json`, the
  header comment of `src/index.ts`, the update command in the comment of
  `src/visual.test.ts`).
- `src/compact.test.ts` read example stroke files from Vanbot's repo root
  (`examples/sonnet-tests/`). Those 7 JSON files are copied into
  `src/__fixtures__/stroke-examples/` and the test reads them from there.
- Workspace conventions of BlueGraph:
  - `tsconfig.json` is the typecheck config (no emit) and includes the tests,
    with Node types for them; `tsconfig.build.json` emits `dist/`, excludes the
    tests, drops Node types and turns off the `source` export condition.
  - `vitest.config.ts` added, resolving workspace packages through the
    `source` condition (as in the other BlueGraph packages).
  - `@types/node` added as a dev dependency (the tests use `node:fs`,
    `node:path`, `node:crypto`).

Step 4 (clean renderer):

- `src/canvas-types.ts`: added `VectorContext2DLike` (`Context2DLike` plus
  path and stroke methods) for the clean vector renderer in `@bluegraph/sketch`.

Step 16 (sections):

- `src/canvas-types.ts`: `VectorContext2DLike.fill` takes an optional fill
  rule (`"evenodd"` for sections with holes).
