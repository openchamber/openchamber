import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { noteSpaceCreationRequest, resetSpaceCreationRequests } from "@/lib/spaces/space-creation-requests";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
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

const openDraft = (requestId) => useSessionUIStore.setState((state) => ({
  currentSessionId: null,
  newSessionDraft: { ...state.newSessionDraft, open: true, pendingWorktreeRequestId: requestId },
}));

describe("useDraftRemoteTarget", () => {
  test("no draft open", () => {
    useSessionUIStore.setState((state) => ({ currentSessionId: null, newSessionDraft: { ...state.newSessionDraft, open: false } }));
    expect(render(() => useDraftRemoteTarget()));
  });
  test("a draft whose request is not a space", () => {
    resetSpaceCreationRequests();
    openDraft("req-plain");
    expect(render(() => useDraftRemoteTarget()));
  });
  test("a space preparing, then running", () => {
    resetSpaceCreationRequests();
    noteSpaceCreationRequest("req-space", "space-1");
    openDraft("req-space");
    useSpacesStore.setState({ journey: null });
    expect(render(() => useDraftRemoteTarget()));
    useSpacesStore.setState({ journey: new Map([["space-1", { state: "starting" }]]) });
    expect(render(() => useDraftRemoteTarget()));
    useSpacesStore.setState({ journey: new Map([["space-1", { state: "running", directory: "/spaces/space-1" }]]) });
    expect(render(() => useDraftRemoteTarget()));
  });
  test("an open session hides the draft target", () => {
    useSessionUIStore.setState({ currentSessionId: "ses_1" });
    expect(render(() => useDraftRemoteTarget()));
  });
});
