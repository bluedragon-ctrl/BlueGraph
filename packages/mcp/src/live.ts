/**
 * The live view: a small local HTTP server next to the stdio MCP server.
 *
 * - serves the built app (`packages/app/dist`) so the student sees the graph
 *   while Claude works,
 * - `GET /api/scene` returns the scene, `GET /api/events` is a server-sent
 *   events stream that pushes every change,
 * - `PUT /api/scene` takes an edit made in the browser (validated like any
 *   other edit), so Claude sees it in `get_graph`.
 *
 * Browsers send an `x-client-id` header with their edits; the event they cause
 * carries it as `source` so the sender can skip its own echo. Only localhost
 * is served.
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Scene } from "@bluegraph/core";
import type { GraphSession } from "./session.js";

export const DEFAULT_PORT = 5273;
const MAX_BODY = 8 * 1024 * 1024;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

/** Where the built app lives: `BLUEGRAPH_APP_DIR`, or `packages/app/dist` next to this package. */
export function defaultAppDir(): string {
  return process.env.BLUEGRAPH_APP_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../app/dist");
}

export interface LiveOptions {
  /** Folder with the built app; without it only the API is served. */
  appDir?: string;
  /** Port to try first (0 = any free port). If it is taken, a free one is used. */
  port?: number;
}

export interface LiveServer {
  readonly url: string;
  readonly server: Server;
  close(): Promise<void>;
}

/** Starts the live view for `session`. */
export async function startLiveServer(session: GraphSession, options: LiveOptions = {}): Promise<LiveServer> {
  const appDir = options.appDir ?? defaultAppDir();
  const hasApp = existsSync(join(appDir, "index.html"));
  const clients = new Set<ServerResponse>();
  let source: string | null = null;

  const send = (res: ServerResponse, scene: Scene, from: string | null): void => {
    res.write(`data: ${JSON.stringify({ scene, source: from })}\n\n`);
  };
  const unsubscribe = session.subscribe((scene) => {
    for (const res of clients) send(res, scene, source);
  });

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (!res.headersSent) reply(res, 500, { error: error instanceof Error ? error.message : String(error) });
      else res.end();
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!isLocal(req.headers.host)) return reply(res, 403, { error: "Only localhost is served." });
    if (url.pathname === "/api/scene") {
      if (req.method === "GET") return reply(res, 200, { scene: session.scene });
      if (req.method === "PUT") {
        const body = await readJson(req);
        const id = req.headers["x-client-id"];
        source = typeof id === "string" ? id : null;
        const result = (() => {
          try {
            return session.setScene(body);
          } finally {
            source = null;
          }
        })();
        return result.ok ? reply(res, 200, { ok: true }) : reply(res, 422, { ok: false, errors: result.errors });
      }
      return reply(res, 405, { error: "GET or PUT." });
    }
    if (url.pathname === "/api/events" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      send(res, session.scene, null);
      clients.add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
      req.on("close", () => {
        clearInterval(ping);
        clients.delete(res);
      });
      return;
    }
    if (url.pathname.startsWith("/api/")) return reply(res, 404, { error: "Unknown endpoint." });
    if (req.method !== "GET" && req.method !== "HEAD") return reply(res, 405, { error: "GET only." });
    if (!hasApp) return reply(res, 404, { error: `The app is not built (no ${join(appDir, "index.html")}). Run npm run build.` });
    serveFile(appDir, url.pathname, res);
  }

  await listen(server, options.port ?? DEFAULT_PORT);
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://localhost:${port}/`,
    server,
    close: () =>
      new Promise((done) => {
        unsubscribe();
        for (const res of clients) res.end();
        clients.clear();
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}

function listen(server: Server, port: number): Promise<void> {
  const tryPort = (p: number): Promise<void> =>
    new Promise((ok, fail) => {
      const onError = (error: NodeJS.ErrnoException): void => {
        if (error.code === "EADDRINUSE" && p !== 0) tryPort(0).then(ok, fail);
        else fail(error);
      };
      server.once("error", onError);
      server.listen(p, "127.0.0.1", () => {
        server.off("error", onError);
        ok();
      });
    });
  return tryPort(port);
}

function isLocal(host: string | undefined): boolean {
  return host === undefined || /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": TYPES[".json"]!, "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error("The scene is too large.");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("The body is not valid JSON.");
  }
}

function serveFile(root: string, pathname: string, res: ServerResponse): void {
  let rel: string;
  try {
    rel = normalize(decodeURIComponent(pathname));
  } catch {
    return reply(res, 400, { error: "Bad path." });
  }
  let file = resolve(root, `.${sep}${rel}`);
  if (file !== root && !file.startsWith(root + sep)) return reply(res, 403, { error: "Outside the app folder." });
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) return reply(res, 404, { error: "Not found." });
  res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}
