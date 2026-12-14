import "../../../../../../src/host/install";

import { describe, expect, test } from "nsh/test";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import { createComposerText } from "@/components/chat/composer/state/composerText";
import { getComposerHostHeightLimit } from "@/components/chat/composer/editor/heightLimit";
import { useComposerEditorActions } from "../../../../../../src/ported/components/chat/composer/input/useComposerEditorActions";
import { FakeComposerEditor } from "./composerEditorFake";

type Actions = ReturnType<typeof useComposerEditorActions>;
type Deps = Parameters<typeof useComposerEditorActions>[0];

type Options = { editor?: FakeComposerEditor | null; text?: string; isMobile?: boolean; expanded?: boolean; btw?: boolean; btwSessionId?: string | null };

function setup(options: Options = {}) {
    const composerText = createComposerText(options.text ?? "");
    const opened: Array<string | null> = [];
    const queries: string[] = [];
    const aborted: Array<string | undefined> = [];
    const modes: string[] = [];
    let closed = 0;
    let abortPromptsCleared = 0;
    const dropState = {
        dropZoneRef: { current: null },
        suppressNextFileDropTextInsertRef: { current: false },
        pendingDroppedAbsolutePathsRef: { current: [] as string[] },
        suppressNextFileDropTextInsertTimeoutRef: { current: null as ReturnType<typeof setTimeout> | null },
        suppressNextFileMentionPasteRef: { current: false },
        suppressNextFileMentionPasteTimeoutRef: { current: null as ReturnType<typeof setTimeout> | null },
    };
    const shellTriggerNormalizationRef = { current: false };
    const deps = {
        preferences: { isMobile: options.isMobile ?? false, largeTextPasteBehavior: "attach" },
        expansion: { isComposerExpanded: options.expanded ?? false },
        largePasteScope: { getLargeTextPasteScope: () => null },
        autocompleteState: {
            openAutocomplete: null,
            autocompleteQuery: "",
            mentionCompletion: { isCompleted: () => false, clear: () => {}, applyChange: () => {} },
            setOpenAutocomplete: (kind: string | null) => { opened.push(kind); },
            setAutocompleteQuery: (query: string) => { queries.push(query); },
            completingMentionRef: { current: false },
            closeAutocomplete: () => { closed += 1; },
        },
        draftText: {
            composerText,
            setMessage: (text: string) => composerText.set(text),
            setEditorValueRevision: () => {},
            setInputMode: (mode: string) => { modes.push(mode); },
        },
        editorState: { composerRef: { current: options.editor ?? null }, shellTriggerNormalizationRef },
        dropState,
        column: { columnPinned: false },
        i18n: { t: (key: string) => key },
        largePasteState: { largeTextPasteGesture: { change: () => {} } },
        sessionScope: {
            clearAbortPrompt: () => { abortPromptsCleared += 1; },
            isBtwActive: options.btw ?? false,
            btwSessionId: options.btwSessionId ?? null,
            currentSessionId: "ses_main",
            abortCurrentOperation: async (target?: string) => { aborted.push(target); },
            pickSessionAgent: () => {},
            inputMode: "normal",
        },
        sessionLifecycle: { handleOpenMobilePanel: () => {} },
        selection: {
            currentProviderId: "p", currentModelId: "m", agents: [], currentAgentName: undefined,
            setAgent: () => {}, pinnedComposerSelection: null,
        },
        language: { pastedSessionIds: { applyChange: () => null }, linkPastedSessionId: async () => {}, setOpenSharedPageKey: () => {} },
        referenceDrafts: { receivedPageBases: [], updateLinkedReferences: () => {} },
        live: { takeShareLink: () => { throw new Error("these cases paste no share link"); } },
    } as unknown as Deps;
    let result: Actions | undefined;
    function Probe() {
        result = useComposerEditorActions(deps);
        return null;
    }
    const root = createHookRoot(null, null);
    return {
        composerText, opened, queries, aborted, modes, dropState, shellTriggerNormalizationRef,
        closed: () => closed,
        abortPromptsCleared: () => abortPromptsCleared,
        mount: () => act(() => { root.render(createElement(Probe)); }),
        unmount: () => act(() => { root.unmount(); }),
        api: () => {
            if (!result) throw new Error("the probe has not rendered");
            return result;
        },
    };
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("useComposerEditorActions", () => {
    test("inserting at the selection edits through the editor and opens the trigger the new text makes", async () => {
        const editor = new FakeComposerEditor("/re");
        const probe = setup({ editor });
        await probe.mount();
        probe.api().insertTextAtSelection("v");
        expect(editor.inserted).toEqual(["v"]);
        expect(probe.opened.at(-1)).toBe("command");
        expect(probe.queries.at(-1)).toBe("rev");
        probe.api().insertTextAtSelection("");
        expect(editor.inserted).toEqual(["v"]);
        await probe.unmount();
    });

    test("without an editor the text is appended to the draft", async () => {
        const probe = setup({ text: "/re" });
        await probe.mount();
        probe.api().insertTextAtSelection("v");
        expect(probe.composerText.get()).toBe("/rev");
        expect(probe.opened.at(-1)).toBe("command");
        await probe.unmount();
    });

    test("a leading ! switches to shell mode and strips it through the editor", async () => {
        const editor = new FakeComposerEditor("!ls", 3);
        const probe = setup({ editor });
        await probe.mount();
        probe.api().handleComposerChange({
            value: "!ls", selection: { start: 3, end: 3 }, changes: [], fromPaste: false, insertedText: "", fromValueProp: false,
        } as never);
        expect(probe.modes).toEqual(["shell"]);
        expect(editor.value).toBe("ls");
        expect(editor.selection.start).toBe(2);
        expect(probe.shellTriggerNormalizationRef.current).toBe(true);
        probe.api().handleComposerChange({
            value: "ls", selection: { start: 2, end: 2 }, changes: [], fromPaste: false, insertedText: "", fromValueProp: false,
        } as never);
        expect(probe.shellTriggerNormalizationRef.current).toBe(false);
        expect(probe.composerText.get()).toBe("ls");
        await probe.unmount();
    });

    test("a value set from the prop closes the autocomplete instead of resolving a trigger", async () => {
        const probe = setup({ editor: new FakeComposerEditor() });
        await probe.mount();
        probe.api().handleComposerChange({
            value: "/re", selection: { start: 3, end: 3 }, changes: [], fromPaste: false, insertedText: "", fromValueProp: true,
        } as never);
        expect(probe.composerText.get()).toBe("/re");
        expect(probe.closed()).toBe(1);
        expect(probe.opened).toEqual([]);
        await probe.unmount();
    });

    test("drop text and file mention paste suppression expire after 700 ms", async () => {
        const probe = setup();
        await probe.mount();
        probe.dropState.suppressNextFileDropTextInsertRef.current = true;
        probe.dropState.pendingDroppedAbsolutePathsRef.current = ["/repo/a.ts"];
        probe.api().scheduleDropTextSuppressionExpiry();
        probe.api().markFileMentionPasteSuppression();
        expect(probe.dropState.suppressNextFileMentionPasteRef.current).toBe(true);
        await wait(650);
        expect(probe.dropState.suppressNextFileDropTextInsertRef.current).toBe(true);
        await wait(100);
        expect(probe.dropState.suppressNextFileDropTextInsertRef.current).toBe(false);
        expect(probe.dropState.pendingDroppedAbsolutePathsRef.current).toEqual([]);
        expect(probe.dropState.suppressNextFileDropTextInsertTimeoutRef.current).toBe(null);
        expect(probe.dropState.suppressNextFileMentionPasteRef.current).toBe(false);
        expect(probe.dropState.suppressNextFileMentionPasteTimeoutRef.current).toBe(null);
        await probe.unmount();
    });

    test("unmounting clears pending suppression timers", async () => {
        const probe = setup();
        await probe.mount();
        probe.api().markFileMentionPasteSuppression();
        probe.api().scheduleDropTextSuppressionExpiry();
        await probe.unmount();
        expect(probe.dropState.suppressNextFileMentionPasteRef.current).toBe(false);
        expect(probe.dropState.suppressNextFileMentionPasteTimeoutRef.current).toBe(null);
        expect(probe.dropState.suppressNextFileDropTextInsertTimeoutRef.current).toBe(null);
    });

    test("abort clears the prompt and aborts the side chat's session when it has one", async () => {
        const main = setup();
        await main.mount();
        main.api().handleAbort();
        expect(main.abortPromptsCleared()).toBe(1);
        expect(main.aborted).toEqual(["ses_main"]);
        await main.unmount();
        const btw = setup({ btw: true, btwSessionId: "ses_btw" });
        await btw.mount();
        btw.api().handleAbort();
        expect(btw.aborted).toEqual(["ses_btw"]);
        await btw.unmount();
    });

    test("the placeholder is compact on phones, and on desktop once the unit reports it does not fit", async () => {
        const desktop = setup();
        await desktop.mount();
        expect(desktop.api().useCompactChatPlaceholder).toBe(false);
        await act(() => { desktop.api().handlePlaceholderFitChange(false); });
        expect(desktop.api().useCompactChatPlaceholder).toBe(true);
        await desktop.unmount();
        const phone = setup({ isMobile: true });
        await phone.mount();
        expect(phone.api().useCompactChatPlaceholder).toBe(true);
        await phone.unmount();
    });

    test("the dictation height limit follows the reported metrics while dictation content shows", async () => {
        const probe = setup();
        await probe.mount();
        const metrics = { lineHeight: 20, editorHeight: 60, renderedScrollHeight: 52 };
        await act(() => { probe.api().handleDictationHostMetrics(metrics); });
        expect(probe.api().dictationHeightLimit).toBe(null);
        await act(() => { probe.api().handleDictationContentHeightChange(120); });
        expect(probe.api().dictationHeightLimit).toBe(getComposerHostHeightLimit({ maxLinesHeight: 160, editorHeight: 60, renderedScrollHeight: 52, boundGapPx: 0 }));
        await act(() => { probe.api().handleDictationContentHeightChange(null); });
        expect(probe.api().dictationHeightLimit).toBe(null);
        await probe.unmount();
    });

    test("on phones the limit uses sixteen lines and the reported bound", async () => {
        const probe = setup({ isMobile: true });
        await probe.mount();
        await act(() => {
            probe.api().handleDictationContentHeightChange(400);
            probe.api().handleDictationHostMetrics({
                lineHeight: 20, editorHeight: 60, renderedScrollHeight: 52,
                bound: { boundHeight: 300, branchHeight: 120, hostHeight: 80 },
            });
        });
        expect(probe.api().dictationHeightLimit).toBe(getComposerHostHeightLimit({
            maxLinesHeight: 320, editorHeight: 60, renderedScrollHeight: 52,
            boundHeight: 300, branchHeight: 120, hostHeight: 80, boundGapPx: 4,
        }));
        await probe.unmount();
    });

    test("an expanded composer has no dictation height limit", async () => {
        const probe = setup({ expanded: true });
        await probe.mount();
        await act(() => {
            probe.api().handleDictationContentHeightChange(120);
            probe.api().handleDictationHostMetrics({ lineHeight: 20, editorHeight: 60, renderedScrollHeight: 52 });
        });
        expect(probe.api().dictationHeightLimit).toBe(null);
        expect(probe.api().autocompleteOverlayPosition).toBe(null);
        await probe.unmount();
    });
});
