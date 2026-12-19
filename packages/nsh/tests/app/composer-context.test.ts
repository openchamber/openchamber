import "../../src/host/install";

import { beforeEach, describe, expect, test } from "nsh/test";

import { CONTEXT_METADATA_KEY } from "@/lib/messages/contextParts";
import { useInlineCommentDraftStore, type InlineCommentDraft, type InlineCommentSource } from "@/stores/useInlineCommentDraftStore";

import {
  contextItems,
  moveComposerContext,
  takeComposerContext,
  type ComposerContext,
  type ContextItem,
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

/** Sends as packages/ui's client does: each item in order, then the prompt; `post` answers for the server. */
const deliver = async (context: ComposerContext, post: (item: ContextItem) => void = () => undefined, prompt: () => void = () => undefined) => {
  for (const item of await contextItems(context)) {
    post(item);
    context.delivered(item.id);
  }
  prompt();
};

beforeEach(() => useInlineCommentDraftStore.setState({ drafts: {} }));

describe("the comments a send carries", () => {
  for (const [source, { added, kind, says }] of Object.entries(SOURCES)) {
    test(`a ${source} comment reaches the agent ahead of the prompt, as React's context message`, async () => {
      store().addDraft(TARGET, added);
      const [item, ...rest] = await contextItems(takeComposerContext(TARGET));
      expect(rest).toEqual([]);
      for (const words of says) expect(item.text).toContain(words);
      expect(item.metadata?.[CONTEXT_METADATA_KEY].kind).toBe(kind);
      expect(texts(TARGET)).toEqual([]);
    });
  }

  test("several comments go out in the order they were added, each in its own message", async () => {
    store().addDraft(TARGET, draft("file", { text: "first" }));
    store().addDraft(TARGET, draft("chat-quote", { text: "second" }));
    const items = await contextItems(takeComposerContext(TARGET));
    expect(items).toHaveLength(2);
    expect(items[0].text).toContain("first");
    expect(items[1].text).toContain("second");
    expect(items[0].id < items[1].id).toBe(true);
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
    await expect(deliver(context, () => {
      count += 1;
      if (count === 2) throw new Error("second failed");
    })).rejects.toThrow("second failed");
    context.restore();
    expect(texts(TARGET)).toEqual(["second"]);
  });

  test("when every comment was accepted before the prompt failed, restore puts none back", async () => {
    store().addDraft(TARGET, draft("file", { text: "first" }));
    const context = takeComposerContext(TARGET);
    await expect(deliver(context, undefined, () => { throw new Error("prompt failed"); })).rejects.toThrow("prompt failed");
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
    await expect(deliver(context, () => {
      count += 1;
      if (count === 2) throw new Error("second failed");
    })).rejects.toThrow("second failed");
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
