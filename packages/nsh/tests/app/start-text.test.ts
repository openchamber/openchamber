import "../../src/host/install";

import { afterEach, beforeEach, expect, test } from "nsh/test";

import { clearLastActiveSession, persistLastActiveSession } from "@/sync/last-session-cache";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createStartText, typedSince } from "../../src/app/composer/start-text";
import { createLiveDrafts } from "../../src/chat/live-drafts";
import { getRuntimeKey, switchRuntimeEndpoint } from "../../src/state/runtime-switch";

const LAST = "ses_last";
const store = () => useSessionUIStore.getState();

beforeEach(() => {
  persistLastActiveSession(getRuntimeKey(), { sessionId: LAST, directory: "/repo" });
  useSessionUIStore.setState({ currentSessionId: null });
  store().openNewSessionDraft({ automatic: true });
});
afterEach(() => clearLastActiveSession(getRuntimeKey()));

function start(saved = "") {
  const drafts = createLiveDrafts();
  if (saved) drafts.edit("draft", saved, []);
  const startText = createStartText(drafts);
  const shows = (id: string, from?: string) => startText.showsDraft(id, () => { if (from) drafts.move(from, id); });
  const opens = (chat: string) => {
    useSessionUIStore.setState({ currentSessionId: chat });
    return startText.showsChat(chat, chat);
  };
  shows("draft");
  return { drafts, shows, opens, texts: (...ids: string[]) => ids.map((id) => drafts.draft(id).text) };
}

test("text typed before the last chat opens is in that chat, and the new chat is left empty", () => {
  const { drafts, opens, texts } = start();
  drafts.edit("draft", "send me now", []);
  expect(opens(LAST)).toBe(true);
  expect(texts("draft", LAST)).toEqual(["", "send me now"]);
});

test("an older unsent new chat stays where it was, only what was typed now moves", () => {
  const { drafts, opens, texts } = start("old idea");
  drafts.edit("draft", "old idea and more", []);
  expect(opens(LAST)).toBe(true);
  expect(texts("draft", LAST)).toEqual(["old idea", "and more"]);

  const replaced = start("old idea");
  replaced.drafts.edit("draft", "send me now", []);
  expect(replaced.opens(LAST)).toBe(true);
  expect(replaced.texts("draft", LAST)).toEqual(["old idea", "send me now"]);
});

test("an older unsent new chat that nobody touched moves nothing", () => {
  const { opens, texts } = start("old idea");
  expect(opens(LAST)).toBe(false);
  expect(texts("draft", LAST)).toEqual(["old idea", ""]);
});

test("what was typed goes on right after the chat's own unsent text", () => {
  const { drafts, opens, texts } = start();
  drafts.edit(LAST, "half a reply", []);
  drafts.edit("draft", "send me now", []);
  opens(LAST);
  expect(texts(LAST)).toEqual(["half a replysend me now"]);
});

test("a chat the reader picks instead takes nothing, nor does a later chat", () => {
  const { drafts, opens, texts } = start();
  drafts.edit("draft", "for a new chat", []);
  expect(opens("ses_picked")).toBe(false);
  expect(opens(LAST)).toBe(false);
  expect(texts("draft", "ses_picked", LAST)).toEqual(["for a new chat", "", ""]);
});

test("a new chat the reader opens keeps its text", () => {
  const { drafts, shows, opens, texts } = start();
  store().openNewSessionDraft();
  shows("own");
  drafts.edit("own", "for a new chat", []);
  expect(opens(LAST)).toBe(false);
  expect(texts("own", LAST)).toEqual(["for a new chat", ""]);
});

test("a new chat in the start's own slot keeps its text when the last chat opens after it", () => {
  const { drafts, opens, texts } = start();
  store().openNewSessionDraft();
  drafts.edit("draft", "for a new chat", []);
  store().closeNewSessionDraft();
  expect(opens(LAST)).toBe(false);
  expect(texts("draft", LAST)).toEqual(["for a new chat", ""]);
});

test("text follows the start's draft to its folder and to a draft that replaces it", () => {
  const moved = start("old idea");
  moved.drafts.edit("draft", "old idea now", []);
  moved.shows("folder", "draft");
  expect(moved.opens(LAST)).toBe(true);
  expect(moved.texts("draft", "folder", LAST)).toEqual(["", "old idea", "now"]);

  const replaced = start();
  replaced.drafts.edit("draft", "send me", []);
  replaced.shows("second");
  expect(replaced.texts("draft", "second")).toEqual(["", "send me"]);
  replaced.drafts.edit("second", "send me now", []);
  expect(replaced.opens(LAST)).toBe(true);
  expect(replaced.texts("second", LAST)).toEqual(["", "send me now"]);
});

test("a space typed last stays, an edit inside an older text is no new text, a replaced text is", () => {
  const typed = (before: string, now: string) => typedSince({ text: before, attachments: [] }, { text: now, attachments: [] }).text;
  expect(typed("old idea", "old idea send ")).toBe("send ");
  expect(typed("", "send ")).toBe("send ");
  expect(typed("old idea", "old big idea")).toBe("");
  expect(typed("old idea", "old ide")).toBe("");
  expect(typed("old idea", "")).toBe("");
  expect(typed("send report", "s")).toBe("s");
});

test("the last chat opened long after the start takes nothing", () => {
  const { drafts, opens, texts } = start();
  drafts.edit("draft", "for a new chat", []);
  const now = Date.now;
  Date.now = () => now() + 60_000;
  try { expect(opens(LAST)).toBe(false); } finally { Date.now = now; }
  expect(texts("draft", LAST)).toEqual(["for a new chat", ""]);
});

test("text typed for one server never reaches another", () => {
  const before = getRuntimeKey();
  switchRuntimeEndpoint({ apiBaseUrl: "http://first.test", runtimeKey: "first" });
  try {
    const { drafts, shows, texts } = start();
    drafts.edit("draft", "for the first server", []);
    switchRuntimeEndpoint({ apiBaseUrl: "http://other.test", runtimeKey: "other" });
    shows("other");
    expect(texts("draft", "other")).toEqual(["for the first server", ""]);
  } finally { switchRuntimeEndpoint({ apiBaseUrl: "", runtimeKey: before }); }
});

test("a new chat the reader opens starts empty even for a composer that hears of it first", () => {
  let hears = () => {};
  const stop = useSessionUIStore.subscribe((state, previous) => {
    if (state.newSessionDraft.draftId !== previous.newSessionDraft.draftId) hears();
  });
  const { drafts, shows, texts } = start();
  drafts.edit("draft", "typed at the start", []);
  hears = () => shows("own");
  store().openNewSessionDraft();
  stop();
  expect(texts("draft", "own")).toEqual(["typed at the start", ""]);
});
