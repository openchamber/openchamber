import "../../../../../../src/host/install";

import { describe, expect, test } from "nsh/test";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import type { ComposerEditorHandle } from "../../../../../../src/ported/components/chat/composer/input/useComposerEditorState";
import { useComposerFocus, type ComposerFocusPlacement } from "../../../../../../src/ported/components/chat/composer/input/useComposerFocus";

type Case = {
    active?: boolean;
    sessionId?: string | null;
    isMobile?: boolean;
    pinned?: boolean;
    placement?: ComposerFocusPlacement;
};

let focused = 0;
const panels: Array<string | null> = [];
const handle = { focus: () => { focused += 1; } } as unknown as ComposerEditorHandle;
const composerRef = { current: handle };
const composerFormRef = { current: null };
const setMobileControlsPanel = (panel: string | null) => { panels.push(panel); };

let probeCase: Case = {};

function Probe() {
    const { active = true, sessionId = "ses_1", isMobile = false, pinned = false, placement } = probeCase;
    useComposerFocus({
        props: { active },
        sessionScope: { currentSessionId: sessionId },
        preferences: { isMobile },
        column: { columnPinned: pinned },
        editorState: { composerRef, composerFormRef },
        mobilePanels: { setMobileControlsPanel: setMobileControlsPanel as never },
        focusPlacement: placement,
    });
    return null;
}

const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

async function run(value: Case) {
    focused = 0;
    panels.length = 0;
    const root = createHookRoot(null, null);
    probeCase = value;
    await act(() => { root.render(createElement(Probe, {})); });
    await wait();
    await act(() => { root.unmount(); });
    return focused;
}

describe("useComposerFocus", () => {
    test("focuses the composer of an active desktop session on the next turn", async () => {
        expect(await run({})).toBe(1);
    });

    test("does not focus when inactive, without a session or on a phone", async () => {
        expect(await run({ active: false })).toBe(0);
        expect(await run({ sessionId: null })).toBe(0);
        expect(await run({ isMobile: true })).toBe(0);
    });

    test("a pinned column takes the focus only while the focus is inside it", async () => {
        expect(await run({ pinned: true })).toBe(0);
        expect(await run({ pinned: true, placement: { insideChatColumn: () => false, inSessionRenameForm: () => false } })).toBe(0);
        expect(await run({ pinned: true, placement: { insideChatColumn: () => true, inSessionRenameForm: () => false } })).toBe(1);
    });

    test("a focused session rename form keeps the focus", async () => {
        expect(await run({ placement: { insideChatColumn: () => true, inSessionRenameForm: () => true } })).toBe(0);
    });

    test("an unmount before the next turn cancels the focus", async () => {
        focused = 0;
        const root = createHookRoot(null, null);
        probeCase = {};
        await act(() => { root.render(createElement(Probe, {})); });
        await act(() => { root.unmount(); });
        await wait();
        expect(focused).toBe(0);
    });

    test("closes the mobile controls panel on desktop only", async () => {
        await run({});
        expect(panels).toEqual([null]);
        await run({ isMobile: true });
        expect(panels).toEqual([]);
    });
});
