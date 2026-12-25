import { describe, expect, open as openApp, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

type Risk = { tunnel?: { active: boolean }; scheduledTasks: Record<string, number | boolean> };

const CALM: Risk = { tunnel: { active: false }, scheduledTasks: { enabledScheduledTasksCount: 0, runningScheduledTasksCount: 0 } };
const BUSY: Risk = { tunnel: { active: true }, scheduledTasks: { enabledScheduledTasksCount: 2, runningScheduledTasksCount: 1 } };
const BUSY_MESSAGE = "Quitting stops the OpenChamber server, so an active tunnel, 1 running scheduled task, 2 enabled scheduled tasks will stop until you open OpenChamber again.";
const SERVER = "http://127.0.0.1:4100";

type Bridge = { calls: string[]; risk: () => string; keepsRunning: boolean };

const bridgeOf = (risk: Bridge["risk"], keepsRunning = false): Bridge => ({ calls: [], risk, keepsRunning });

async function open(bridge: Bridge, options: OpenOptions = {}): Promise<App> {
  const { calls } = bridge;
  const app = await openApp("./quit-app.tsx", {
    platform: "macos",
    ...options,
    modules: {
      "openchamber-native": {
        "DesktopServer.supported": true,
        "DesktopServer.start": () => JSON.stringify({ port: 4100, warm: false }),
        "DesktopServer.state": JSON.stringify({ phase: "ready", portChanged: false, revision: "1" }),
        "DesktopServer.takeNotifications": "[]",
        "DesktopServer.takeRequests": "[]",
        "DesktopServer.nextChange": () => new Promise(() => undefined),
        "DesktopServer.keepsRunningAfterQuit": bridge.keepsRunning,
        "DesktopServer.stopOnQuit": null,
        "DesktopServer.quitRiskStatus": () => {
          calls.push("risk");
          return bridge.risk();
        },
        "DesktopServer.end": () => {
          calls.push("end");
          return "stopped";
        },
      },
    },
  });
  await app.waitUntil(() => app.storage().server === "started");
  return app;
}

const refuse = () => { throw new Error("desktop server is not connected"); };

describe("quitting the desktop app", () => {
  test("asks about a tunnel and scheduled tasks; Cancel leaves the app and its server running", async () => {
    const bridge = bridgeOf(() => JSON.stringify(BUSY));
    const app = await open(bridge);
    app.onDialog(() => "Cancel");
    await app.quitRequest();
    await app.waitUntil(() => app.dialogs().length === 1);
    expect(app.dialogs()[0]).toMatchObject({ title: "Quit OpenChamber?", message: BUSY_MESSAGE, buttons: ["Cancel", "Quit"] });
    expect(app.quit()).toBe(false);
    expect(bridge.calls).toEqual(["risk"]);

    expect(app.storage().left).toBeUndefined();
    app.onDialog(() => "Quit");
    await app.quitRequest();
    await app.waitUntil(() => app.quit());
    expect(app.storage().left).toBe("main");
    expect(app.dialogs()).toHaveLength(2);
    expect(bridge.calls).toEqual(["risk", "risk", "end"]);
  });

  test("nothing at risk quits without a question", async () => {
    const bridge = bridgeOf(() => JSON.stringify(CALM));
    const app = await open(bridge);
    await app.quitRequest();
    await app.waitUntil(() => app.quit());
    expect(app.dialogs()).toHaveLength(0);
  });

  test("a server that stays up is not asked about, but Quit and stop server is", async () => {
    const bridge = bridgeOf(() => JSON.stringify(BUSY), true);
    const app = await open(bridge);
    app.onDialog(() => "Cancel");
    await app.host.send("quit-and-stop", null);
    await app.waitUntil(() => app.dialogs().length === 1);
    expect(app.quit()).toBe(false);
    expect(bridge.calls).toEqual(["risk"]);

    await app.quitRequest();
    await app.waitUntil(() => app.quit());
    expect(app.dialogs()).toHaveLength(1);
    expect(bridge.calls).toEqual(["risk", "end"]);
  });

  test("a lost control link falls back to the server's routes", async () => {
    const bridge = bridgeOf(refuse);
    const app = await open(bridge, {
      network: {
        [`${SERVER}/api/openchamber/scheduled-tasks/status`]: { body: { enabledScheduledTasksCount: 1 } },
        [`${SERVER}/api/openchamber/tunnel/status`]: { status: 500 },
      },
    });
    app.onDialog(() => "Cancel");
    await app.quitRequest();
    await app.waitUntil(() => app.dialogs().length === 1);
    expect(app.dialogs()[0]?.message).toContain("1 enabled scheduled task will stop");
    expect(app.quit()).toBe(false);
  });

  test("with every read failing the last known risk still asks", async () => {
    let lost = false;
    const bridge = bridgeOf(() => (lost ? refuse() : JSON.stringify(BUSY)));
    const app = await open(bridge);
    app.onDialog(() => "Cancel");
    await app.quitRequest();
    await app.waitUntil(() => app.dialogs().length === 1);
    lost = true;
    await app.quitRequest();
    await app.waitUntil(() => app.dialogs().length === 2);
    expect(app.dialogs()[1]?.message).toBe(BUSY_MESSAGE);
    expect(app.quit()).toBe(false);
  });
});
