import { readLastActiveSession } from "@/sync/last-session-cache";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { createLiveDrafts, LiveDraft } from "../../chat/live-drafts";
import { getRuntimeKey, isTransientRuntimeKey } from "../../state/runtime-switch";
import { routedSession } from "../web-session-route";
import { createPlaces } from "./typed-ahead";

type Kept = Pick<LiveDraft, "text" | "attachments">;
type Waiting = { id: string; runtimeKey: string; before: Kept; chat: string | null; until: number };

const LAST_CHAT_MS = 15_000;
const ADDRESS_MS = 60_000;

function commonEnds(a: string, b: string): number {
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < most - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return start + end;
}

function addedText(before: string, now: string): string {
  if (now === before) return "";
  if (now.startsWith(before)) return before ? now.slice(before.length).trimStart() : now;
  if (now.endsWith(before)) return now.slice(0, -before.length);
  return commonEnds(before, now) * 2 >= before.length ? "" : now;
}

export function typedSince(before: Kept, now: Kept): Kept {
  const known = new Set(before.attachments.map((file) => file.id));
  return { text: addedText(before.text, now.text), attachments: now.attachments.filter((file) => !known.has(file.id)) };
}

const hasContent = (kept: Kept) => kept.text.trim().length > 0 || kept.attachments.length > 0;

const chatToCome = (runtimeKey: string): Pick<Waiting, "chat" | "until"> => {
  const routed = routedSession();
  return { chat: routed ?? readLastActiveSession(runtimeKey)?.sessionId ?? null, until: Date.now() + (routed ? ADDRESS_MS : LAST_CHAT_MS) };
};

export function createStartText(drafts: ReturnType<typeof createLiveDrafts>) {
  let waiting: Waiting | null = null;
  let places: ReturnType<typeof createPlaces> | null = null;
  let ended = false;
  const end = () => {
    ended = true;
    waiting = null;
    places?.stop();
  };
  const pass = (from: Waiting, to: string): boolean => {
    const typed = typedSince(from.before, drafts.draft(from.id));
    if (!hasContent(typed)) return false;
    drafts.hand(from.id, from.before, typed, to);
    return true;
  };
  return {
    showsDraft(id: string, carry: () => void): void {
      if (ended) return carry();
      places ??= createPlaces();
      if (places.now().kind === "draft") {
        end();
        return carry();
      }
      const runtimeKey = getRuntimeKey();
      const previous = waiting && (waiting.runtimeKey === runtimeKey || isTransientRuntimeKey(waiting.runtimeKey)) ? waiting : null;
      const typed = previous ? typedSince(previous.before, drafts.draft(previous.id)) : null;
      carry();
      const saved = drafts.draft(id);
      waiting = { id, runtimeKey, before: { ...saved }, ...(previous?.runtimeKey === runtimeKey ? { chat: previous.chat, until: previous.until } : chatToCome(runtimeKey)) };
      if (!previous || !typed || !hasContent(typed)) return;
      if (previous.id !== id && drafts.draft(previous.id).text === "" && saved.text.endsWith(typed.text)) {
        waiting.before = { text: saved.text.slice(0, saved.text.length - typed.text.length).trimEnd(), attachments: saved.attachments.filter((file) => !typed.attachments.some(({ id: added }) => added === file.id)) };
      } else if (previous.id !== id) pass(previous, id);
      else waiting.before = previous.before;
    },
    showsChat(id: string, sessionId: string): boolean {
      if (ended || useSessionUIStore.getState().currentSessionId !== sessionId) return false;
      const from = waiting;
      const own = places?.now().kind === "draft";
      end();
      return from !== null && !own && from.chat === sessionId && Date.now() < from.until && pass(from, id);
    },
  };
}
