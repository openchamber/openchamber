import "../../../../../../src/host/install";

import { describe, expect, test } from "nsh/test";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import { createComposerText } from "@/components/chat/composer/state/composerText";
import { withoutSnippetToken } from "@/lib/snippetNames";
import { useComposerCompletions } from "../../../../../../src/ported/components/chat/composer/input/useComposerCompletions";
import { FakeComposerEditor } from "./composerEditorFake";

type Completions = ReturnType<typeof useComposerCompletions>;
type Deps = Parameters<typeof useComposerCompletions>[0];

function setup(options: { editor?: FakeComposerEditor | null; text?: string; open?: string | null; query?: string; sessionId?: string | null } = {}) {
    const composerText = createComposerText(options.text ?? "");
    const composerRef = { current: options.editor ?? null };
    const completing: boolean[] = [];
    const completingMentionRef = { current: false };
    const confirmed = new Set<string>();
    const submitted: Array<string | undefined> = [];
    let closed = 0;
    if (options.editor) {
        const editor = options.editor;
        const replaceRange = editor.replaceRange.bind(editor);
        editor.replaceRange = (...args: Parameters<FakeComposerEditor["replaceRange"]>) => {
            completing.push(completingMentionRef.current);
            replaceRange(...args);
        };
    }
    const deps = {
        editorState: { composerRef },
        autocompleteState: {
            completingMentionRef,
            closeAutocomplete: () => { closed += 1; },
            openAutocomplete: options.open ?? null,
            autocompleteQuery: options.query ?? "",
        },
        draftText: {
            confirmedMentionsRef: { current: confirmed },
            composerText,
            setMessage: (text: string) => composerText.set(text),
            currentChatDraftIdentityRef: { current: null },
        },
        i18n: { t: (key: string) => key },
        mentionPaths: { toMentionPath: (path: string) => path.replace("/repo/", "") },
        language: { rememberSessionMentions: () => {} },
        referenceDrafts: { handleGuestAttach: () => {} },
        sessionScope: { currentSessionId: options.sessionId ?? null },
        sendHandlers: { handleSubmitRef: { current: async (request?: { presetText?: string }) => { submitted.push(request?.presetText); } } },
    } as unknown as Deps;
    let result: Completions | undefined;
    function Probe() {
        result = useComposerCompletions(deps);
        return null;
    }
    const root = createHookRoot(null, null);
    return {
        composerText, completing, confirmed, submitted, completingMentionRef,
        closed: () => closed,
        mount: () => act(() => { root.render(createElement(Probe)); }),
        unmount: () => act(() => { root.unmount(); }),
        api: () => {
            if (!result) throw new Error("the probe has not rendered");
            return result;
        },
    };
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("useComposerCompletions", () => {
    test("a picked file replaces the typed mention with its relative path while marking the completion", async () => {
        const editor = new FakeComposerEditor("open @sr");
        const probe = setup({ editor });
        await probe.mount();
        probe.api().handleFileSelect({ name: "a.ts", path: "/repo/src/a.ts", relativePath: " src/a.ts " });
        expect(editor.value).toBe("open @src/a.ts ");
        expect(probe.confirmed.has("src/a.ts")).toBe(true);
        expect(probe.completing).toEqual([true]);
        expect(probe.completingMentionRef.current).toBe(false);
        expect(editor.focused).toBe(1);
        expect(probe.closed()).toBe(1);
        await probe.unmount();
    });

    test("a file without a relative path falls back to its mention path, then its name", async () => {
        const editor = new FakeComposerEditor("@");
        const probe = setup({ editor });
        await probe.mount();
        probe.api().handleFileSelect({ name: "a.ts", path: "/repo/src/a.ts" });
        expect(editor.value).toBe("@src/a.ts ");
        await probe.unmount();
    });

    test("an agent is confirmed in lower case and inserted as typed", async () => {
        const editor = new FakeComposerEditor("ask @Bu");
        const probe = setup({ editor });
        await probe.mount();
        probe.api().handleAgentSelect("Build");
        expect(editor.value).toBe("ask @Build ");
        expect(probe.confirmed.has("build")).toBe(true);
        await probe.unmount();
    });

    test("without an editor a mention pick does nothing", async () => {
        const probe = setup({ text: "@x" });
        await probe.mount();
        probe.api().handleAgentSelect("build");
        expect(probe.composerText.get()).toBe("@x");
        expect(probe.closed()).toBe(0);
        await probe.unmount();
    });

    test("without an editor a skill pick rewrites the draft text", async () => {
        const probe = setup({ text: "run $de" });
        await probe.mount();
        probe.api().handleSkillSelect("deploy");
        expect(probe.composerText.get()).toBe("run $deploy ");
        expect(probe.closed()).toBe(1);
        await probe.unmount();
    });

    test("an emoji replaces the colon and its query before the caret", async () => {
        const editor = new FakeComposerEditor("hi :smi");
        const probe = setup({ editor, query: "smi" });
        await probe.mount();
        probe.api().handleEmojiSelect("😄");
        expect(editor.value).toBe("hi 😄 ");
        expect(editor.selection).toEqual({ start: 6, end: 6 });
        await probe.unmount();
    });

    test("/btw in a session submits at once instead of inserting", async () => {
        const editor = new FakeComposerEditor("/bt");
        const probe = setup({ editor, sessionId: "ses_1" });
        await probe.mount();
        probe.api().handleCommandSelect({ name: "btw" } as never);
        expect(probe.submitted).toEqual(["/btw"]);
        expect(editor.value).toBe("/bt");
        expect(probe.closed()).toBe(1);
        await probe.unmount();
    });

    test("a command replaces the draft and refocuses with the caret at the end on the next turns and after 60 ms", async () => {
        const editor = new FakeComposerEditor("/re", 1);
        const probe = setup({ editor });
        await probe.mount();
        probe.api().handleCommandSelect({ name: "review" } as never);
        expect(editor.value).toBe("/review ");
        expect(editor.focused).toBe(0);
        await wait(10);
        expect(editor.focused).toBe(2);
        editor.setSelection(0);
        await wait(70);
        expect(editor.focused).toBe(3);
        expect(editor.selection).toEqual({ start: 8, end: 8 });
        await probe.unmount();
    });

    test("the snippet draft text drops the typed snippet token only while the snippet list is open", async () => {
        const open = setup({ text: "note #tod", open: "snippet", query: "tod" });
        await open.mount();
        expect(open.api().snippetDraftText).toBe(withoutSnippetToken("note #tod", "tod"));
        await open.unmount();
        const closed = setup({ text: "note #tod", open: null, query: "tod" });
        await closed.mount();
        expect(closed.api().snippetDraftText).toBe(undefined);
        await closed.unmount();
    });
});
