import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/components/chat/composer/state/useDictationOrigin";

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

const here = { runtimeKey: "local", directory: "/repo", sessionId: "s1" };
const there = { runtimeKey: "local", directory: "/repo", sessionId: "s2" };

const setup = (current, newSessionDraftId = null) => {
  const restored = [];
  let kept = 0;
  const originRef = { current: null };
  const controls = render(() => m.useDictationOrigin({
    originRef,
    newSessionDraftId,
    identity: current,
    restoreDraft: (identity, text, mentions) => restored.push([identity, text, mentions.size]),
    onKeptForOrigin: () => { kept += 1; },
  }));
  return { controls, originRef, restored, kept: () => kept };
};

describe("useDictationOrigin", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("a transcript for the same draft stays", () => {
    const { controls, originRef, restored, kept } = setup(here);
    expect(Object.keys(controls).sort());
    expect(controls.keepTranscriptForOrigin("text"));
    controls.markDictationStart();
    expect(originRef.current);
    expect([controls.keepTranscriptForOrigin("text"), originRef.current, restored, kept()]);
  });
  test("a transcript started elsewhere goes back to its draft", () => {
    const origin = setup(there);
    origin.controls.markDictationStart();
    const current = setup(here);
    current.originRef.current = origin.originRef.current;
    expect(current.controls.keepTranscriptForOrigin("   "));
    current.originRef.current = origin.originRef.current;
    expect([current.controls.keepTranscriptForOrigin("  said  "), current.restored, current.kept()]);
  });
  test("the same new-session draft and an origin without identity", () => {
    const current = setup({ ...here, sessionId: null }, 7);
    current.originRef.current = { newSessionDraftId: 7, identity: { ...there, sessionId: null, directory: "/moved" } };
    expect(current.controls.keepTranscriptForOrigin("x"));
    current.originRef.current = { newSessionDraftId: null, identity: null };
    expect([current.controls.keepTranscriptForOrigin("x"), current.restored]);
  });
  test("hasSendTargetMoved", () => {
    const { controls, originRef } = setup(here);
    expect(controls.hasSendTargetMoved());
    controls.markDictationStart();
    controls.markDictationSendConfirmed();
    expect(controls.hasSendTargetMoved());
    originRef.current = null;
    expect(controls.hasSendTargetMoved());
    const none = setup(null);
    none.controls.markDictationSendConfirmed();
    expect(none.controls.hasSendTargetMoved());
  });
  test("followMovedNewSessionDraft", () => {
    const ref = { current: null };
    m.followMovedNewSessionDraft(ref, { newSessionDraftId: 1, identity: here });
    expect(ref.current);
    ref.current = { newSessionDraftId: 1, identity: here };
    m.followMovedNewSessionDraft(ref, { newSessionDraftId: 1, identity: there });
    expect(ref.current);
    m.followMovedNewSessionDraft(ref, { newSessionDraftId: 2, identity: here });
    m.followMovedNewSessionDraft(ref, { newSessionDraftId: 1, identity: { ...here, runtimeKey: "remote" } });
    expect(ref.current);
    ref.current = { newSessionDraftId: null, identity: here };
    m.followMovedNewSessionDraft(ref, { newSessionDraftId: null, identity: there });
    expect(ref.current);
  });
});
