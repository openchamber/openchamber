import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const read = (app: App, id: string) => app.accessibility(`id:${id}`)?.name;

async function openApp() {
  const app = await open("./useComposerQueueActions-app.tsx", { platform: "macos" });
  await app.waitUntil(() => read(app, "session") === "ses_a");
  return app;
}

async function press(app: App, id: string, finished?: number) {
  await app.press(`id:${id}`);
  if (finished !== undefined) await app.waitUntil(() => read(app, "finished") === String(finished));
}

describe("queueing while picked files are still read", () => {
  test("an outage neither waits for an attachment nor admits a queued message", async () => {
    const app = await openApp();
    await press(app, "outage-on");
    await press(app, "queue", 1);
    expect(read(app, "waits")).toBe("0");
    expect(read(app, "queued")).toBe("none");
    await press(app, "outage-off");
    expect(read(app, "queued")).toBe("none");
    await press(app, "queue", 2);
    expect(read(app, "queued")).toBe("ses_a:question in A");
  });

  test("queues the message in its own session once the files are read", async () => {
    const app = await openApp();
    await press(app, "files-pending");
    await press(app, "queue");
    await app.waitUntil(() => read(app, "waits") === "1");
    // The first call ends once the reads finish; the one it hands over queues.
    await press(app, "files-read", 2);
    expect(read(app, "queued")).toBe("ses_a:question in A");
  });

  test("queues nothing when another session is opened before the files are read", async () => {
    const app = await openApp();
    await press(app, "files-pending");
    await press(app, "queue");
    await app.waitUntil(() => read(app, "waits") === "1");
    await press(app, "open-b");
    await app.waitUntil(() => read(app, "session") === "ses_b");
    await press(app, "files-read", 2);
    expect(read(app, "queued")).toBe("none");
  });
});

describe("editing a queued message", () => {
  test("keeps the draft in the composer and puts the queued text after it", async () => {
    const app = await openApp();
    await press(app, "edit");
    await app.waitUntil(() => read(app, "message") === "question in A\\n\\nqueued follow-up");
  });

  test("fills an empty composer with the queued text", async () => {
    const app = await openApp();
    await press(app, "blank-a");
    await press(app, "edit");
    await app.waitUntil(() => read(app, "message") === "queued follow-up");
  });
});
