import React from 'react';

import { afterDelay } from '@/lib/timing/afterDelay';

type Point = { x: number; y: number };

export type ImageViewerPointer = 'mouse' | 'touch';

export type ImageViewerInput = {
    ignores: (target: EventTarget | null) => boolean;
    wheelZoom: (factor: number, at: Point) => void;
    wheelPan: (dx: number, dy: number) => void;
    wheelEnd: () => void;
    pinchStart: (at: Point) => void;
    pinchMove: (ratio: number, at: Point) => void;
    pinchEnd: () => void;
    dragStart: (from: Point, pointer: ImageViewerPointer, afterPinch: boolean) => boolean;
    dragMove: (delta: Point) => void;
    dragEnd: (delta: Point, velocity: Point, cancelled: boolean) => void;
    tap: (at: Point, target: EventTarget | null, pointer: ImageViewerPointer) => void;
    doubleTap: (at: Point, target: EventTarget | null) => void;
};

const DRAG_SLOP = 6;
const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_DISTANCE = 32;
const WHEEL_QUIET_MS = 160;
const WHEEL_LINE_PIXELS = 16;
const WHEEL_MAX_ZOOM_DELTA = 30;
const TOUCH_MOUSE_GUARD_MS = 800;
const VELOCITY_WINDOW_MS = 90;

type Sample = { x: number; y: number; time: number };

type DragTrack = {
    pointer: ImageViewerPointer;
    id: number;
    start: Sample;
    samples: Sample[];
    target: EventTarget | null;
    accepted: boolean | null;
    afterPinch: boolean;
};

const wheelPixels = (delta: number, mode: number): number => (mode === 1 ? delta * WHEEL_LINE_PIXELS : mode === 2 ? delta * 400 : delta);

const wheelZoomFactor = (deltaY: number, deltaMode: number): number => {
    const capped = Math.max(-WHEEL_MAX_ZOOM_DELTA, Math.min(WHEEL_MAX_ZOOM_DELTA, wheelPixels(deltaY, deltaMode)));
    return Math.exp(-capped / 100);
};

const touchDistance = (a: Touch, b: Touch): number => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
const touchMidpoint = (a: Touch, b: Touch): Point => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });

const velocityOf = (samples: Sample[]): Point => {
    const last = samples.at(-1);
    if (!last) return { x: 0, y: 0 };
    const first = samples.find((sample) => last.time - sample.time <= VELOCITY_WINDOW_MS) ?? last;
    const elapsed = last.time - first.time;
    if (elapsed <= 0) return { x: 0, y: 0 };
    return { x: (last.x - first.x) / elapsed, y: (last.y - first.y) / elapsed };
};

export const useImageViewerInput = (input: ImageViewerInput): ((node: HTMLElement | null) => (() => void) | undefined) => {
    const inputRef = React.useRef(input);
    inputRef.current = input;

    return React.useCallback((node: HTMLElement | null) => {
        if (!node) return undefined;
        let drag: DragTrack | null = null;
        let pinch: { distance: number } | null = null;
        let safariPinch = false;
        let touching = 0;
        let lastTouchAt = Number.NEGATIVE_INFINITY;
        let pendingTap: { at: Point; time: number; cancel: () => void } | null = null;
        let lastTap: { at: Point; time: number } | null = null;
        let cancelWheelEnd: (() => void) | null = null;
        const handlers = () => inputRef.current;

        const deltaOf = (track: DragTrack, x: number, y: number): Point => ({ x: x - track.start.x, y: y - track.start.y });

        const moveDrag = (track: DragTrack, x: number, y: number): void => {
            track.samples.push({ x, y, time: performance.now() });
            if (track.samples.length > 12) track.samples.shift();
            const delta = deltaOf(track, x, y);
            if (track.accepted === null) {
                if (Math.hypot(delta.x, delta.y) < DRAG_SLOP) return;
                track.accepted = handlers().dragStart({ x: track.start.x, y: track.start.y }, track.pointer, track.afterPinch);
            }
            if (track.accepted) handlers().dragMove(delta);
        };

        const finishDrag = (track: DragTrack, x: number, y: number, cancelled: boolean): void => {
            drag = null;
            if (track.accepted) {
                handlers().dragEnd(deltaOf(track, x, y), cancelled ? { x: 0, y: 0 } : velocityOf(track.samples), cancelled);
                return;
            }
            if (track.accepted === null && !cancelled && !track.afterPinch) reportTap({ x, y }, track.target, track.pointer);
        };

        const reportTap = (at: Point, target: EventTarget | null, pointer: ImageViewerPointer): void => {
            if (pointer === 'mouse') {
                handlers().tap(at, target, pointer);
                return;
            }
            const now = performance.now();
            if (lastTap && now - lastTap.time <= DOUBLE_TAP_MS && Math.hypot(at.x - lastTap.at.x, at.y - lastTap.at.y) <= DOUBLE_TAP_DISTANCE) {
                pendingTap?.cancel();
                pendingTap = null;
                lastTap = null;
                handlers().doubleTap(at, target);
                return;
            }
            lastTap = { at, time: now };
            pendingTap?.cancel();
            const cancel = afterDelay(DOUBLE_TAP_MS, () => {
                pendingTap = null;
                handlers().tap(at, target, pointer);
            });
            pendingTap = { at, time: now, cancel };
        };

        const onPointerDown = (event: PointerEvent): void => {
            if (event.pointerType === 'touch' || event.button !== 0 || handlers().ignores(event.target)) return;
            if (performance.now() - lastTouchAt < TOUCH_MOUSE_GUARD_MS) return;
            const sample = { x: event.clientX, y: event.clientY, time: performance.now() };
            drag = { pointer: 'mouse', id: event.pointerId, start: sample, samples: [sample], target: event.target, accepted: null, afterPinch: false };
        };
        const onPointerMove = (event: PointerEvent): void => {
            if (!drag || drag.pointer !== 'mouse' || drag.id !== event.pointerId) return;
            const wasAccepted = drag.accepted;
            moveDrag(drag, event.clientX, event.clientY);
            if (!wasAccepted && drag?.accepted) node.setPointerCapture?.(event.pointerId);
        };
        const onPointerUp = (event: PointerEvent): void => {
            if (!drag || drag.pointer !== 'mouse' || drag.id !== event.pointerId) return;
            finishDrag(drag, event.clientX, event.clientY, event.type === 'pointercancel');
        };
        const onDoubleClick = (event: MouseEvent): void => {
            if (performance.now() - lastTouchAt < TOUCH_MOUSE_GUARD_MS || handlers().ignores(event.target)) return;
            handlers().doubleTap({ x: event.clientX, y: event.clientY }, event.target);
        };

        const onWheel = (event: WheelEvent): void => {
            if (handlers().ignores(event.target)) return;
            event.preventDefault();
            if (event.ctrlKey || event.metaKey) {
                handlers().wheelZoom(wheelZoomFactor(event.deltaY, event.deltaMode), { x: event.clientX, y: event.clientY });
            } else {
                handlers().wheelPan(wheelPixels(event.deltaX, event.deltaMode), wheelPixels(event.deltaY, event.deltaMode));
            }
            cancelWheelEnd?.();
            cancelWheelEnd = afterDelay(WHEEL_QUIET_MS, () => {
                cancelWheelEnd = null;
                handlers().wheelEnd();
            });
        };

        const onTouchStart = (event: TouchEvent): void => {
            touching = event.touches.length;
            lastTouchAt = performance.now();
            if (handlers().ignores(event.target)) return;
            if (event.touches.length === 1 && !pinch) {
                const touch = event.touches[0];
                const sample = { x: touch.clientX, y: touch.clientY, time: performance.now() };
                drag = { pointer: 'touch', id: touch.identifier, start: sample, samples: [sample], target: event.target, accepted: null, afterPinch: false };
                return;
            }
            if (event.touches.length === 2) {
                if (drag) {
                    const current = drag;
                    const touch = [...event.touches].find((item) => item.identifier === current.id) ?? event.touches[0];
                    finishDrag(current, touch.clientX, touch.clientY, true);
                }
                drag = null;
                pendingTap?.cancel();
                pendingTap = null;
                lastTap = null;
                const [first, second] = [event.touches[0], event.touches[1]];
                pinch = { distance: touchDistance(first, second) };
                handlers().pinchStart(touchMidpoint(first, second));
            }
        };
        const onTouchMove = (event: TouchEvent): void => {
            lastTouchAt = performance.now();
            if (pinch && event.touches.length >= 2) {
                event.preventDefault();
                const [first, second] = [event.touches[0], event.touches[1]];
                if (pinch.distance > 0) handlers().pinchMove(touchDistance(first, second) / pinch.distance, touchMidpoint(first, second));
                return;
            }
            const current = drag;
            if (!current || current.pointer !== 'touch') return;
            const touch = [...event.touches].find((item) => item.identifier === current.id);
            if (!touch) return;
            moveDrag(current, touch.clientX, touch.clientY);
            if (current.accepted) event.preventDefault();
        };
        const onTouchEnd = (event: TouchEvent): void => {
            touching = event.touches.length;
            lastTouchAt = performance.now();
            const cancelled = event.type === 'touchcancel';
            if (pinch && event.touches.length < 2) {
                pinch = null;
                handlers().pinchEnd();
                const remaining = event.touches[0];
                if (remaining && !cancelled) {
                    const sample = { x: remaining.clientX, y: remaining.clientY, time: performance.now() };
                    drag = { pointer: 'touch', id: remaining.identifier, start: sample, samples: [sample], target: event.target, accepted: null, afterPinch: true };
                }
                return;
            }
            const current = drag;
            if (!current || current.pointer !== 'touch') return;
            const touch = [...event.changedTouches].find((item) => item.identifier === current.id);
            if (!touch) return;
            finishDrag(current, touch.clientX, touch.clientY, cancelled);
        };

        const onGestureStart = (event: GestureEvent): void => {
            event.preventDefault();
            if (touching > 0 || handlers().ignores(event.target)) return;
            safariPinch = true;
            handlers().pinchStart({ x: event.clientX, y: event.clientY });
        };
        const onGestureChange = (event: GestureEvent): void => {
            event.preventDefault();
            if (!safariPinch) return;
            handlers().pinchMove(event.scale, { x: event.clientX, y: event.clientY });
        };
        const onGestureEnd = (event: GestureEvent): void => {
            event.preventDefault();
            if (!safariPinch) return;
            safariPinch = false;
            handlers().pinchEnd();
        };

        node.addEventListener('pointerdown', onPointerDown);
        node.addEventListener('pointermove', onPointerMove);
        node.addEventListener('pointerup', onPointerUp);
        node.addEventListener('pointercancel', onPointerUp);
        node.addEventListener('dblclick', onDoubleClick);
        node.addEventListener('wheel', onWheel, { passive: false });
        node.addEventListener('touchstart', onTouchStart, { passive: true });
        node.addEventListener('touchmove', onTouchMove, { passive: false });
        node.addEventListener('touchend', onTouchEnd, { passive: true });
        node.addEventListener('touchcancel', onTouchEnd, { passive: true });
        node.addEventListener('gesturestart', onGestureStart);
        node.addEventListener('gesturechange', onGestureChange);
        node.addEventListener('gestureend', onGestureEnd);
        return () => {
            pendingTap?.cancel();
            cancelWheelEnd?.();
            node.removeEventListener('pointerdown', onPointerDown);
            node.removeEventListener('pointermove', onPointerMove);
            node.removeEventListener('pointerup', onPointerUp);
            node.removeEventListener('pointercancel', onPointerUp);
            node.removeEventListener('dblclick', onDoubleClick);
            node.removeEventListener('wheel', onWheel);
            node.removeEventListener('touchstart', onTouchStart);
            node.removeEventListener('touchmove', onTouchMove);
            node.removeEventListener('touchend', onTouchEnd);
            node.removeEventListener('touchcancel', onTouchEnd);
            node.removeEventListener('gesturestart', onGestureStart);
            node.removeEventListener('gesturechange', onGestureChange);
            node.removeEventListener('gestureend', onGestureEnd);
        };
    }, []);
};
