import { host, signal } from "nsh";
import { Data, Transcript, type PermissionAsk } from "openchamber-native";

import { probe } from "../../harness/probe";
import { fixtureSource } from "../../src/sources/transcript-source";

const recorded = fixtureSource({ dir: String(host.params.fixtures) });
const shell = recorded.open();
const messages = recorded.messages();
const second = messages.findIndex((message, at) => at > 0 && message.role === "user");

export const FORK = "ses_fork";
export const REVIEW = "ses_review";

const place = (inPanel: boolean) => (inPanel ? "panel" : "btw");
const asks = { btw: signal<{ items: PermissionAsk[] }>({ items: [] }), panel: signal<{ items: PermissionAsk[] }>({ items: [] }) };
const forms = { btw: signal(0), panel: signal(0) };

export const askFork = () => asks.btw.set({ items: [{
  id: "per_fork", session: FORK, action: "read", resources: ["notes.secret"], save: [], metadata: null, message: null, responding: false,
}] });

Object.assign(Transcript, {
  openSide: (inPanel: boolean) => ({ ...shell, id: inPanel ? REVIEW : FORK }),
  sideMessages: (inPanel: boolean) => [messages[inPanel ? 0 : second]],
  subscribeSide: () => () => undefined,
});
Object.assign(Data, {
  sidePermissions: async (inPanel: boolean) => asks[place(inPanel)],
  sideForms: async (inPanel: boolean) => forms[place(inPanel)],
  followSide: (inPanel: boolean, id: string) => probe(`follow:${place(inPanel)}:${id}`)(),
  closeSide: (inPanel: boolean) => probe(`close:${place(inPanel)}`)(),
  respondPermission: async (session: string, id: string, reply: string) => {
    probe(`reply:${session}:${id}:${reply}`)();
    asks.btw.set({ items: [] });
  },
});
