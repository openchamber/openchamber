import type { SyncEvent } from "@/lib/opencode/events";
import type { MessagePage } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { applyDirectoryEvent } from "@/sync/event-reducer";
import { INITIAL_STATE } from "@/sync/types";
import type { State } from "@/sync/types";

import { contextMessagePage } from "./context-message-page";

type MessageRecord = MessagePage["items"][number];

export type SessionContextPage = {
  session: Session | null;
  messages: MessageRecord[] | null;
};

const eventMessage = (event: SyncEvent): string | undefined => {
  switch (event.type) {
    case "message.updated": return event.properties.info.id;
    case "message.part.updated": return event.properties.part.messageID;
    case "message.patched":
    case "message.part.delta":
    case "message.tool.transition":
    case "message.parts.replaced":
    case "message.removed": return event.properties.messageID;
    default: return undefined;
  }
};

const isRunning = (record: MessageRecord) => record.info.role === "assistant" && record.info.time.completed === undefined;

export function createLiveSession(sessionId: string) {
  let state: State | null = null;
  let records = new Map<string, MessageRecord>();

  const recordsNow = (): MessageRecord[] => {
    const next = new Map<string, MessageRecord>();
    for (const info of state?.message[sessionId] ?? []) {
      const parts = state?.part[info.id] ?? [];
      const held = records.get(info.id);
      next.set(info.id, held && held.info === info && held.parts === parts ? held : { info, parts });
    }
    records = next;
    return [...next.values()];
  };

  const apply = (events: readonly SyncEvent[]): boolean => {
    if (!state) return false;
    let incomplete = false;
    for (const event of events) {
      const result = applyDirectoryEvent(state, event);
      if (result !== true && result !== false && result.materialization && result.materialization.reason !== "missing-delta-part") incomplete = true;
      const id = eventMessage(event);
      if (event.type === "message.updated" && id && !state.part[id]) state.part[id] = [];
    }
    return incomplete;
  };

  return {
    apply,
    replace(read: { session: Session | null; items: MessagePage["items"] }, since: readonly SyncEvent[]): boolean {
      const held = new Map(recordsNow().map((record) => [record.info.id, record]));
      const kept = new Set<string>();
      const next = contextMessagePage(read.items).map((record) => {
        const live = held.get(record.info.id);
        if (!live || !isRunning(record)) return record;
        kept.add(record.info.id);
        return live;
      });
      state = {
        ...INITIAL_STATE,
        sessionEventRevision: {},
        sessionDeletedRevision: {},
        session_status: {},
        permission: {},
        form: {},
        session: read.session ? [read.session] : state?.session ?? [],
        message: { [sessionId]: next.map(({ info }) => info) },
        part: Object.fromEntries(next.map(({ info, parts }) => [info.id, parts])),
      };
      return apply(since.filter((event) => !kept.has(eventMessage(event) ?? "")));
    },
    page(): SessionContextPage | null {
      if (!state) return null;
      const session = state.session.find(({ id }) => id === sessionId) ?? null;
      return { session, messages: contextMessagePage(recordsNow().reverse(), session?.revert?.messageID) };
    },
  };
}
