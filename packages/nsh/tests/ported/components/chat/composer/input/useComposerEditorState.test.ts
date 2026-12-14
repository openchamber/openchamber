import "../../../../../../src/host/install";

import { describe, expect, test } from "nsh/test";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import { useComposerEditorState } from "../../../../../../src/ported/components/chat/composer/input/useComposerEditorState";

let state: ReturnType<typeof useComposerEditorState> | undefined;

function Probe() {
    state = useComposerEditorState();
    return null;
}

const current = () => {
    if (!state) throw new Error("the probe has not rendered");
    return state;
};

describe("useComposerEditorState", () => {
    test("starts with empty refs and keeps them and the view store across renders", async () => {
        const root = createHookRoot(null, null);
        await act(() => { root.render(createElement(Probe)); });
        const first = current();
        expect(first.composerRef.current).toBe(null);
        expect(first.composerFormRef.current).toBe(null);
        expect(first.cursorPosRef.current).toBe(0);
        expect(first.shellTriggerNormalizationRef.current).toBe(false);
        expect(first.composerViewStore).toEqual({ view: null, handlers: null, historyEmptiedForRevision: null });

        await act(() => { root.render(createElement(Probe)); });
        const second = current();
        expect(second.composerRef).toBe(first.composerRef);
        expect(second.composerFormRef).toBe(first.composerFormRef);
        expect(second.composerViewStore).toBe(first.composerViewStore);
        await act(() => { root.unmount(); });
    });

    test("unmounting destroys a view that was stored and clears it", async () => {
        const root = createHookRoot(null, null);
        await act(() => { root.render(createElement(Probe)); });
        let destroyed = 0;
        const store = current().composerViewStore as { view: unknown };
        store.view = { destroy: () => { destroyed += 1; } };
        await act(() => { root.unmount(); });
        expect(destroyed).toBe(1);
        expect(store.view).toBe(null);
    });
});
