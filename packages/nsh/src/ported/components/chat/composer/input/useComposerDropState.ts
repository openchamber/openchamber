import React from 'react';
import type { ViewRef } from 'nsh';

export function useComposerDropState() {
    const [isDragging, setIsDragging] = React.useState(false);

    const [isInternalDrag, setIsInternalDrag] = React.useState(false);
    // NSH: the drop zone is the composer's native view (a FileDropZone or View ref), not a DOM div.
    const dropZoneRef = React.useRef<ViewRef>(null);

    const dragEnterCountRef = React.useRef(0);

    const suppressNextFileDropTextInsertRef = React.useRef(false);

    const suppressNextFileDropTextInsertTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    const suppressNextFileMentionPasteRef = React.useRef(false);

    const suppressNextFileMentionPasteTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingDroppedAbsolutePathsRef = React.useRef<string[]>([]);

    return {
        isDragging, setIsDragging, isInternalDrag, setIsInternalDrag, dropZoneRef, dragEnterCountRef,
        suppressNextFileDropTextInsertRef, suppressNextFileDropTextInsertTimeoutRef,
        suppressNextFileMentionPasteRef, suppressNextFileMentionPasteTimeoutRef,
        pendingDroppedAbsolutePathsRef,
    };
}
