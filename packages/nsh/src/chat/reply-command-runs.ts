import { signal } from "nsh";
import { Workspace } from "openchamber-native";

import { readShellCompletion } from "@/lib/opencode/background-shell";
import type { SyncEvent } from "@/lib/opencode/events";
import type { Message } from "@/lib/opencode/model";
import { applyReplyCommandEvents, runReplyCommand } from "@/sync/reply-commands";

import { noticeEvents } from "../state/session-event-notices";
import { noteReplyCommandShell, readReplyCommandNote } from "./reply-command-state";

export type ReplyCommandExtra = { id: string; notice: string };
type Target = { sessionId: string; directory: string; replyMessageID: string; command: string };
type Follow = (sessionId: string, take: (events: SyncEvent[]) => void) => () => void;

const followSession: Follow = (sessionId, take) => Workspace.followSessionEvents(sessionId, (notices) => {
  take(notices.flatMap((notice) => noticeEvents(notice).map(({ event }) => event)));
});

const extras = signal<ReadonlyMap<string, readonly ReplyCommandExtra[]>>(new Map());

export const replyCommandExtras = (sessionId: string): readonly ReplyCommandExtra[] => extras().get(sessionId) ?? [];

const keepExtra = (sessionId: string, message: Extract<Message, { role: "synthetic" }>) => extras.update((held) => {
  const others = (held.get(sessionId) ?? []).filter(({ id }) => id !== message.id);
  return new Map(held).set(sessionId, [...others, { id: message.id, notice: JSON.stringify({ metadata: message.metadata }) }]);
});

const outliveTheButton = () => Promise.resolve();

export async function startReplyCommand(target: Target, follow: Follow = followSession): Promise<void> {
  const { sessionId, replyMessageID, command } = target;
  let shellMessageID: string | undefined;
  let shellID: string | undefined;
  await outliveTheButton();
  const stop = follow(sessionId, (events) => {
    for (const event of events) {
      if (event.type !== "message.updated") continue;
      const { info } = event.properties;
      if (info.role === "synthetic") {
        const note = readReplyCommandNote(info.metadata);
        if (note?.replyMessageID === replyMessageID && note.command === command) {
          shellMessageID = note.shellMessageID;
          noteReplyCommandShell(note);
        }
        keepExtra(sessionId, info);
        applyReplyCommandEvents([event]);
        if (shellID !== undefined && readShellCompletion(info)?.shellID === shellID) stop();
      } else if (info.role === "shell" && info.id === shellMessageID) {
        shellID = info.shellID;
        applyReplyCommandEvents([event]);
      }
    }
  });
  try {
    await runReplyCommand(target);
  } catch (error) {
    stop();
    throw error;
  }
}
