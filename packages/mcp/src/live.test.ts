import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startLiveServer, type LiveServer } from "./live.js";
import { GraphSession } from "./session.js";

let live: LiveServer | undefined;
afterEach(async () => {
  await live?.close();
  live = undefined;
});

function appDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "bluegraph-app-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>app</title>");
  return dir;
}

describe("live view server", () => {
  it("serves the app and the scene, and refuses paths outside the app", async () => {
    const session = new GraphSession();
    session.addFunction({ expr: "x^2" });
    live = await startLiveServer(session, { appDir: appDir(), port: 0 });
    const page = await fetch(live.url);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toContain("<title>app</title>");
    const scene = (await (await fetch(`${live.url}api/scene`)).json()) as { scene: { items: unknown[] } };
    expect(scene.scene.items).toHaveLength(1);
    expect((await fetch(`${live.url}..%2F..%2Fetc%2Fpasswd`)).status).toBeGreaterThanOrEqual(403);
    expect((await fetch(`${live.url}missing.js`)).status).toBe(404);
  });

  it("takes browser edits, rejects bad ones, and pushes changes to other browsers", async () => {
    const session = new GraphSession();
    live = await startLiveServer(session, { appDir: appDir(), port: 0 });
    const events = await fetch(`${live.url}api/events`);
    const reader = events.body!.getReader();
    const next = async (): Promise<{ scene: { items: unknown[] }; source: string | null }> => {
      const { value } = await reader.read();
      return JSON.parse(new TextDecoder().decode(value).replace(/^data: /, ""));
    };
    expect((await next()).scene.items).toHaveLength(0);

    session.addFunction({ expr: "sin(x)" });
    expect((await next()).scene.items).toHaveLength(1);

    const edited = { ...session.scene, items: [] };
    const put = await fetch(`${live.url}api/scene`, { method: "PUT", headers: { "x-client-id": "abc" }, body: JSON.stringify(edited) });
    expect(put.status).toBe(200);
    const pushed = await next();
    expect(pushed.source).toBe("abc");
    expect(session.scene.items).toHaveLength(0);

    const bad = await fetch(`${live.url}api/scene`, { method: "PUT", body: JSON.stringify({ view: { xMin: "left" } }) });
    expect(bad.status).toBe(422);
    expect(session.scene.items).toHaveLength(0);
    await reader.cancel();
  });

  it("falls back to a free port when the wanted one is taken", async () => {
    const first = await startLiveServer(new GraphSession(), { appDir: appDir(), port: 0 });
    const port = Number(new URL(first.url).port);
    live = await startLiveServer(new GraphSession(), { appDir: appDir(), port });
    expect(new URL(live.url).port).not.toBe(String(port));
    await first.close();
  });
});
