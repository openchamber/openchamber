import { beforeEach, expect, mock, spyOn, test } from "bun:test";
import { Application } from "nsh/desktop";
import { DesktopSsh, QuitSignal } from "openchamber-native";

import { ShellQuit } from "../../src/desktop/shell-quit";

const calls: string[] = [];
const told: boolean[] = [];
const say = (name: string) => () => { calls.push(name); };
const saying = (name: string) => async () => { calls.push(name); };

spyOn(QuitSignal, "keepVersion").mockImplementation(say("keep version"));
spyOn(Application, "quit").mockImplementation(say("quit"));
spyOn(DesktopSsh, "shutdownAll").mockImplementation(saying("ssh"));
const first = spyOn(QuitSignal, "first");

function quitOf(downloaded: boolean) {
  const quitRisk = mock(async () => "A tunnel is active");
  const quit = new ShellQuit({
    platform: "macos",
    updater: { hasDownloaded: () => downloaded },
    server: { end: async (update: boolean) => { calls.push(`server, update ${update}`); }, quitRisk, stopOnQuit: () => undefined },
    idleUpdate: { stop: () => undefined },
    hotkeys: { dispose: () => undefined },
    keepAwake: { dispose: () => undefined },
    flushOthers: saying("flush"),
    revealMainWindow: () => true,
    quitting: (now) => { told.push(now); },
  });
  return { quit, risk: quitRisk };
}

beforeEach(() => {
  calls.length = 0;
  told.length = 0;
  first.mockImplementation(async () => "SIGTERM");
});

test("a signal ends the tunnels and the server and quits without a question", async () => {
  const { quit, risk } = quitOf(false);
  await quit.followSignals();
  expect(calls).toEqual(["flush", "server, update false", "ssh", "keep version", "quit"]);
  expect(risk).not.toHaveBeenCalled();
});

test("a signal during a quit leaves it to that quit", async () => {
  const { quit } = quitOf(true);
  await quit.prepare(true);
  calls.length = 0;
  await quit.followSignals();
  expect(calls).toEqual([]);
});

test("after a failed update the app can be quit, by a signal that came meanwhile too", async () => {
  const { quit, risk } = quitOf(true);
  await quit.prepare(true);
  expect(quit.signal.aborted).toBe(true);
  quit.installFailed();
  expect(quit.signal.aborted).toBe(false);
  risk.mockImplementation(async () => "");
  expect(await quit.request(false, true)).toBe(true);
  expect(calls.at(-1)).toBe("quit");
  expect(told).toEqual([true, false, true]);

  const signalled = quitOf(true).quit;
  await signalled.prepare(true);
  await signalled.followSignals();
  calls.length = 0;
  signalled.installFailed();
  signalled.installFailed();
  for (let turn = 0; turn < 20 && calls.at(-1) !== "quit"; turn += 1) await Promise.resolve();
  expect(calls).toEqual(["flush", "server, update false", "ssh", "keep version", "quit"]);
});
