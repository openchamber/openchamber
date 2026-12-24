import { expect, test } from "nsh/test";

import { opencodeClient } from "@/lib/opencode/client";
import type { SyncEvent } from "@/lib/opencode/events";
import type { Message, Metadata } from "@/lib/opencode/model";

import { startReplyCommand } from "../../src/chat/reply-command-runs";

const updated = (info: Message): SyncEvent => ({ type: "message.updated", properties: { info } });

async function withServer(run: (server: {
  start: (session: string) => Promise<void>;
  emit: (event: SyncEvent) => void;
  noteEvent: (session: string) => SyncEvent;
  shellAsked: Promise<void>;
  shellMessageID: () => string;
  loseRequest: () => void;
  continued: () => number;
  following: () => boolean;
}) => Promise<void>) {
  const { addSessionNote, shellSession, resumeWithSyntheticInput } = opencodeClient;
  let take: ((events: SyncEvent[]) => void) | null = null;
  let metadata: Metadata = {};
  let continued = 0;
  let lose = () => {};
  let shellMessageID = "";
  let asked = () => {};
  const shellAsked = new Promise<void>((resolve) => { asked = resolve; });
  opencodeClient.addSessionNote = async (note) => { metadata = note.metadata; };
  opencodeClient.shellSession = (shell) => new Promise((_, reject) => { shellMessageID = shell.messageId ?? ""; lose = () => reject(new Error("connection reset")); asked(); });
  opencodeClient.resumeWithSyntheticInput = async () => { continued += 1; };
  try {
    await run({
      start: (sessionId) => startReplyCommand({ sessionId, directory: "/p", replyMessageID: "msg_reply", command: "ls" }, (_id, listener) => {
        take = listener;
        return () => { take = null; };
      }),
      emit: (event) => take?.([event]),
      noteEvent: (sessionID) => updated({ id: `note_${sessionID}`, sessionID, role: "synthetic", text: "", metadata, time: { created: 1 } }),
      shellAsked,
      shellMessageID: () => shellMessageID,
      loseRequest: () => lose(),
      continued: () => continued,
      following: () => take !== null,
    });
  } finally {
    Object.assign(opencodeClient, { addSessionNote, shellSession, resumeWithSyntheticInput });
  }
}

const shell = (sessionID: string, id: string): SyncEvent => updated({ id, sessionID, role: "shell", shellID: `sh_${sessionID}`, command: "ls", status: "running", time: { created: 2 } });
const ended = (sessionID: string, state: string): SyncEvent => updated({
  id: `done_${sessionID}`, sessionID, role: "synthetic", text: "", metadata: { source: "shell", shellID: `sh_${sessionID}`, state }, time: { created: 3 },
});

test("the agent continues once when the command ends with no code block on screen, even after the request was lost", () => withServer(async (server) => {
  const run = server.start("ses_left");
  await server.shellAsked;
  server.emit(server.noteEvent("ses_left"));
  server.emit(shell("ses_left", server.shellMessageID()));
  server.loseRequest();
  await run;
  server.emit(ended("ses_left", "completed"));
  server.emit(ended("ses_left", "completed"));
  expect(server.continued()).toBe(1);
  expect(server.following()).toBe(false);
}));

test("a stopped command leaves the agent alone", () => withServer(async (server) => {
  const run = server.start("ses_stopped");
  await server.shellAsked;
  server.emit(server.noteEvent("ses_stopped"));
  server.emit(shell("ses_stopped", server.shellMessageID()));
  server.loseRequest();
  await run;
  server.emit(ended("ses_stopped", "cancelled"));
  expect(server.continued()).toBe(0);
  expect(server.following()).toBe(false);
}));

test("a command the server refused reports it and is no longer followed", () => withServer(async (server) => {
  const run = server.start("ses_refused");
  const outcome = run.then(() => "started", (error: Error) => error.message);
  await server.shellAsked;
  server.loseRequest();
  expect(await outcome).toBe("connection reset");
  expect(server.following()).toBe(false);
}));
