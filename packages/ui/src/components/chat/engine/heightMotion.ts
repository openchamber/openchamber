import { springCss } from '@/lib/motion/springs';
import { frameLoop, springAtRest, springOmega, stepCriticalSpring, type FrameLoop, type FrameTask, type SpringState } from '@/lib/motion/springLoop';

export const GROW_DURATION_S = 0.32;
export const FOLD_DURATION_S = 0.2;
const FEATHER_PX = 24;
const MAX_VISIBLE_TRAVEL_PX = 1000;
const CLOSE_HOLD_DURATIONS = 2;
const OPEN_HOLD_DURATIONS = 3;
const MOVING_ATTRIBUTE = 'data-height-motion';
const FIRST_FRAME_MS = 1000 / 60;
const FEATHER = `linear-gradient(to bottom, #000 calc(100% - ${FEATHER_PX}px), transparent)`;

export type MotionViewport = { readonly top: number; readonly bottom: number };

export type HeightMotionOptions = {
    readonly element: HTMLElement;
    readonly from: number | null;
    readonly open: boolean;
    readonly durationS: number;
    readonly fold: boolean;
    readonly natural: () => number;
    readonly viewport: () => MotionViewport | null;
    readonly onRest: (open: boolean) => void;
    readonly loop?: FrameLoop;
};

export const prefersReducedMotion = (): boolean => (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
);

const setFeather = (element: HTMLElement, on: boolean): void => {
    element.style.setProperty('mask-image', on ? FEATHER : '');
    element.style.setProperty('-webkit-mask-image', on ? FEATHER : '');
};

export class HeightMotion {
    private readonly options: HeightMotionOptions;
    private readonly omega: number;
    private readonly loop: FrameLoop;
    private readonly task: FrameTask;
    private state: SpringState;
    private target = 0;
    private opening: boolean;
    private started = false;
    private cap = Number.POSITIVE_INFINITY;
    private lastTime = 0;
    private aimedAt = 0;
    private landing = false;
    private done = false;
    private cancelFrame: (() => void) | null = null;

    constructor(options: HeightMotionOptions) {
        this.options = options;
        this.omega = springOmega(options.durationS);
        this.loop = options.loop ?? frameLoop;
        this.opening = options.open;
        this.state = { value: options.from ?? 0, velocity: 0 };
        this.task = { read: (time) => this.read(time), write: () => this.write() };
        const { style } = options.element;
        if (options.from !== null) style.height = `${options.from}px`;
        style.overflow = 'clip';
        stopReveal(options.element);
        setFeather(options.element, true);
        options.element.setAttribute(MOVING_ATTRIBUTE, '');
        this.schedule();
    }

    get open(): boolean {
        return this.opening;
    }

    get height(): number {
        return this.state.value;
    }

    get closingHeight(): number {
        return this.done || this.opening ? 0 : Math.max(0, this.state.value);
    }

    show(): void {
        this.retarget(true);
    }

    hide(): void {
        this.retarget(false);
    }

    finish(): void {
        if (this.done) return;
        this.cancelFrame?.();
        this.cancelFrame = null;
        this.land();
    }

    private retarget(open: boolean): void {
        if (this.done || this.opening === open) return;
        this.opening = open;
        this.cap = Number.POSITIVE_INFINITY;
        this.aimedAt = 0;
        this.schedule();
    }

    private schedule(): void {
        this.cancelFrame ??= this.loop.request(this.task);
    }

    private read(time: number): void {
        this.cancelFrame = null;
        if (this.done) return;
        if (!this.options.element.isConnected) {
            this.landing = true;
            return;
        }
        if (!this.started) {
            this.started = true;
            this.lastTime = time - FIRST_FRAME_MS;
            if (this.options.from === null) this.state = { value: this.options.element.getBoundingClientRect().height, velocity: 0 };
            this.landing = !this.placeInView();
        }
        if (this.aimedAt === 0) this.aimedAt = time;
        const dt = (time - this.lastTime) / 1000;
        this.lastTime = time;
        this.target = this.opening ? Math.min(this.cap, this.options.natural()) : 0;
        this.state = stepCriticalSpring(this.state, this.target, this.omega, dt);
        const overdue = time - this.aimedAt > this.options.durationS * (this.opening ? OPEN_HOLD_DURATIONS : CLOSE_HOLD_DURATIONS) * 1000;
        const empty = this.opening && this.target < 1;
        if ((springAtRest(this.state, this.target) && !empty) || overdue) this.landing = true;
    }

    private placeInView(): boolean {
        if (this.options.element.parentElement?.closest(`[${MOVING_ATTRIBUTE}]`)) return false;
        const viewport = this.options.viewport();
        if (!viewport) return true;
        const { top } = this.options.element.getBoundingClientRect();
        const margin = this.options.fold ? 0 : viewport.bottom - viewport.top;
        const visible = viewport.bottom + margin - top;
        if (visible <= 0) return false;
        if (!this.options.fold) return this.options.natural() <= margin && top + this.state.value + this.options.natural() >= viewport.top - margin;
        if (this.opening) {
            const travel = Math.min(this.options.natural(), visible);
            this.cap = travel;
            return travel >= 1 && travel <= MAX_VISIBLE_TRAVEL_PX;
        }
        const travel = Math.min(this.state.value, visible);
        this.state = { value: travel, velocity: this.state.velocity };
        return travel >= 1 && travel <= MAX_VISIBLE_TRAVEL_PX;
    }

    private write(): void {
        if (this.done) return;
        if (this.landing) {
            this.land();
            return;
        }
        this.options.element.style.height = `${Math.max(0, this.state.value)}px`;
        this.schedule();
    }

    private land(): void {
        this.done = true;
        const { element } = this.options;
        setFeather(element, false);
        element.removeAttribute(MOVING_ATTRIBUTE);
        if (this.opening) {
            element.style.height = '';
            element.style.overflow = '';
        } else {
            element.style.height = '0px';
        }
        this.options.onRest(this.opening);
    }
}

const REVEAL_MASK = `linear-gradient(to bottom, #000 50%, transparent calc(50% + ${FEATHER_PX}px))`;
const REVEAL_STYLES: readonly (readonly [string, string])[] = [
    ['mask-image', REVEAL_MASK], ['-webkit-mask-image', REVEAL_MASK],
    ['mask-size', '100% 200%'], ['-webkit-mask-size', '100% 200%'],
    ['mask-repeat', 'no-repeat'], ['-webkit-mask-repeat', 'no-repeat'],
];
const HIDDEN_POSITION = `0 calc(100% - ${FEATHER_PX}px)`;

const reveals = new WeakMap<HTMLElement, () => void>();

function stopReveal(element: HTMLElement): void {
    reveals.get(element)?.();
}

export const revealDown = (element: HTMLElement): void => {
    if (typeof element.animate !== 'function' || prefersReducedMotion() || element.hasAttribute(MOVING_ATTRIBUTE)) return;
    stopReveal(element);
    const { durationMs, easing } = springCss({ duration: GROW_DURATION_S, bounce: 0 });
    for (const [property, value] of REVEAL_STYLES) element.style.setProperty(property, value);
    const animation = element.animate([
        { maskPosition: HIDDEN_POSITION, webkitMaskPosition: HIDDEN_POSITION },
        { maskPosition: '0 0', webkitMaskPosition: '0 0' },
    ], { duration: durationMs, easing });
    const stop = () => {
        if (reveals.get(element) !== stop) return;
        reveals.delete(element);
        animation.removeEventListener('finish', stop);
        animation.cancel();
        for (const [property] of REVEAL_STYLES) element.style.removeProperty(property);
    };
    reveals.set(element, stop);
    animation.addEventListener('finish', stop);
};

export const endsTranscript = (element: HTMLElement): boolean => {
    let current: HTMLElement | null = element.closest<HTMLElement>('.oc-transcript-row');
    while (current && !current.classList.contains('oc-transcript-list')) {
        if (current.nextElementSibling) return false;
        current = current.parentElement;
    }
    return current !== null;
};
