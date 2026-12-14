import type { AssistantMessage, FormRequest, Message, Part, PermissionRequest, Session, SyntheticMessage } from "@/lib/opencode/model";

export const parentId = "ses_parent";
export const forkId = "ses_fork";
export const forkDirectory = "/repo/fork";
export const parentDirectory = "/repo";

export const forkSession: Session = {
  id: forkId, parentID: parentId, directory: forkDirectory, projectID: "project", title: "BTW", cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 1 },
};

const quote: SyntheticMessage = {
  id: "msg_quote", sessionID: forkId, role: "synthetic", time: { created: 4 }, text: "Comment on an earlier message",
  metadata: { openchamberContext: { kind: "chat-quote", quote: "Earlier answer", text: "Why is that?" } },
};
const oldQuote: SyntheticMessage = {
  ...quote, id: "msg_old", time: { created: 1 },
  metadata: { openchamberContext: { kind: "chat-quote", quote: "Old quote", text: "Old comment" } },
};
const notice: SyntheticMessage = {
  id: "msg_notice", sessionID: forkId, role: "synthetic", time: { created: 5 }, text: "OpenCode restarted", description: "Plugin notice",
};
const user: Message = { id: "msg_user", sessionID: forkId, role: "user", time: { created: 3 } };
const boundary: Message = { ...user, id: "msg_boundary", time: { created: 2 } };
const assistant = (id: string, created: number, finish: AssistantMessage["finish"]): AssistantMessage => ({
  id, sessionID: forkId, role: "assistant", time: { created, completed: created + 1 }, agent: "build",
  providerID: "provider", modelID: "model", finish,
});
const answer = assistant("msg_answer", 9, "stop");
const tool = assistant("msg_tool", 7, "tool-calls");
const text = (message: Message, value: string): Part => ({
  id: `prt_${message.id}`, sessionID: forkId, messageID: message.id, type: "text", text: value,
});
const toolPart: Part = {
  id: "prt_tool", sessionID: forkId, messageID: tool.id, type: "tool", tool: "bash", callID: "call_tool",
  state: { status: "completed", input: { command: "git status", description: "Run git status" }, output: "The fork is clean.", metadata: {}, time: { start: 7, end: 8 } },
};
type Record = { info: Message; parts: Part[] };
const record = (info: Message, ...parts: Part[]): Record => ({ info, parts });

export const btwForm: FormRequest = {
  id: "fixture-form", sessionID: forkId, title: "A note", fields: [{ key: "note", type: "string", title: "Note" }],
};
export const btwPermission: PermissionRequest = {
  id: "fixture-permission", sessionID: forkId, action: "bash", resources: ["git status"], metadata: {},
};

export const btwPanelStates = [
  "pending", "creating", "pending-collapsed", "no-stage", "hidden", "expanded-empty", "collapsed-idle",
  "collapsed-busy", "working", "quote", "boundary", "notice", "activity", "form", "form-same-directory", "permission", "narrow-rtl",
] as const;
export type BtwCase = typeof btwPanelStates[number];
export const hasFormControls = (id: BtwCase) => id === "form" || id === "form-same-directory";
export const alternateFork = (id: BtwCase) => ({
  parent: "ses_other_parent", session: "ses_other_fork",
  directory: id === "form-same-directory" ? forkDirectory : "/repo/other-fork",
});

export function fixturePanel(id: BtwCase) {
  const pending = id === "pending" || id === "pending-collapsed" || id === "narrow-rtl" || id === "hidden";
  const creating = id === "creating";
  const hasFork = !pending && !creating && id !== "no-stage";
  return {
    parentPromoted: false, btwSessionId: hasFork ? forkId : null, btwDirectory: hasFork ? forkDirectory : null,
    boundaryMessageID: id === "boundary" ? boundary.id : null, collapsed: id.startsWith("collapsed") || id === "pending-collapsed",
    pending, creating,
  };
}

export function transcriptFor(id: BtwCase) {
  const question = record(user, text(user, id === "activity" ? "Check the repo" : ""));
  const reply = record(answer, text(answer, id === "activity" ? "The repo is clean." : "Because of the cache."));
  switch (id) {
    case "quote": {
      const tail = [record(quote), question];
      return { raw: tail, tail };
    }
    case "boundary": return { raw: [record(oldQuote), record(boundary), question, record(quote)], tail: [question, record(quote)] };
    case "notice": return { raw: [question, record(notice), reply], tail: [question, reply] };
    case "activity": {
      const tail = [question, record(tool, toolPart), reply];
      return { raw: tail, tail };
    }
    case "working":
    case "form":
    case "form-same-directory":
    case "permission": return { raw: [question], tail: [question] };
    default: return { raw: [], tail: [] };
  }
}
