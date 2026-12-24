import { beforeEach, describe, expect, test } from "nsh/test";
import type { SessionEventNotice } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import { backgroundImagesOfSessions, resetBackgroundImages, useBackgroundImagesStore } from "@/sync/background-images";
import { backgroundShellsOfSessions, resetBackgroundShells, useBackgroundShellsStore } from "@/sync/background-shells";

import { applyBackgroundNotices } from "../../src/state/background-work-bridge";
import { rereadKnownShells } from "../../src/state/running-work";

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

const event = (kind: string, data: Record<string, Json>): SessionEventNotice => ({
  kind, data: JSON.stringify({ eventCreated: 5, eventLocation: { directory: "/work/app" }, ...data }),
});
const started = (id: string) => event("shell.created", {
  info: { id, status: "running", command: "bun run dev", cwd: "/work/app", shell: "/bin/zsh", file: `/tmp/${id}`, metadata: { sessionID: "ses_a" }, time: { started: 1 } },
});
const leftRunning = (id: string) => event("session.tool.success", {
  sessionID: "ses_a", assistantMessageID: "msg_a", id: `call_${id}`, content: [], executed: false, metadata: { status: "running", shellID: id },
});
const running = () => backgroundShellsOfSessions(useBackgroundShellsStore.getState().byId, new Set(["ses_a"])).map((shell) => shell.id);
const drawing = () => backgroundImagesOfSessions(useBackgroundImagesStore.getState().byId, new Set(["ses_a"])).map((job) => job.path);

describe("the background work the server announces", () => {
  beforeEach(() => {
    resetBackgroundShells();
    resetBackgroundImages();
  });

  test("a command counts once the agent leaves it running, and no longer when it exits", () => {
    applyBackgroundNotices([started("sh_1")]);
    expect(running()).toEqual([]);
    applyBackgroundNotices([leftRunning("sh_1")]);
    expect(running()).toEqual(["sh_1"]);
    applyBackgroundNotices([event("shell.exited", { id: "sh_1", status: "exited", exit: 0 })]);
    expect(running()).toEqual([]);
  });

  test("the tool's answer may come before the command's own start", () => {
    applyBackgroundNotices([leftRunning("sh_2"), started("sh_2")]);
    expect(running()).toEqual(["sh_2"]);
    applyBackgroundNotices([event("shell.deleted", { id: "sh_2" })]);
    expect(running()).toEqual([]);
  });

  test("an image job shows until the server says it ended", () => {
    const job = (status: string) => event("experimental.job.updated", {
      info: { kind: "image", id: "image_1", sessionID: "ses_a", status, path: "/work/app/logo.png", model: "openai/gpt-image-2.5-pro", time: { started: Date.now() } },
    });
    applyBackgroundNotices([job("running")]);
    expect(drawing()).toEqual(["/work/app/logo.png"]);
    applyBackgroundNotices([job("completed")]);
    expect(drawing()).toEqual([]);
  });

  test("after a gap a command that ended unseen leaves, with no chat on screen", async () => {
    applyBackgroundNotices([started("sh_1"), leftRunning("sh_1"), started("sh_2"), leftRunning("sh_2")]);
    const list = opencodeClient.listRunningShells;
    opencodeClient.listRunningShells = async (directory) => ({
      directory, shells: [{ id: "sh_2", sessionID: "ses_a", command: "bun run dev", file: "/tmp/sh_2", startedAt: 1 }],
    });
    try {
      await rereadKnownShells();
    } finally {
      opencodeClient.listRunningShells = list;
    }
    expect(running()).toEqual(["sh_2"]);
  });
});
