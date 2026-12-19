import { effect, signal } from "nsh";
import type { Accessor } from "nsh";
import { Workspace } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import type { MessagePage, PendingInboxMessage } from "@/lib/opencode/client";
import type { SyncEvent } from "@/lib/opencode/events";
import type { Session } from "@/lib/opencode/model";

import { captureRuntimeInstance } from "../../state/runtime-switch";
import { noticeEvents } from "../../state/session-event-notices";
import { createLiveSession } from "./live-session";
import type { SessionContextPage } from "./live-session";

export type { SessionContextPage };

const MESSAGE_WINDOW = 100;
const RETRY_FIRST_MS = 1_000;
const RETRY_LAST_MS = 30_000;
const REDRAW_MS = 250;

export type SessionContextSources = {
  session: (sessionId: string, directory: string) => Promise<Session>;
  messages: (sessionId: string, directory: string) => Promise<MessagePage["items"]>;
  inbox: (sessionId: string, directory: string) => Promise<readonly PendingInboxMessage[]>;
  follow: (sessionId: string, take: (events: SyncEvent[], settles: boolean) => void) => () => void;
};

const settles = (kind: string) => kind.startsWith("session.execution.") || kind.startsWith("session.revert.");

const withWaiting = (read: MessagePage["items"], waiting: readonly PendingInboxMessage[]): MessagePage["items"] => {
  const delivered = new Set(read.map(({ info }) => info.id));
  const pending = waiting.filter(({ info }) => !delivered.has(info.id)).map(({ info, parts }) => ({ info, parts: parts ?? [] }));
  return [...pending.reverse(), ...read];
};

const NATIVE_SOURCES: SessionContextSources = {
  session: (sessionId, directory) => opencodeClient.getSession(sessionId, directory),
  messages: async (sessionId, directory) => (await opencodeClient.getSessionMessages(sessionId, { limit: MESSAGE_WINDOW, order: "desc" }, directory)).items,
  inbox: (sessionId, directory) => opencodeClient.getSessionInbox(sessionId, directory),
  follow: (sessionId, take) => Workspace.followSessionEvents(sessionId, (notices) => {
    take(notices.flatMap((notice) => noticeEvents(notice).map(({ event }) => event)), notices.some(({ kind }) => settles(kind)));
  }),
};

export type SessionContextScope = {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  visible: Accessor<boolean>;
  server: Accessor<string | null>;
};

export function observeSessionContext(scope: SessionContextScope, sources: SessionContextSources = NATIVE_SOURCES): Accessor<SessionContextPage | null> {
  const loaded = signal<{ sessionId: string; directory: string; page: SessionContextPage; runtimeIsCurrent: () => boolean } | null>(null);

  effect(() => {
    const sessionId = scope.sessionId();
    const directory = scope.directory();
    if (!sessionId || !directory || !scope.visible() || !scope.server()) return;
    const runtimeIsCurrent = captureRuntimeInstance();
    const live = createLiveSession(sessionId);
    let stopped = false;
    let reading = false;
    let stale = false;
    let queued: SyncEvent[] = [];
    let sinceRead: SyncEvent[] = [];
    let retryDelay = RETRY_FIRST_MS;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let redraw: ReturnType<typeof setTimeout> | null = null;

    const applyQueued = () => {
      const events = queued;
      queued = [];
      return live.apply(events);
    };
    const show = () => {
      const page = live.page();
      if (page) loaded.set({ sessionId, directory, page, runtimeIsCurrent });
    };

    const read = async () => {
      if (retry !== null) clearTimeout(retry);
      retry = null;
      if (reading) {
        stale = true;
        return;
      }
      reading = true;
      stale = false;
      sinceRead = [];
      const sessionRead = sources.session(sessionId, directory);
      void sessionRead.then((session) => {
        if (!stopped && runtimeIsCurrent() && !live.page()) loaded.set({ sessionId, directory, page: { session, messages: null }, runtimeIsCurrent });
      }, () => undefined);
      const [session, messages, inbox] = await Promise.allSettled([sessionRead, sources.messages(sessionId, directory), sources.inbox(sessionId, directory)]);
      reading = false;
      if (stopped || !runtimeIsCurrent()) return;
      if (messages.status === "fulfilled") {
        applyQueued();
        if (live.replace({ session: session.status === "fulfilled" ? session.value : null, items: withWaiting(messages.value, inbox.status === "fulfilled" ? inbox.value : []) }, sinceRead)) stale = true;
        show();
      }
      sinceRead = [];
      const failed = [session, messages].find((result) => result.status === "rejected");
      if (failed) console.warn("[context-panel] failed to read session context", failed.reason);
      else retryDelay = RETRY_FIRST_MS;
      if (stale) {
        void read();
      } else if (failed) {
        retry = setTimeout(() => void read(), retryDelay);
        retryDelay = Math.min(retryDelay * 2, RETRY_LAST_MS);
      }
    };

    const take = (events: SyncEvent[], settled: boolean) => {
      if (stopped || !runtimeIsCurrent()) return;
      for (const event of events) {
        queued.push(event);
        if (reading) sinceRead.push(event);
      }
      if (queued.length > 0) redraw ??= setTimeout(() => {
        redraw = null;
        const incomplete = applyQueued();
        show();
        if (incomplete) void read();
      }, REDRAW_MS);
      if (settled) void read();
    };

    const stopFollowing = sources.follow(sessionId, take);
    void read();
    return () => {
      stopped = true;
      if (retry !== null) clearTimeout(retry);
      if (redraw !== null) clearTimeout(redraw);
      stopFollowing();
    };
  });

  return () => {
    const held = loaded();
    return held && held.sessionId === scope.sessionId() && held.directory === scope.directory() && held.runtimeIsCurrent() ? held.page : null;
  };
}
