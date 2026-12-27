import { asks, formEvents } from "./side-requests-signals";

import "../../src/host/install";

import { host } from "nsh";
import { Data, Transcript, type MessageShell, type PartShell, type PermissionAsk } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import type { FormRequest } from "@/lib/opencode/model";

import { probe } from "../../harness/probe";
import { fixtureSource } from "../../src/sources/transcript-source";

const recorded = fixtureSource({ dir: String(host.params.fixtures) });
export const shell = recorded.open();

const call: PartShell = {
  id: "call_1", messageId: "msg_question", kind: "tool", tool: "question", status: "completed",
  additions: 0, deletions: 0, hasDiff: false, size: 0, live: false,
};
const question: MessageShell = { id: "msg_question", role: "assistant", created: 1, parts: [call] };
const form = (id: string, messageID: string): FormRequest => ({
  id, sessionID: shell.id, title: "Which one?", mode: "form", fields: [{ key: "q", type: "string", title: "Which one?" }],
  metadata: { tool: { messageID, id: "call_1" } },
});

const ask = (id: string): PermissionAsk => ({
  id, session: shell.id, action: "read", resources: ["notes.secret"], save: [], metadata: null, message: null, responding: false,
});
let forms: FormRequest[] = [];
const showForms = (next: FormRequest[]) => {
  forms = next;
  formEvents.set(formEvents() + 1);
};

export const show = {
  permissions: () => asks.set({ items: [ask("per_1"), ask("per_2")] }),
  heldForm: () => showForms([form("frm_held", "msg_unknown")]),
  releasedForm: () => showForms([form("frm_released", question.id)]),
  nothing: () => {
    asks.set({ items: [] });
    showForms([]);
  },
};

Object.assign(opencodeClient, { listPendingForms: async () => [...forms] });
Object.assign(Transcript, {
  openSide: () => shell,
  sideMessages: () => [...recorded.messages(), question],
  subscribeSide: (_inPanel: boolean, listener: Parameters<typeof recorded.subscribe>[0]) => recorded.subscribe(listener),
});
Object.assign(Data, {
  respondPermission: async (session: string, id: string, reply: string) => {
    probe(`reply:${session === shell.id}:${id}:${reply}`)();
    asks.set({ items: asks().items.filter((item) => item.id !== id) });
  },
});
