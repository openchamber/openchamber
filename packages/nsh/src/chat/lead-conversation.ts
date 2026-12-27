import type { MessageShell, PartShell } from "openchamber-native";

import { leadConversation } from "@/lib/leadConversation";
import type { Message, Part, ToolPart } from "@/lib/opencode/model";
import { scriptCards } from "@/lib/opencode/script-cards";
import { renderedPage } from "@/lib/opencode/tools";

import type { LeadChat } from "../state/lead-chat";
import { drawMessageAs, timelineMessage, type Turn } from "./turns";

export type LeadProjection = { messages: readonly MessageShell[]; hasHuman: boolean; background: boolean };

type Entry = Parameters<typeof leadConversation>[0][number];

const BLOCK_TEXT = "```openui-lang";
const wholeText = (text: string) => text;

const entries = new WeakMap<MessageShell, Entry>();
const shellOf = new WeakMap<Entry, MessageShell>();
const drawn = new WeakMap<Message, MessageShell>();

const drawsPages = (tool: ToolPart) => scriptCards(tool).some((card) => card.tool === "openchamber_render");

function filteredInfo(shell: MessageShell): Message {
  const info = timelineMessage(shell);
  if (info.role !== "user" || !(shell.waiting || shell.promptOriginSessionId || shell.scheduled)) return info;
  const metadata = {
    ...(shell.promptOriginSessionId && { openchamber: { promptedBy: { sessionID: shell.promptOriginSessionId } } }),
    ...(shell.scheduled && { schedule: { id: shell.id } }),
  };
  return { ...info, pending: shell.waiting ? true : undefined, metadata };
}

function entryOf(shell: MessageShell, toolPartOf: (part: PartShell) => ToolPart): Entry {
  const known = entries.get(shell);
  if (known) return known;
  const parts = shell.role !== "assistant" ? [] : shell.parts.flatMap((part): Part[] => {
    if (part.kind === "text") return [{ id: part.id, type: "text", sessionID: "", messageID: shell.id, text: part.hasUiBlock ? BLOCK_TEXT : "" }];
    if (part.kind !== "tool") return [];
    const tool = toolPartOf(part);
    return renderedPage(tool.tool, tool.state) || drawsPages(tool) ? [tool] : [];
  });
  const entry = { info: filteredInfo(shell), parts };
  entries.set(shell, entry);
  shellOf.set(entry, shell);
  return entry;
}

function shellFor(entry: Entry, sources: ReadonlyMap<string, MessageShell>): MessageShell {
  const { info } = entry;
  const same = shellOf.get(entry) ?? drawn.get(info);
  if (same) return same;
  const source = sources.get(info.id);
  let shell: MessageShell;
  if (!source || info.role !== "assistant") shell = { id: info.id, role: "notice", created: info.time.created, parts: [] };
  else if (entry.parts === entries.get(source)?.parts) shell = { ...source };
  else {
    const kept = entry.parts.map((part) => part.id);
    const isKept = (id: string) => kept.some((other) => other === id || other.startsWith(`${id}:`));
    shell = { ...source, parts: source.parts.filter((part) => isKept(part.id)), error: info.error ? source.error : null, finish: info.finish ?? null };
  }
  drawMessageAs(shell, info);
  drawn.set(info, shell);
  return shell;
}

export function projectLeadChat(messages: readonly MessageShell[], chat: LeadChat, toolPartOf: (part: PartShell) => ToolPart): LeadProjection {
  const sources = new Map(messages.map((message) => [message.id, message]));
  const result = leadConversation(messages.map((message) => entryOf(message, toolPartOf)), chat.published, wholeText);
  return { messages: result.messages.map((entry) => shellFor(entry, sources)), hasHuman: result.hasHuman, background: result.background };
}

export const sameProjection = (a: LeadProjection | null, b: LeadProjection): boolean => a !== null && a.background === b.background
  && a.hasHuman === b.hasHuman && a.messages.length === b.messages.length && a.messages.every((message, at) => message === b.messages[at]);

const same = <T,>(a: readonly T[] = [], b: readonly T[] = []) => a.length === b.length && a.every((value, at) => value === b[at]);

export const sameTurn = (a: Turn, b: Turn): boolean => a.user === b.user && a.opening === b.opening && a.shell === b.shell && a.loose === b.loose
  && a.hiddenPrompt === b.hiddenPrompt && same(a.assistant, b.assistant) && same(a.waiting, b.waiting)
  && same(a.inSteps?.map((step) => step.notice), b.inSteps?.map((step) => step.notice));
