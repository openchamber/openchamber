import "../../../../../../src/host/install";

import { describe, expect, test } from "nsh/test";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import { createComposerText } from "@/components/chat/composer/state/composerText";
import { useComposerMobileActions } from "../../../../../../src/ported/components/chat/composer/input/useComposerMobileActions";
import { FakeComposerEditor } from "./composerEditorFake";

type Actions = ReturnType<typeof useComposerMobileActions>;
type Deps = Parameters<typeof useComposerMobileActions>[0];
type Search = { identity: string; initialQuery: string; olderRequest: number } | null;

type Options = {
    editor?: FakeComposerEditor | null;
    isMobile?: boolean;
    searchOpen?: boolean;
    openAutocomplete?: string | null;
    commentActive?: boolean;
    jumpTo?: unknown;
};

function setup(options: Options = {}) {
    let search: Search = options.searchOpen ? { identity: "draft-a", initialQuery: "", olderRequest: 0 } : null;
    const holds: boolean[] = [];
    const activeChanges: boolean[] = [];
    const applied: unknown[] = [];
    let confirmed = 0;
    let focusFramesCancelled = 0;
    let scheduled: (() => void) | null = null;
    const commentSubmit = () => {};
    const dictationState = { dictationSendEndRef: { current: null as (() => void) | null }, dictationSendInFlightRef: { current: false } };
    const identityRef = { current: "draft-a" };
    const attachMobileCommentRef = { current: null as (() => void) | null };
    const mobileShell = {
        holdDictationSend: (held: boolean) => { holds.push(held); },
        onDictationActiveChange: (active: boolean) => { activeChanges.push(active); },
    };
    const deps = {
        dictation: { markDictationSendConfirmed: () => { confirmed += 1; } },
        dictationState,
        autocompleteState: { openAutocomplete: options.openAutocomplete ?? null },
        largePasteState: { largeTextPasteOffer: null },
        historySearchState: {
            setPromptHistorySearch: (next: Search | ((current: Search) => Search)) => {
                search = typeof next === "function" ? next(search) : next;
            },
            promptHistorySearchOwner: null,
        },
        editorState: { composerRef: { current: options.editor ?? null } },
        draftText: { composerText: createComposerText("draft") },
        mobileShell: { mobileShell },
        preferences: { isMobile: options.isMobile ?? false },
        sessionScope: { activeRuntimeKey: "runtime-a", inputMode: "normal", isBtwActive: false, isBtwPanelVisible: false, attachedFiles: [] },
        inlineContext: { inlineDraftDirectory: "/repo", inlineDraftSessionKey: "ses_1", attachMobileCommentRef },
        draftHistory: {
            isPromptHistorySearchOpen: options.searchOpen ?? false,
            promptHistorySearchIdentity: "draft-a",
            cancelHistoryFocusFrame: () => { focusFramesCancelled += 1; },
            promptHistorySearchIdentityRef: identityRef,
            scheduleHistoryFocusFrame: (run: () => void) => { scheduled = run; },
            messageHistory: { jumpTo: () => options.jumpTo ?? null },
            applyHistoryValue: (value: unknown, caret: string) => { applied.push([value, caret]); },
        },
        useMobileCommentMode: () => ({ active: options.commentActive ?? false, draft: null, handlers: null, submit: commentSubmit }),
    } as unknown as Deps;
    let result: Actions | undefined;
    function Probe() {
        result = useComposerMobileActions(deps);
        return null;
    }
    const root = createHookRoot(null, null);
    return {
        holds, activeChanges, applied, dictationState, identityRef, attachMobileCommentRef, commentSubmit,
        search: () => search,
        confirmed: () => confirmed,
        focusFramesCancelled: () => focusFramesCancelled,
        runScheduled: () => scheduled?.(),
        mount: () => act(() => { root.render(createElement(Probe)); }),
        unmount: () => act(() => { root.unmount(); }),
        api: () => {
            if (!result) throw new Error("the probe has not rendered");
            return result;
        },
    };
}

const key = { defaultPrevented: false };

describe("useComposerMobileActions", () => {
    test("the dictation send end releases the in-flight flag and the mobile hold", async () => {
        const probe = setup({ isMobile: true });
        await probe.mount();
        probe.api().handleDictationSendStart();
        expect(probe.confirmed()).toBe(1);
        expect(probe.holds).toEqual([true]);
        probe.dictationState.dictationSendInFlightRef.current = true;
        probe.dictationState.dictationSendEndRef.current?.();
        expect(probe.dictationState.dictationSendInFlightRef.current).toBe(false);
        expect(probe.holds).toEqual([true, false]);
        expect(probe.attachMobileCommentRef.current).toBe(probe.commentSubmit);
        await probe.unmount();
    });

    test("dictation ending without a send in flight releases the hold, one in flight keeps it", async () => {
        const probe = setup();
        await probe.mount();
        probe.dictationState.dictationSendInFlightRef.current = true;
        probe.api().handleDictationActiveChange(false);
        expect(probe.holds).toEqual([]);
        probe.dictationState.dictationSendInFlightRef.current = false;
        probe.api().handleDictationActiveChange(false);
        expect(probe.activeChanges).toEqual([false, false]);
        expect(probe.holds).toEqual([false]);
        await probe.unmount();
    });

    test("the shortcut opens the search with the selected text while the composer holds the focus", async () => {
        const editor = new FakeComposerEditor("fix the build");
        editor.setSelection(4, 7);
        const probe = setup({ editor });
        await probe.mount();
        expect(probe.api().handlePromptHistoryShortcut(key)).toBe(false);
        expect(probe.search()).toBe(null);
        editor.focus();
        expect(probe.api().handlePromptHistoryShortcut(key)).toBe(true);
        expect(probe.search()).toEqual({ identity: "draft-a", initialQuery: "the", olderRequest: 0 });
        expect(probe.focusFramesCancelled()).toBe(1);
        await probe.unmount();
    });

    test("an open search asks for older entries instead", async () => {
        const probe = setup({ editor: new FakeComposerEditor(), searchOpen: true });
        await probe.mount();
        expect(probe.api().handlePromptHistoryShortcut(key)).toBe(true);
        expect(probe.search()).toEqual({ identity: "draft-a", initialQuery: "", olderRequest: 1 });
        await probe.unmount();
    });

    test("a handled key, an open list or a mobile comment leaves the shortcut alone", async () => {
        for (const [options, event] of [
            [{}, { defaultPrevented: true }],
            [{ openAutocomplete: "mention" }, key],
            [{ commentActive: true }, key],
        ] as const) {
            const editor = new FakeComposerEditor("x");
            editor.focus();
            const probe = setup({ ...options, editor });
            await probe.mount();
            expect(probe.api().handlePromptHistoryShortcut(event)).toBe(false);
            expect(probe.search()).toBe(null);
            await probe.unmount();
        }
    });

    test("dismissing refocuses the composer only if the draft is still the same", async () => {
        const editor = new FakeComposerEditor();
        const probe = setup({ editor, searchOpen: true });
        await probe.mount();
        probe.api().closePromptHistorySearch("dismiss");
        expect(probe.search()).toBe(null);
        probe.runScheduled();
        expect(editor.focused).toBe(1);
        probe.api().closePromptHistorySearch("dismiss");
        probe.identityRef.current = "draft-b";
        probe.runScheduled();
        expect(editor.focused).toBe(1);
        await probe.unmount();
    });

    test("picking a candidate applies the recalled entry at the end", async () => {
        const recalled = { text: "older", attachments: [] };
        const probe = setup({ searchOpen: true, jumpTo: recalled });
        await probe.mount();
        probe.api().pickPromptHistoryCandidate({ index: 2, value: recalled } as never);
        expect(probe.search()).toBe(null);
        expect(probe.applied).toEqual([[recalled, "end"]]);
        await probe.unmount();
    });
});
