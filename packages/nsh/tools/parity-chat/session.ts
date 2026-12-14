import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { chatDiffCases, chatMarkdownCases } from "../../src/ui/chat-render.states";

const out = process.argv[2] ?? path.join(import.meta.dir, "../../units/chat-render/fixture");
const sessionID = "ses_chat_render_parity";
const messageID = "msg_chat_render_parity";
const time = { start: 1796858496569, end: 1796858496570 };

const parts = [
  ...chatMarkdownCases.map((item) => ({ id: `part-${item.id}`, sessionID, messageID, type: "text", text: item.text, time: item.live ? { start: time.start } : time })),
  ...chatDiffCases.map((item) => ({
    id: `part-${item.id}`,
    sessionID,
    messageID,
    type: "tool",
    callID: `part-${item.id}`,
    tool: "edit",
    state: { status: "completed", input: { path: "parity" }, output: "", metadata: { files: [{ file: "parity", patch: item.text }] }, time },
  })),
];

mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "session.json"), `${JSON.stringify({
  session: { id: sessionID, title: "Chat render parity", directory: "/parity" },
  messages: [{ info: { id: messageID, sessionID, role: "assistant", time: { created: time.start, completed: time.end } }, parts }],
}, null, 1)}\n`);
console.log(`${parts.length} parts in ${out}/session.json`);
