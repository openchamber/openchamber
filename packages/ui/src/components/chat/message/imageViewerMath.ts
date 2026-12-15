export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type Rect = { left: number; top: number; width: number; height: number };
export type Insets = { top: number; right: number; bottom: number; left: number };
type ZoomRange = { min: number; max: number };

export type ImageView = { scale: number; x: number; y: number };

type DragKind = 'page' | 'dismiss' | 'pan';
type DragRelease = 'previous' | 'next' | 'dismiss' | 'return';

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

const MAX_FIT_MULTIPLE = 8;
const DOUBLE_TAP_MULTIPLE = 3;
const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];
const BELOW_FIT_RESISTANCE = 0.35;
const AT_FIT_TOLERANCE = 1.01;
const DRAG_START_DISTANCE = 8;
const PAGE_DISTANCE_SHARE = 0.25;
const DISMISS_DISTANCE_SHARE = 0.2;
const FLICK_VELOCITY = 0.45;
const FLICK_MIN_DISTANCE = 24;

export const fitScale = (natural: Size, frame: Size): number => {
    if (natural.width <= 0 || natural.height <= 0 || frame.width <= 0 || frame.height <= 0) return 1;
    return Math.min(1, frame.width / natural.width, frame.height / natural.height);
};

export const zoomRange = (fit: number): ZoomRange => ({ min: fit, max: Math.max(fit * MAX_FIT_MULTIPLE, 1) });

export const clampScale = (scale: number, range: ZoomRange): number => Math.min(range.max, Math.max(range.min, scale));

export const resistScale = (scale: number, range: ZoomRange): number => {
    if (scale >= range.min) return Math.min(range.max, scale);
    return range.min * Math.pow(Math.max(scale, Number.EPSILON) / range.min, BELOW_FIT_RESISTANCE);
};

export const isAtFit = (scale: number, fit: number): boolean => scale <= fit * AT_FIT_TOLERANCE;

export const fitView = (natural: Size, frame: Size, insets: Insets = NO_INSETS): ImageView => {
    const available = {
        width: Math.max(1, frame.width - insets.left - insets.right),
        height: Math.max(1, frame.height - insets.top - insets.bottom),
    };
    return {
        scale: fitScale(natural, available),
        x: (insets.left - insets.right) / 2,
        y: (insets.top - insets.bottom) / 2,
    };
};

const axisRange = (frame: number, content: number, start: number, end: number): [number, number] => {
    const endEdgeAtEnd = frame / 2 - end - content / 2;
    const startEdgeAtStart = content / 2 - frame / 2 + start;
    return [Math.min(0, endEdgeAtEnd, startEdgeAtStart), Math.max(0, endEdgeAtEnd, startEdgeAtStart)];
};

export const clampOffset = (view: ImageView, natural: Size, frame: Size, insets: Insets = NO_INSETS): ImageView => {
    const [minX, maxX] = axisRange(frame.width, natural.width * view.scale, insets.left, insets.right);
    const [minY, maxY] = axisRange(frame.height, natural.height * view.scale, insets.top, insets.bottom);
    return {
        scale: view.scale,
        x: Math.min(maxX, Math.max(minX, view.x)),
        y: Math.min(maxY, Math.max(minY, view.y)),
    };
};

export const zoomAround = (view: ImageView, scale: number, focal: Point): ImageView => {
    const ratio = scale / view.scale;
    return {
        scale,
        x: focal.x - (focal.x - view.x) * ratio,
        y: focal.y - (focal.y - view.y) * ratio,
    };
};

export const frameCenterPoint = (client: Point, frame: Rect): Point => ({
    x: client.x - frame.left - frame.width / 2,
    y: client.y - frame.top - frame.height / 2,
});

export const reanchorView = (view: ImageView, from: Rect, to: Rect): ImageView => ({
    scale: view.scale,
    x: view.x + (from.left + from.width / 2) - (to.left + to.width / 2),
    y: view.y + (from.top + from.height / 2) - (to.top + to.height / 2),
});

export const doubleTapView = (
    view: ImageView,
    natural: Size,
    frame: Size,
    focal: Point,
    insets: Insets = NO_INSETS,
    fit: number = fitScale(natural, frame),
): ImageView => {
    if (!isAtFit(view.scale, fit)) return fitView(natural, frame, insets);
    const target = clampScale(fit * DOUBLE_TAP_MULTIPLE, zoomRange(fit));
    return clampOffset(zoomAround(view, target, focal), natural, frame, insets);
};

const startAligned = (frame: number, content: number, start: number, end: number): number => (
    content > frame - start - end ? content / 2 - frame / 2 + start : 0
);

export const actualSizeView = (natural: Size, frame: Size, insets: Insets = NO_INSETS): ImageView => clampOffset({
    scale: 1,
    x: startAligned(frame.width, natural.width, insets.left, insets.right),
    y: startAligned(frame.height, natural.height, insets.top, insets.bottom),
}, natural, frame, insets);

export const stepScale = (scale: number, direction: 1 | -1, range: ZoomRange): number => {
    const stops = [range.min, ...ZOOM_STEPS.filter((step) => step > range.min && step < range.max), range.max];
    if (direction === 1) return stops.find((stop) => stop > scale * 1.001) ?? range.max;
    return [...stops].reverse().find((stop) => stop < scale * 0.999) ?? range.min;
};

export const resizeView = (view: ImageView, natural: Size, from: Size, to: Size, insets: Insets = NO_INSETS): ImageView => {
    if (isAtFit(view.scale, fitScale(natural, from))) return fitView(natural, to);
    const scale = clampScale(view.scale, zoomRange(fitScale(natural, to)));
    const ratio = scale / view.scale;
    return clampOffset({ scale, x: view.x * ratio, y: view.y * ratio }, natural, to, insets);
};

export const normalizeView = (view: ImageView | null, natural: Size, frame: Size, insets: Insets = NO_INSETS): ImageView | null => {
    if (!view) return null;
    const fit = fitView(natural, frame, insets).scale;
    if (isAtFit(view.scale, fit)) return null;
    const scale = clampScale(view.scale, zoomRange(fit));
    const ratio = scale / view.scale;
    return clampOffset({ scale, x: view.x * ratio, y: view.y * ratio }, natural, frame, insets);
};

export const classifyDrag = (dx: number, dy: number, atFit: boolean): DragKind | null => {
    if (Math.hypot(dx, dy) < DRAG_START_DISTANCE) return null;
    if (!atFit) return 'pan';
    if (Math.abs(dx) > Math.abs(dy)) return 'page';
    return dy > 0 ? 'dismiss' : 'pan';
};

const passed = (distance: number, velocity: number, threshold: number): boolean => (
    Math.abs(distance) > threshold || (Math.abs(velocity) > FLICK_VELOCITY && Math.abs(distance) > FLICK_MIN_DISTANCE && Math.sign(distance) === Math.sign(velocity))
);

export const releaseDrag = (
    kind: DragKind,
    delta: Point,
    velocity: Point,
    frame: Size,
    can: { previous: boolean; next: boolean },
): DragRelease => {
    if (kind === 'page') {
        if (!passed(delta.x, velocity.x, frame.width * PAGE_DISTANCE_SHARE)) return 'return';
        const toward = delta.x < 0 ? 'next' : 'previous';
        return can[toward] ? toward : 'return';
    }
    if (kind === 'dismiss') {
        return delta.y > 0 && passed(delta.y, velocity.y, frame.height * DISMISS_DISTANCE_SHARE) ? 'dismiss' : 'return';
    }
    return 'return';
};

export const dismissProgress = (dy: number, frameHeight: number): number => (
    frameHeight > 0 ? Math.min(1, Math.max(0, dy / (frameHeight * 0.5))) : 0
);

export const stepIndex = (index: number, delta: number, count: number): number | null => {
    const next = index + delta;
    return next >= 0 && next < count ? next : null;
};
