import "../../src/host/install";

import { beforeEach, describe, expect, test } from "nsh/test";

import { CONTEXT_METADATA_KEY, readContextPart } from "@/lib/messages/contextParts";
import { useInlineCommentDraftStore, type InlineCommentDraft, type InlineCommentSource } from "@/stores/useInlineCommentDraftStore";

import {
  deliverWithContext,
  moveComposerContext,
  takeComposerContext,
  type ContextNote,
} from "../../src/app/composer/composer-context";
import { createLiveDrafts } from "../../src/chat/live-drafts";
import { getRuntimeKey } from "../../src/state/runtime-switch";

const TARGET = { directory: "/work/app", sessionKey: "ses_1" };
const OTHER = { directory: "/work/app", sessionKey: "ses_2" };

type Added = Omit<InlineCommentDraft, "id" | "createdAt" | "sessionKey">;

const draft = (source: InlineCommentSource, extra: Partial<Added> = {}): Added => ({
  source,
  fileLabel: "src/app.ts",
  startLine: 3,
  endLine: 5,
  code: "const answer = 41",
  language: "ts",
  text: `about ${source}`,
  ...extra,
});

const SOURCES = {
  diff: { added: draft("diff", { side: "modified" }), kind: "code-comment", says: ["src/app.ts", "lines 3-5 (modified)", "const answer = 41", "about diff"] },
  file: { added: draft("file"), kind: "code-comment", says: ["src/app.ts", "lines 3-5", "const answer = 41", "about file"] },
  plan: { added: draft("plan"), kind: "code-comment", says: ["src/app.ts", "lines 3-5", "const answer = 41", "about plan"] },
  "file-quote": { added: draft("file-quote"), kind: "file-quote", says: ["src/app.ts", "lines 3-5", "> const answer = 41", "about file-quote"] },
  "chat-quote": { added: draft("chat-quote", { fileLabel: "msg_1" }), kind: "chat-quote", says: ["> const answer = 41", "about chat-quote"] },
  terminal: { added: draft("terminal", { terminalId: "t1", fileLabel: "zsh" }), kind: "terminal", says: ["<terminal_context>", "zsh", "const answer = 41"] },
  "preview-annotation": { added: draft("preview-annotation"), kind: "browser-annotation", says: ["const answer = 41", "about preview-annotation"] },
  "pr-comment": { added: draft("pr-comment"), kind: "pr-comment", says: ["src/app.ts", "const answer = 41", "about pr-comment"] },
  "pr-check": { added: draft("pr-check"), kind: "pr-check", says: ["src/app.ts", "const answer = 41", "about pr-check"] },
} satisfies Record<InlineCommentSource, { added: Added; kind: string; says: string[] }>;

const store = () => useInlineCommentDraftStore.getState();
const texts = (target: typeof TARGET) => store().getDrafts(target).map((item) => item.text);

const recorder = () => {
  const order: string[] = [];
  const notes: ContextNote[] = [];
  return {
    order,
    notes,
    post: async (note: ContextNote) => {
      notes.push(note);
      order.push("note");
    },
    prompt: async () => {
      order.push("prompt");
    },
  };
};

beforeEach(() => useInlineCommentDraftStore.setState({ drafts: {} }));

describe("the comments a send carries", () => {
  for (const [source, { added, kind, says }] of Object.entries(SOURCES)) {
    test(`a ${source} comment reaches the agent ahead of the prompt, as React's context message`, async () => {
      store().addDraft(TARGET, added);
      const server = recorder();
      await deliverWithContext({ context: takeComposerContext(TARGET), sessionId: "ses_1", directory: "/work/app", prompt: server.prompt }, server.post);
      expect(server.order).toEqual(["note", "prompt"]);
      const [note] = server.notes;
      expect({ session: note.sessionId, directory: note.directory, runtime: note.runtimeKey }).toEqual({
        session: "ses_1", directory: "/work/app", runtime: getRuntimeKey(),
      });
      for (const words of says) expect(note.text).toContain(words);
      expect(readContextPart({ type: "text", metadata: note.metadata })?.kind).toBe(kind);
      expect(note.metadata[CONTEXT_METADATA_KEY]).toBeDefined();
      expect(texts(TARGET)).toEqual([]);
    });
  }

  test("several comments go out in the order they were added, each in its own message", async () => {
    store().addDraft(TARGET, draft("file", { text: "first" }));
    store().addDraft(TARGET, draft("chat-quote", { text: "second" }));
    const server = recorder();
    await deliverWithContext({ context: takeComposerContext(TARGET), sessionId: "ses_1", directory: null, prompt: server.prompt }, server.post);
    expect(server.order).toEqual(["note", "note", "prompt"]);
    expect(server.notes[0].text).toContain("first");
    expect(server.notes[1].text).toContain("second");
  });

  test("without comments only the prompt goes out", async () => {
    const server = recorder();
    await deliverWithContext({ context: takeComposerContext(TARGET), sessionId: "ses_1", directory: null, prompt: server.prompt }, server.post);
    expect(server.order).toEqual(["prompt"]);
  });

  test("a comment the server refused holds the prompt back", async () => {
    store().addDraft(TARGET, draft("file"));
    const server = recorder();
    const context = takeComposerContext(TARGET);
    await expect(deliverWithContext({ context, sessionId: "ses_1", directory: null, prompt: server.prompt }, () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect(server.order).toEqual([]);
  });

  test("a failed send restores every comment once, however often it is asked to", () => {
    store().addDraft(TARGET, draft("file", { text: "first" }));
    store().addDraft(TARGET, draft("diff", { text: "second" }));
    const context = takeComposerContext(TARGET);
    expect(texts(TARGET)).toEqual([]);
    context.restore();
    context.restore();
    expect(texts(TARGET)).toEqual(["first", "second"]);
  });

  test("a restored comment the user then removes stays removed", () => {
    const id = store().addDraft(TARGET, draft("file"));
    const context = takeComposerContext(TARGET);
    context.restore();
    if (id) store().removeDraft(TARGET, id);
    context.restore();
    expect(texts(TARGET)).toEqual([]);
  });

  test("a comment added while the send is out stays, and a failure adds the sent ones to it", () => {
    store().addDraft(TARGET, draft("file", { text: "sent" }));
    const context = takeComposerContext(TARGET);
    store().addDraft(TARGET, draft("file", { text: "added later" }));
    expect(context.parts).toHaveLength(1);
    expect(texts(TARGET)).toEqual(["added later"]);
    context.restore();
    expect([...texts(TARGET)].sort()).toEqual(["added later", "sent"]);
  });

  test("another session's comments are neither sent nor cleared nor restored over", () => {
    store().addDraft(TARGET, draft("file", { text: "mine" }));
    store().addDraft(OTHER, draft("file", { text: "theirs" }));
    const context = takeComposerContext(TARGET);
    expect(context.parts).toHaveLength(1);
    expect(context.parts[0].text).toContain("mine");
    expect(texts(OTHER)).toEqual(["theirs"]);
    context.restore();
    expect(texts(OTHER)).toEqual(["theirs"]);
  });

  test("no target takes nothing", () => {
    store().addDraft(TARGET, draft("file", { text: "mine" }));
    expect(takeComposerContext(null).parts).toEqual([]);
    expect(texts(TARGET)).toEqual(["mine"]);
  });

  test("a failed send does not restore comments the server already accepted", async () => {
    store().addDraft(TARGET, draft("file", { text: "first" }));
    store().addDraft(TARGET, draft("diff", { text: "second" }));
    const context = takeComposerContext(TARGET);
    let count = 0;
    await expect(deliverWithContext(
      { context, sessionId: "ses_1", directory: "/work/app", prompt: async () => undefined },
      async () => {
        count += 1;
        if (count === 2) throw new Error("second failed");
      },
    )).rejects.toThrow("second failed");
    context.restore();
    expect(texts(TARGET)).toEqual(["second"]);
  });

  test("when every comment was accepted before the prompt failed, restore puts none back", async () => {
    store().addDraft(TARGET, draft("file", { text: "first" }));
    const context = takeComposerContext(TARGET);
    await expect(deliverWithContext(
      { context, sessionId: "ses_1", directory: "/work/app", prompt: () => Promise.reject(new Error("prompt failed")) },
      async () => undefined,
    )).rejects.toThrow("prompt failed");
    context.restore();
    expect(texts(TARGET)).toEqual([]);
  });

  test("restoring to a created session moves only undelivered comments into it", async () => {
    const from = { directory: "/work/app", sessionKey: "draft" };
    const created = { directory: "/work/wt", sessionKey: "ses_new" };
    store().addDraft(from, draft("file", { text: "first" }));
    store().addDraft(from, draft("diff", { text: "second" }));
    const context = takeComposerContext(from);
    let count = 0;
    await expect(deliverWithContext(
      { context, sessionId: created.sessionKey, directory: created.directory, prompt: async () => undefined },
      async () => {
        count += 1;
        if (count === 2) throw new Error("second failed");
      },
    )).rejects.toThrow("second failed");
    context.restore(created);
    expect(texts(from)).toEqual([]);
    expect(texts(created)).toEqual(["second"]);
  });

  test("comments added while a new session starts follow the typed text into it", () => {
    const from = { directory: "/work/app", sessionKey: "draft" };
    store().addDraft(from, draft("file", { text: "added later" }));
    moveComposerContext(from, TARGET, "another-runtime");
    expect(texts(from)).toEqual(["added later"]);
    moveComposerContext(from, TARGET, getRuntimeKey());
    expect(texts(from)).toEqual([]);
    expect(texts(TARGET)).toEqual(["added later"]);
  });
});

test("a failed send that carried only comments still shows its error", () => {
  const drafts = createLiveDrafts();
  const token = drafts.sent("ses_1");
  if (token === null) throw new Error("no send token");
  expect(drafts.failed("ses_1", { text: "", attachments: [] }, "down", token)).toEqual({ text: "", attachments: [] });
  expect(drafts.error("ses_1")).toBe("down");
});

test("moving a failed draft carries its text and error notice to the target session", () => {
  const drafts = createLiveDrafts();
  const token = drafts.sent("draft");
  if (token === null) throw new Error("no send token");
  drafts.failed("draft", { text: "retry me", attachments: [] }, "down", token);
  drafts.move("draft", "ses_new");
  expect(drafts.draft("draft").text).toBe("");
  expect(drafts.error("draft")).toBe(null);
  expect(drafts.draft("ses_new").text).toBe("retry me");
  expect(drafts.error("ses_new")).toBe("down");
});

test("moving a failed comments-only draft still carries its error notice", () => {
  const drafts = createLiveDrafts();
  const token = drafts.sent("draft");
  if (token === null) throw new Error("no send token");
  drafts.failed("draft", { text: "", attachments: [] }, "down", token);
  drafts.move("draft", "ses_new");
  expect(drafts.error("draft")).toBe(null);
  expect(drafts.error("ses_new")).toBe("down");
});
