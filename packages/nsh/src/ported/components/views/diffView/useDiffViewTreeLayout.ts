import React from "react";
import type { GestureResponderEvent, KeyEvent } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { direction } from "../../../../lib/i18n";
import type { LayoutDirection } from "../../../../lib/i18n";

const FILE_TREE_MIN_WIDTH = 160;
const FILE_TREE_MAX_FRACTION = 0.5;

type LayoutEvent = { bounds: { size: { width: number } } };

export function useDiffViewTreeLayout(layoutDirection?: LayoutDirection) {
    const storedFileTreeWidth = useUIStore((state) => state.diffFileTreeWidth);
    const setStoredFileTreeWidth = useUIStore((state) => state.setDiffFileTreeWidth);
    const fileTreeLayoutRef = React.useRef<number>(0);
    const [draggingFileTree, setDraggingFileTree] = React.useState(false);
    const fileTreeWidth = Math.max(storedFileTreeWidth, FILE_TREE_MIN_WIDTH);
    const sign = (layoutDirection ?? direction()) === "rtl" ? -1 : 1;
    const dragRef = React.useRef<{ pointer: number; startX: number; startWidth: number; sign: number } | null>(null);

    const clampFileTreeWidth = React.useCallback((width: number) => {
        const maxWidth = Math.max(FILE_TREE_MIN_WIDTH, fileTreeLayoutRef.current * FILE_TREE_MAX_FRACTION);
        return Math.min(maxWidth, Math.max(FILE_TREE_MIN_WIDTH, width));
    }, []);

    const onFileTreeLayout = React.useCallback((event: LayoutEvent) => {
        fileTreeLayoutRef.current = event.bounds.size.width;
    }, []);

    const handleFileTreeResizeStart = React.useCallback((event: GestureResponderEvent) => {
        dragRef.current = { pointer: event.identifier, startX: event.pageX, startWidth: fileTreeWidth, sign };
        setDraggingFileTree(true);
        return true;
    }, [fileTreeWidth, sign]);

    const handleFileTreeResizeMove = React.useCallback((event: GestureResponderEvent) => {
        const drag = dragRef.current;
        if (!drag) return;
        const touch = event.changedTouches.find(({ identifier }) => identifier === drag.pointer) ?? event;
        setStoredFileTreeWidth(clampFileTreeWidth(drag.startWidth + (touch.pageX - drag.startX) * drag.sign));
    }, [clampFileTreeWidth, setStoredFileTreeWidth]);

    const handleFileTreeResizeEnd = React.useCallback(() => {
        dragRef.current = null;
        setDraggingFileTree(false);
    }, []);

    const handleFileTreeResizeKey = React.useCallback((event: KeyEvent) => {
        const step = event.modifiers.shift ? 40 : 10;
        const delta = (event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0) * sign;
        if (delta === 0) return;
        setStoredFileTreeWidth(clampFileTreeWidth(fileTreeWidth + delta));
    }, [clampFileTreeWidth, fileTreeWidth, setStoredFileTreeWidth, sign]);

    return {
        fileTreeLayoutRef,
        onFileTreeLayout,
        draggingFileTree,
        fileTreeWidth,
        handleFileTreeResizeStart,
        handleFileTreeResizeMove,
        handleFileTreeResizeEnd,
        handleFileTreeResizeKey,
    };
}
