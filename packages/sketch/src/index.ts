import { CORE_PACKAGE } from "@bluegraph/core";

/** Name of this package; a placeholder export until geometry → strokes lands (step 6). */
export const SKETCH_PACKAGE = "@bluegraph/sketch";

/** The workspace packages this one builds on. */
export const SKETCH_DEPENDS_ON: readonly string[] = [CORE_PACKAGE];
