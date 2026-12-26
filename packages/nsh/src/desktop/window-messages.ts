import { untracked } from "nsh";
import { AppWindows } from "openchamber-native";
import { z } from "zod";

import { adoptStorageWrite, localStorage, replaceStorageEntries, shareStorage, storageEntries, type StorageOp } from "../state/storage";
import { getRuntimeKey } from "../state/runtime-switch";

const json = z.json();
const entry = z.tuple([z.string(), z.string()]);
const messageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello") }),
  z.object({ type: z.literal("entries"), entries: z.array(entry) }),
  z.object({ type: z.literal("write"), key: z.string(), value: z.string().nullable(), runtime: z.string().optional() }),
  z.object({ type: z.literal("clear") }),
  z.object({ type: z.literal("focus"), focused: z.boolean() }),
  z.object({ type: z.literal("call"), call: z.number(), command: z.string(), args: z.record(z.string(), json) }),
  z.object({ type: z.literal("answer"), call: z.number(), value: json.optional(), error: z.string().optional() }),
  z.object({ type: z.literal("event"), event: z.string(), detail: json.optional() }),
  z.object({ type: z.literal("act"), action: z.enum(["focus", "hide", "close", "minimize", "toggleMaximized", "toggleFullScreen"]) }),
  z.object({ type: z.literal("flush"), call: z.number() }),
  z.object({ type: z.literal("closed") }),
]);
export type WindowMessage = z.infer<typeof messageSchema>;

export const post = (to: number | null, message: WindowMessage): number => AppWindows.post(to, JSON.stringify(message));

export const LAST_CHAT_KEY = "oc.lastSession.v1";

const lastChatsSchema = z.looseObject({ version: z.literal(1), runtimes: z.record(z.string(), json) });
const lastChatsOf = (value: string | null) => {
  try {
    return lastChatsSchema.parse(JSON.parse(value ?? ""));
  } catch {
    return { version: 1 as const, runtimes: {} };
  }
};

export function adoptLastChat(value: string | null, runtime: string | undefined): void {
  if (runtime === undefined) {
    adoptStorageWrite(LAST_CHAT_KEY, value);
    return;
  }
  const held = lastChatsOf(localStorage.getItem(LAST_CHAT_KEY));
  const { [runtime]: _, ...others } = held.runtimes;
  const chat = lastChatsOf(value).runtimes[runtime];
  adoptStorageWrite(LAST_CHAT_KEY, JSON.stringify({ ...held, runtimes: chat === undefined ? others : { ...others, [runtime]: chat } }));
}

const written = new Map<string, number>();
let cleared = 0;

const sendWrite = (op: StorageOp): void => {
  if (op.kind === "clear") cleared = post(null, { type: "clear" });
  else {
    const runtime = op.key === LAST_CHAT_KEY ? untracked(getRuntimeKey) : undefined;
    written.set(op.key, post(null, { type: "write", key: op.key, value: op.kind === "set" ? op.value : null, runtime }));
  }
};

function takeWrite(order: number, key: string, value: string | null): void {
  if (order < Math.max(cleared, written.get(key) ?? 0)) return;
  written.set(key, order);
  const oldValue = localStorage.getItem(key);
  if (oldValue === value) return;
  adoptStorageWrite(key, value);
  globalThis.window?.dispatchEvent(Object.assign(new Event("storage"), { key, oldValue, newValue: value }));
}

export function takeEntries(first: readonly (readonly [string, string])[]): void {
  const newer = [...written.keys()].map((key) => [key, localStorage.getItem(key)] as const);
  replaceStorageEntries(first);
  for (const [key, value] of newer) adoptStorageWrite(key, value);
}

export const shareSavedStorage = (keeps: boolean, onOwnWrite?: (key: string) => void): void => shareStorage({
  keeps,
  send: (op) => {
    sendWrite(op);
    if (op.kind !== "clear") onOwnWrite?.(op.key);
  },
});

export type TakeMessage = (from: number, message: WindowMessage) => void;

export function takeMessage(order: number, from: number, text: string, take: TakeMessage): void {
  try {
    const message: WindowMessage = text === "" ? { type: "closed" } : messageSchema.parse(JSON.parse(text));
    if (message.type === "write" && message.key !== LAST_CHAT_KEY) takeWrite(order, message.key, message.value);
    else if (message.type === "clear") for (const [key] of storageEntries()) takeWrite(order, key, null);
    else take(from, message);
  } catch (error) {
    console.error("[desktop] a message from another window failed:", error);
  }
}

export async function receive(take: TakeMessage): Promise<void> {
  for (;;) {
    for (const { order, from, text } of await AppWindows.next()) takeMessage(order, from, text, take);
  }
}
