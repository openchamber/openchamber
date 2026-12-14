import "../../../../../../src/host/install";

import { describe, expect, test } from "nsh/test";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import { useComposerDropState } from "../../../../../../src/ported/components/chat/composer/input/useComposerDropState";

let state: ReturnType<typeof useComposerDropState> | undefined;

function Probe() {
    state = useComposerDropState();
    return null;
}

const current = () => {
    if (!state) throw new Error("the probe has not rendered");
    return state;
};

describe("useComposerDropState", () => {
    test("starts idle with empty suppression state and keeps its refs across renders", async () => {
        const root = createHookRoot(null, null);
        await act(() => { root.render(createElement(Probe)); });
        const first = current();
        expect(first.isDragging).toBe(false);
        expect(first.isInternalDrag).toBe(false);
        expect(first.dropZoneRef.current).toBe(null);
        expect(first.dragEnterCountRef.current).toBe(0);
        expect(first.suppressNextFileDropTextInsertRef.current).toBe(false);
        expect(first.suppressNextFileDropTextInsertTimeoutRef.current).toBe(null);
        expect(first.suppressNextFileMentionPasteRef.current).toBe(false);
        expect(first.suppressNextFileMentionPasteTimeoutRef.current).toBe(null);
        expect(first.pendingDroppedAbsolutePathsRef.current).toEqual([]);

        await act(() => { first.setIsDragging(true); first.setIsInternalDrag(true); });
        const second = current();
        expect(second.isDragging).toBe(true);
        expect(second.isInternalDrag).toBe(true);
        expect(second.dropZoneRef).toBe(first.dropZoneRef);
        expect(second.pendingDroppedAbsolutePathsRef).toBe(first.pendingDroppedAbsolutePathsRef);
        expect(second.setIsDragging).toBe(first.setIsDragging);
        await act(() => { root.unmount(); });
    });
});
