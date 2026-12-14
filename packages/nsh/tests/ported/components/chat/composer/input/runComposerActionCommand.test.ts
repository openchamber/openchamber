import "../../../../../../src/host/install";

import { afterEach, describe, expect, test } from "nsh/test";

import { useSessionUIStore } from "@/sync/session-ui-store";
import { runComposerActionCommand } from "../../../../../../src/ported/components/chat/composer/input/runComposerActionCommand";
import { FakeComposerEditor } from "./composerEditorFake";

type Context = Parameters<typeof runComposerActionCommand>[0];

const original = useSessionUIStore.getState();

afterEach(() => {
    useSessionUIStore.setState({ handleSlashUndo: original.handleSlashUndo, handleSlashRedo: original.handleSlashRedo });
});

function context(name: string, options: { isMobile?: boolean; isBtwActive?: boolean } = {}) {
    const calls: string[] = [];
    const editor = new FakeComposerEditor("/" + name);
    const mentions = new Set(["src/a.ts"]);
    const value = {
        setMessage: (text: string) => calls.push(`message:${text}`),
        confirmedMentionsRef: { current: mentions },
        persistDraftImmediately: (_identity: unknown, text: string) => calls.push(`persist:${text}`),
        chatDraftIdentity: { runtimeKey: "r", directory: "/repo", sessionId: "ses_1" },
        messageHistory: { reset: () => calls.push("history-reset") },
        setPromptHistorySearch: () => calls.push("search-closed"),
        isBtwActive: options.isBtwActive ?? false,
        setExpandedInput: (expanded: boolean) => calls.push(`expanded:${expanded}`),
        isMobile: options.isMobile ?? false,
        composerRef: { current: editor },
        currentSessionId: "ses_1",
        scrollToBottom: () => calls.push("scrolled"),
        openTimelineDialog: () => calls.push("timeline"),
        setReviewDialogOpen: (open: boolean) => calls.push(`review:${open}`),
        currentProviderId: "p",
        currentModelId: "m",
        currentAgentName: "build",
        currentVariant: undefined,
        t: (key: string) => key,
        currentDirectory: "/repo",
        getSubmitErrorMessage: (_error: unknown, fallback: string) => fallback,
        commandPlan: { command: { name, argument: "" } },
        capturedSendConfig: undefined,
        restoreComposerText: () => calls.push("restored"),
        // Fork and compact are not among these cases.
        sessionActions: {},
    } as unknown as Context;
    return { value, calls, editor, mentions };
}

describe("runComposerActionCommand", () => {
    test("clears the draft, then opens the timeline", async () => {
        const { value, calls, mentions } = context("timeline");
        await runComposerActionCommand(value);
        expect(calls).toEqual(["message:", "persist:", "history-reset", "search-closed", "expanded:false", "timeline"]);
        expect(mentions.size).toBe(0);
    });

    test("a side chat keeps its expansion and a phone blurs the editor", async () => {
        const { value, calls, editor } = context("handoff-review", { isBtwActive: true, isMobile: true });
        await runComposerActionCommand(value);
        expect(calls).toEqual(["message:", "persist:", "history-reset", "search-closed", "review:true"]);
        expect(editor.blurred).toBe(1);
    });

    test("undo scrolls to the bottom once the store undid", async () => {
        useSessionUIStore.setState({ handleSlashUndo: async () => {} });
        const { value, calls } = context("undo");
        await runComposerActionCommand(value);
        expect(calls.at(-1)).toBe("scrolled");
    });

    test("a failed undo restores the draft and is swallowed", async () => {
        useSessionUIStore.setState({ handleSlashUndo: async () => { throw new Error("no"); } });
        const { value, calls } = context("undo");
        await runComposerActionCommand(value);
        expect(calls.at(-1)).toBe("restored");
        expect(calls).not.toContain("scrolled");
    });

    test("a failed redo restores the draft and rethrows", async () => {
        const failure = new Error("redo failed");
        useSessionUIStore.setState({ handleSlashRedo: async () => { throw failure; } });
        const { value, calls } = context("redo");
        let thrown: unknown = null;
        try {
            await runComposerActionCommand(value);
        } catch (error) {
            thrown = error;
        }
        expect(thrown).toBe(failure);
        expect(calls.at(-1)).toBe("restored");
    });
});
