import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/components/chat/chatColumnSession";

const render = (hook, wrap = (node) => node) => {
  let out;
  const Probe = () => {
    out = hook();
    return null;
  };
  try {
    renderToString(wrap(React.createElement(Probe)));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

const inColumn = (value) => (node) => React.createElement(m.ChatColumnSessionContext.Provider, { value }, node);
const inTranscript = (value) => (node) => React.createElement(m.ChatTranscriptDirectoryContext.Provider, { value }, node);
const withActions = (value) => (node) => React.createElement(m.ChatColumnActionsContext.Provider, { value }, node);
const column = { sessionId: "s1", directory: "/work/repo" };

// The main column's live session and expanded flag come from persisted stores, so only their
// shape is recorded; a column's own values are recorded whole.
describe("chatColumnSession", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("the column session comes from the nearest column", () => {
    expect([render(() => m.useChatColumnSession()), render(() => m.useChatColumnSession(), inColumn(column))]);
  });
  test("a column's selection wins over the live one", () => {
    expect(render(() => m.useChatSessionSelection(), inColumn(column)));
    expect(Object.keys(render(() => m.useChatSessionSelection())).sort());
  });
  test("the transcript directory prefers a nested one", () => {
    expect([
      render(() => m.useChatTranscriptDirectory(), inColumn(column)),
      render(() => m.useChatTranscriptDirectory(), (node) => inColumn(column)(inTranscript("/nested")(node))),
      render(() => m.useChatTranscriptDirectory(), (node) => inColumn(column)(inTranscript(null)(node))),
    ]);
  });
  test("the main column's actions", () => {
    const actions = render(() => m.useChatColumnActions());
    expect([actions.pinned, Object.keys(actions).sort()]);
  });
  test("a pinned column keeps its input collapsed", () => {
    const pinned = { pinned: true, openSession: () => {}, openTimelineDialog: () => {}, focusInput: () => {} };
    const input = render(() => m.useChatColumnExpandedInput(), withActions(pinned));
    expect([input.expanded, Object.keys(input).sort()]);
    expect(Object.keys(render(() => m.useChatColumnExpandedInput())).sort());
  });
});
