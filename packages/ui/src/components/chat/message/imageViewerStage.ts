import { springEase, type SpringSpec } from '@/lib/motion/springs';
import type { ImageView } from './imageViewerMath';

const SETTLE_SPRING: SpringSpec = { duration: 0.32, bounce: 0 };
const SETTLE_MS = 320;
const KEYFRAME_STEPS = 20;

export const viewTransform = (view: ImageView): string => (
    `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px)) scale(${view.scale})`
);

export const percentLabel = (scale: number): string => `${Math.round(scale * 100)}%`;

const prefersReducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const settleEase = springEase(SETTLE_SPRING);

const sampledKeyframes = (from: ImageView, to: ImageView): Keyframe[] => (
    Array.from({ length: KEYFRAME_STEPS + 1 }, (_, step) => {
        const progress = settleEase(step / KEYFRAME_STEPS);
        return {
            offset: step / KEYFRAME_STEPS,
            transform: viewTransform({
                scale: from.scale + (to.scale - from.scale) * progress,
                x: from.x + (to.x - from.x) * progress,
                y: from.y + (to.y - from.y) * progress,
            }),
        };
    })
);

export class ImageStage {
    private shown: ImageView;
    private picture: HTMLElement | null = null;
    private percent: HTMLElement | null = null;
    private animation: Animation | null = null;

    constructor(view: ImageView) {
        this.shown = view;
    }

    get view(): ImageView {
        return this.shown;
    }

    attachPicture = (node: HTMLElement | null): void => {
        this.picture = node;
    };

    attachPercent = (node: HTMLElement | null): void => {
        this.percent = node;
    };

    sync(view: ImageView): void {
        this.stopAnimation();
        this.shown = view;
    }

    show(view: ImageView): void {
        this.stopAnimation();
        this.shown = view;
        if (this.picture) this.picture.style.transform = viewTransform(view);
        const label = this.percent?.firstChild;
        if (label instanceof Text) label.nodeValue = percentLabel(view.scale);
    }

    settle(view: ImageView): Promise<void> {
        const from = this.shown;
        this.show(view);
        const picture = this.picture;
        if (!picture || prefersReducedMotion()) return Promise.resolve();
        if (from.scale === view.scale && from.x === view.x && from.y === view.y) return Promise.resolve();
        const animation = picture.animate(sampledKeyframes(from, view), { duration: SETTLE_MS, easing: 'linear' });
        this.animation = animation;
        return animation.finished.then(() => undefined, () => undefined).finally(() => {
            if (this.animation === animation) this.animation = null;
        });
    }

    private stopAnimation(): void {
        this.animation?.cancel();
        this.animation = null;
    }
}

type Shift = { x: number; y: number; opacity?: number };

const shiftKeyframes = (from: Shift, to: Shift): Keyframe[] => (
    Array.from({ length: KEYFRAME_STEPS + 1 }, (_, step) => {
        const progress = settleEase(step / KEYFRAME_STEPS);
        const frame: Keyframe = {
            offset: step / KEYFRAME_STEPS,
            transform: `translate(${from.x + (to.x - from.x) * progress}px, ${from.y + (to.y - from.y) * progress}px)`,
        };
        if (from.opacity !== undefined && to.opacity !== undefined) frame.opacity = from.opacity + (to.opacity - from.opacity) * progress;
        return frame;
    })
);

export const placeShift = (element: HTMLElement | null, shift: Shift): void => {
    if (!element) return;
    element.getAnimations().forEach((animation) => animation.cancel());
    element.style.transform = shift.x === 0 && shift.y === 0 ? '' : `translate(${shift.x}px, ${shift.y}px)`;
    if (shift.opacity !== undefined) element.style.opacity = shift.opacity === 1 ? '' : String(shift.opacity);
};

export const settleShift = (element: HTMLElement | null, from: Shift, to: Shift): Promise<void> => {
    placeShift(element, to);
    if (!element || prefersReducedMotion()) return Promise.resolve();
    const animation = element.animate(shiftKeyframes(from, to), { duration: SETTLE_MS, easing: 'linear' });
    return animation.finished.then(() => undefined, () => undefined);
};
