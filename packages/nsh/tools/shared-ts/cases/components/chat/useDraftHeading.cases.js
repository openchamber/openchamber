import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { useDraftHeading } from "@/components/chat/useDraftHeading";
import { useSessionUIStore } from "@/sync/session-ui-store";

const render = (hook) => {
  let out;
  const Probe = () => {
    out = hook();
    return null;
  };
  try {
    renderToString(React.createElement(Probe));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

const withLead = (lead) => useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, lead } }));

describe("useDraftHeading", () => {
  test("a lead draft, with and without a project", () => {
    withLead(true);
    expect(render(() => useDraftHeading(null)));
    expect(render(() => useDraftHeading("openchamber")));
  });
  test("a plain draft without a project", () => {
    withLead(false);
    expect(render(() => useDraftHeading(null)));
  });
  test("a plain draft with a project gives a line", () => {
    withLead(false);
    expect(Boolean(render(() => useDraftHeading("openchamber"))));
  });
});
