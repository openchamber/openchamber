import "../../../../../../src/host/install";

import { describe, expect, test } from "nsh/test";
import type { ViewRef } from "nsh";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import { useComposerHistorySearchState } from "../../../../../../src/ported/components/chat/composer/input/useComposerHistorySearchState";

const formRef: { current: ViewRef | null } = { current: null };
let state: ReturnType<typeof useComposerHistorySearchState> | undefined;

function Probe() {
    state = useComposerHistorySearchState(formRef);
    return null;
}

const current = () => {
    if (!state) throw new Error("the probe has not rendered");
    return state;
};

const node = (): ViewRef => ({
    focus() {}, blur() {}, clearSelection() {}, selectAll() {},
    measure: async () => null, reveal() {}, animateLayout() {},
});

describe("useComposerHistorySearchState", () => {
    test("the form callback stores the native root in the form ref and makes it the search owner", async () => {
        const root = createHookRoot(null, null);
        await act(() => { root.render(createElement(Probe)); });
        expect(current().promptHistorySearch).toBe(null);
        expect(current().promptHistorySearchOwner).toBe(null);
        expect(current().historyFocusPending).toBe(false);

        const view = node();
        const setForm = current().setPromptHistorySearchForm;
        await act(() => { setForm(view); });
        expect(formRef.current).toBe(view);
        expect(current().promptHistorySearchOwner).toBe(view);
        expect(current().setPromptHistorySearchForm).toBe(setForm);

        await act(() => { current().setPromptHistorySearchForm(null); });
        expect(formRef.current).toBe(null);
        expect(current().promptHistorySearchOwner).toBe(null);
        await act(() => { root.unmount(); });
    });

    test("search and focus-pending state update as React state", async () => {
        const root = createHookRoot(null, null);
        await act(() => { root.render(createElement(Probe)); });
        await act(() => {
            current().setPromptHistorySearch({ identity: "a", initialQuery: "fix", olderRequest: 0 });
            current().setHistoryFocusPending(true);
        });
        expect(current().promptHistorySearch).toEqual({ identity: "a", initialQuery: "fix", olderRequest: 0 });
        expect(current().historyFocusPending).toBe(true);
        await act(() => { root.unmount(); });
    });
});
