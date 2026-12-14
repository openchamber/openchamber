import "../../../../../../src/host/install";

import { afterEach, beforeEach, describe, expect, test } from "nsh/test";
import React from "react";

import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import { readChatDraft, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";
import { createComposerText } from "@/components/chat/composer/state/composerText";
import { useComposerDraft } from "@/components/chat/composer/state/useComposerDraft";
import { followMovedNewSessionDraft, type DictationOrigin } from "@/components/chat/composer/state/useDictationOrigin";
import { useComposerDictation } from "../../../../../../src/ported/components/chat/composer/input/useComposerDictation";

// packages/ui's useComposerDictation.test.tsx, without installHookTestDom: the hooks layer's
// createHookRoot(null, null) renders the probe with no DOM, and the window seam answers useComposerDraft's
// visibility and pagehide listeners.

const inA: ChatDraftIdentity = { runtimeKey: "runtime-a", directory: "/repo/a", sessionId: "draft:work-7" };
const inB: ChatDraftIdentity = { ...inA, directory: "/repo/b" };
const newSessionDraft = { ...useSessionUIStore.getState().newSessionDraft, draftId: 7, open: true };

const composerText = createComposerText("");
const sent: Array<string | undefined> = [];
let released = 0;
let dictation: ReturnType<typeof useComposerDictation>;
let root: ReturnType<typeof createHookRoot>;

const setMessage = (text: string) => { composerText.set(text); };
const handleSubmitRef = { current: async (options?: { presetText?: string }) => { sent.push(options?.presetText); } };
const composerRef = { current: null };
const dictationOriginRef = React.createRef<DictationOrigin>();
const dictationState = {
    dictationOriginRef,
    dictationSendInFlightRef: { current: false },
    dictationSendEndRef: { current: () => { released += 1; } },
};

let identity: ChatDraftIdentity = inA;

function Probe() {
    const confirmedMentionsRef = React.useRef(new Set<string>());
    const { restoreDraft } = useComposerDraft({
        text: composerText, setMessage, confirmedMentionsRef, identity,
        initialDraft: { text: "", identity: inA },
        newSessionDraftId: newSessionDraft.draftId,
        onNewSessionDraftMoved: (moved) => followMovedNewSessionDraft(dictationOriginRef, moved),
    });
    dictation = useComposerDictation({
        draftText: { composerText, setMessage },
        i18n: { t: (key) => key },
        dictationState,
        editorState: { composerRef },
        draftHistory: { restoreDraft },
        sendHandlers: { handleSubmitRef },
        sessionScope: {
            chatDraftIdentity: identity, currentSessionId: null, isBtwActive: false,
            newSessionDraft, newSessionDraftOpen: true,
        },
    });
    return null;
}

const render = (next: ChatDraftIdentity) => act(() => { identity = next; root.render(createElement(Probe, {})); });

beforeEach(async () => {
    getDeferredSafeStorage().removeItem("openchamber.chatDrafts.v2");
    root = createHookRoot(null, null);
    composerText.set("");
    sent.length = 0;
    released = 0;
    await render(inA);
    composerText.set("typed");
});

afterEach(async () => {
    await act(() => { root.unmount(); });
});

describe("insert and send for a moved new-session draft", () => {
    test("a move after confirming keeps the transcript in the draft without sending", async () => {
        dictation.markDictationStart();
        dictation.markDictationSendConfirmed();
        await render(inB);
        await act(() => { dictation.handleDictationInsertAndSend("dictated"); });

        expect(sent).toEqual([]);
        expect(composerText.get()).toBe("typed dictated ");
        expect(released).toBe(1);
        await act(() => { root.render(null); });
        expect(readChatDraft(inB).text).toBe("typed dictated ");
        expect(readChatDraft(inA).text).toBe("");
    });

    test("a move away and back after confirming still keeps the transcript unsent", async () => {
        dictation.markDictationStart();
        dictation.markDictationSendConfirmed();
        await render(inB);
        await render(inA);
        await act(() => { dictation.handleDictationInsertAndSend("dictated"); });

        expect(sent).toEqual([]);
        expect(composerText.get()).toBe("typed dictated ");
        expect(released).toBe(1);
    });

    test("a move before confirming sends to the new project", async () => {
        dictation.markDictationStart();
        await render(inB);
        dictation.markDictationSendConfirmed();
        await act(async () => { dictation.handleDictationInsertAndSend("dictated"); });

        expect(sent).toEqual(["typed dictated "]);
        expect(released).toBe(1);
    });

    test("an earlier confirmation does not hold a later dictation", async () => {
        dictation.markDictationStart();
        dictation.markDictationSendConfirmed();
        await render(inB);
        await act(() => { dictation.handleDictationInsertAndSend("first"); });
        dictation.markDictationStart();
        dictation.markDictationSendConfirmed();
        await act(async () => { dictation.handleDictationInsertAndSend("second"); });

        expect(sent).toEqual(["typed first second "]);
    });
});
