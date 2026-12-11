import { describe, expect, test } from "bun:test";
import * as m from "@/components/chat/composer/submit/buildOutgoingMessage";

const shareUrl = "https://share.example.com/p/AbCdEfGhIjKlMnOpQrSt_-#kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkZ9_";

const deps = {
  parseAgentMention: (text) => {
    const match = /^@(\w+)\s*/.exec(text);
    return match ? { text: text.slice(match[0].length), agentName: match[1] } : { text };
  },
  extractFileMentions: (text) => {
    const attachments = [...text.matchAll(/#file:(\S+)/g)].map((hit) => ({ id: hit[1], filename: hit[1] }));
    return { text: text.replace(/#file:\S+\s*/g, ""), attachments };
  },
  sanitizeAttachments: (files) => (files ?? []).filter((file) => file.filename),
  collectSkillNames: (text) => [...text.matchAll(/\$(\w+)/g)].map((hit) => hit[1]),
};

const empty = { inlineComments: [], syntheticTexts: [], references: [], queued: [], composerText: null, composerAttachments: [] };

const draft = (source, extra) => ({ id: "d", sessionKey: "s", source, fileLabel: "src/a.ts", startLine: 2, endLine: 4, code: "x()", language: "ts", text: "why", createdAt: 1, ...extra });

describe("buildOutgoingMessage", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("empty input", () => {
    expect(m.buildOutgoingMessage(empty, deps));
    expect(m.buildOutgoingMessage({ ...empty, composerText: "\n  \n" }, deps));
  });
  test("composer text with agent, file and skill mentions", () => {
    expect(m.buildOutgoingMessage({
      ...empty,
      composerText: "\n\n@build fix #file:a.ts with $lint and $lint, see " + shareUrl + "\n",
      composerAttachments: [{ id: "x", filename: "x.png" }, { id: "nameless" }],
    }, deps));
  });
  test("queued messages come first; the first agent wins; skills dedupe", () => {
    expect(m.buildOutgoingMessage({
      ...empty,
      queued: [
        { text: "one", agentMention: "plan", skills: ["a", "b"], attachments: [{ id: "q", filename: "q.txt" }], context: [{ kind: "synthetic", text: "syn" }] },
        { text: "   ", skills: ["b", "c"], context: [{ kind: "context", text: "ctx", instructions: "do", metadata: { openchamberContext: { kind: "session", sessionId: "s1", title: "T" } } }] },
      ],
      composerText: "@build two $c $d",
      syntheticTexts: ["tail"],
    }, deps));
  });
});

describe("buildComposerContext", () => {
  test("every reference kind", () => {
    expect(m.buildComposerContext({
      inlineComments: [draft("file-quote"), draft("terminal", { terminalId: "t1" }), draft("chat-quote", { fileLabel: "" })],
      syntheticTexts: ["s1", ""],
      references: [
        { kind: "repository-issue", number: 1, title: "Bug", url: "https://x/1", contextText: "issue" },
        { kind: "repository-issue", provider: "github", number: 2, title: "Bug", url: "https://x/2", contextText: "issue" },
        { kind: "repository-discussion", provider: "github", number: 3, title: "Talk", url: "https://x/3", contextText: "talk" },
        { kind: "change-request", provider: "github", number: 4, title: "PR", url: "https://x/4", sourceLinks: [], context: "pr" },
        { kind: "change-request", provider: "gitlab", number: 5, title: "MR", url: "https://x/5", sourceLinks: ["a"], context: "mr" },
        { kind: "tracker-item", provider: "linear", identifier: "L-1", title: "T", url: "https://l/1", contextText: "t" },
        { kind: "tracker-item", provider: "jira", identifier: "J-1", title: "T", url: "https://j/1", instance: "acme", contextText: "t" },
        { kind: "guest", providerId: "g", id: "1", title: "G", url: "u", contextText: "g" },
        { kind: "guest", providerId: "g", id: "2", title: "G", url: "u", contextText: "g", thread: "pull", data: { n: [1, null] } },
        { kind: "session", sessionId: "s", title: "S", contextText: "c" },
        { kind: "session", sessionId: "s", title: "S", contextText: "c", messageId: "m" },
        { kind: "session-message", sessionId: "s", messageId: "m", sessionTitle: "S", excerpt: "e", contextText: "c" },
        { kind: "shared-page", receivedId: null, host: "h", title: "P", opened: false, contextText: "c" },
        { kind: "unknown" },
      ],
    }));
  });
});

describe("selectComposerQueue and queuedContextToParts", () => {
  test("scheduled tasks drop out only when present", () => {
    const plain = [{ id: "a" }, { id: "b" }];
    expect(m.selectComposerQueue(plain) === plain);
    expect(m.selectComposerQueue([{ id: "a", scheduledTask: { id: "t" } }, { id: "b" }]));
    expect(m.selectComposerQueue([]));
  });
  test("context parts", () => {
    expect(m.queuedContextToParts([]));
    expect(m.queuedContextToParts([{ kind: "synthetic", text: "s" }, { kind: "context", text: "c", instructions: "", metadata: {} }]));
  });
});

describe("expandCommentSnippets", () => {
  test("keeps drafts the expansion leaves alone or fails on", async () => {
    const drafts = [draft("file", { text: "" }), draft("file", { text: "same" }), draft("file", { text: "grow" }), draft("file", { text: "fail" })];
    const out = await m.expandCommentSnippets(drafts, async (text) => {
      if (text === "fail") throw new Error("nope");
      return text === "grow" ? "grown" : text;
    });
    expect(out.map((entry, index) => [entry === drafts[index], entry.text]));
  });
});
