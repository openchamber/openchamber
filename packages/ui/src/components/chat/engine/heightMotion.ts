import { frameLoop, springAtRest, springOmega, stepCriticalSpring, type FrameLoop, type FrameTask, type SpringState } from '@/lib/motion/springLoop';

export const GROW_DURATION_S = 0.32;
export const FOLD_DURATION_S = 0.2;
const FEATHER_PX = 24;
const MAX_VISIBLE_TRAVEL_PX = 1000;
const CLOSE_HOLD_DURATIONS = 2;
const OPEN_HOLD_DURATIONS = 3;
const MOVING_ATTRIBUTE = 'data-height-motion';
const FIRST_FRAME_MS = 1000 / 60;
const MAX_CHASE_MS = 6000;
const featherOf = (size: number): string => `linear-gradient(to bottom, #000 calc(100% - ${size}px), transparent)`;

export type MotionViewport = { readonly top: number; readonly bottom: number };

export type HeightMotionOptions = {
    readonly element: HTMLElement;
    readonly from: number | null;
    readonly velocity?: number;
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

export const isUnseen = (element: Element): boolean => element.closest('[data-unseen]') !== null;

const setFeather = (element: HTMLElement, size: number): void => {
    const mask = size >= 0.5 ? featherOf(size) : '';
    element.style.setProperty('mask-image', mask);
    element.style.setProperty('-webkit-mask-image', mask);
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
    private startedAt = 0;
    private landing = false;
    private done = false;
    private lastFeather = -1;
    private lastHeight = Number.NaN;
    private cancelFrame: (() => void) | null = null;

    constructor(options: HeightMotionOptions) {
        this.options = options;
        this.omega = springOmega(options.durationS);
        this.loop = options.loop ?? frameLoop;
        this.opening = options.open;
        this.state = { value: options.from ?? 0, velocity: options.velocity ?? 0 };
        this.task = { read: (time) => this.read(time), write: () => this.write() };
        const { style } = options.element;
        if (options.from !== null) {
            this.lastHeight = options.from;
            style.height = `${options.from}px`;
        }
        style.overflow = 'clip';
        this.applyFeather(FEATHER_PX);
        options.element.setAttribute(MOVING_ATTRIBUTE, '');
        this.schedule();
    }

    get open(): boolean {
        return this.opening;
    }

    get height(): number {
        return this.state.value;
    }

    get velocity(): number {
        return this.state.velocity;
    }

    keepChasing(): void {
        this.startedAt = this.lastTime;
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
        if (!this.options.element.isConnected || isUnseen(this.options.element)) {
            this.landing = true;
            return;
        }
        if (!this.started) {
            this.started = true;
            this.lastTime = time - FIRST_FRAME_MS;
            this.startedAt = time;
            if (this.options.from === null) this.state = { value: this.options.element.getBoundingClientRect().height, velocity: 0 };
            this.landing = !this.placeInView();
        }
        if (this.aimedAt === 0) this.aimedAt = time;
        const dt = (time - this.lastTime) / 1000;
        this.lastTime = time;
        const target = this.opening ? Math.min(this.cap, this.options.natural()) : 0;
        if (Math.abs(target - this.target) >= 1) this.aimedAt = time;
        this.target = target;
        this.state = stepCriticalSpring(this.state, this.target, this.omega, dt);
        const overdue = time - this.aimedAt > this.options.durationS * (this.opening ? OPEN_HOLD_DURATIONS : CLOSE_HOLD_DURATIONS) * 1000
            || time - this.startedAt > MAX_CHASE_MS;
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
        if (!this.options.fold) {
            const natural = this.options.natural();
            const travel = this.opening ? natural - this.state.value : this.state.value;
            return travel <= margin && top + this.state.value + natural >= viewport.top - margin;
        }
        if (this.opening) {
            const travel = Math.min(this.options.natural(), visible);
            this.cap = travel;
            return travel >= 1 && travel <= MAX_VISIBLE_TRAVEL_PX;
        }
        const travel = Math.min(this.state.value, visible);
        this.state = { value: travel, velocity: this.state.velocity };
        return travel >= 1 && travel <= MAX_VISIBLE_TRAVEL_PX;
    }

    private applyFeather(size: number): void {
        const px = size >= 0.5 ? Math.round(size) : 0;
        if (px === this.lastFeather) return;
        this.lastFeather = px;
        setFeather(this.options.element, px);
    }

    private write(): void {
        if (this.done) return;
        if (this.landing) {
            this.land();
            return;
        }
        const height = Math.max(0, this.state.value);
        if (Number.isNaN(this.lastHeight) || Math.abs(height - this.lastHeight) >= 0.25) {
            this.lastHeight = height;
            this.options.element.style.height = `${height}px`;
        }
        const maxFeather = this.opening ? Math.min(FEATHER_PX, this.target * 0.45) : FEATHER_PX;
        this.applyFeather(this.opening ? Math.min(maxFeather, Math.max(0, this.target - this.state.value)) : FEATHER_PX);
        this.schedule();
    }

    private land(): void {
        this.done = true;
        const { element } = this.options;
        this.applyFeather(0);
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
