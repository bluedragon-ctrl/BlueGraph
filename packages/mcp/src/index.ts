/**
 * @bluegraph/mcp: the local stdio MCP server. It holds the scene, edits it
 * with the tools Claude calls (in maths coordinates) and renders it headlessly
 * with @napi-rs/canvas. No DOM globals.
 */
export { INSTRUCTIONS, SERVER_NAME, SERVER_VERSION, createServer } from "./server.js";
export { GraphSession, describeItem, itemProblems, sceneProblems, type EditResult, type FunctionInput, type ItemPatch, type RegionInput, type SceneListener, type ViewPatch } from "./session.js";
export { DEFAULT_SIDE, MAX_SIDE, MIN_SIDE, imageSize, imageSize3D, renderScene, type Look, type RenderOptions, type RenderedImage } from "./render.js";
export { claudeDesktopConfigPath, mergeServerConfig, serverEntry, type ServerEntry } from "./mcp-config.js";
export { DEFAULT_PORT, defaultAppDir, startLiveServer, type LiveOptions, type LiveServer } from "./live.js";
