import type { SessionMessageRecord } from "@/lib/exportSession";

const created = 1_700_000_000_000;

export const promptRecord = (sessionID: string, id: string, text: string): SessionMessageRecord => ({
  info: { id, sessionID, role: "user", time: { created }, agent: "build", model: { providerID: "fake", modelID: "fake-model" } },
  parts: [{ id: `${id}:text`, sessionID, messageID: id, type: "text", text }],
});

export const answerRecord = (sessionID: string, id: string, parentID: string, text: string): SessionMessageRecord => ({
  info: {
    id, sessionID, role: "assistant", parentID, time: { created, completed: created + 1 }, modelID: "fake-model", providerID: "fake",
    mode: "build", agent: "build", path: { cwd: "/work/app", root: "/work/app" }, cost: 0, finish: "stop",
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  },
  parts: [{ id: `${id}:text`, sessionID, messageID: id, type: "text", text }],
});
