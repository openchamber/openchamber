import { onNextFrame } from '@/lib/timing/onNextFrame';

const STIFFNESS = 250;
const OMEGA = Math.sqrt(STIFFNESS);
const SETTLE_DISTANCE_PX = 0.5;
const SETTLE_VELOCITY_PX_S = 20;
const MAX_STEP_S = 0.05;
const FOREIGN_WRITE_PX = 1;
const NATIVE_START_GRACE_MS = 50;
const PACE_MIN_GAP_MS = 150;
const PACE_MAX_GAP_MS = 700;
const PACE_EASE_PER_S = 10;
const PACE_CORRECT_S = 1.5;
const PACE_RATE_WEIGHT = 0.5;
const PACE_ARRIVE_S = 0.3;

interface GlideScrollNode {
    scrollTop: number;
    scrollTo(options: { top: number; behavior: 'auto' | 'smooth' }): void;
    addEventListener(type: 'scrollend', listener: () => void): void;
    removeEventListener(type: 'scrollend', listener: () => void): void;
}

interface FollowGlideOptions {
    node: GlideScrollNode;
    shouldContinue: () => boolean;
    onSettle: () => void;
    onYield?: () => void;
    native?: boolean;
    nextFrame?: (callback: (time: number) => void) => () => void;
    now?: () => number;
}

interface FollowGlide {
    aim: (target: number, stateEnd: number, instant: boolean) => void;
    isHeadingTo: (stateEnd: number, stateScroll: number) => boolean;
    isAimedAt: (stateEnd: number) => boolean;
    stop: () => void;
    dispose: () => void;
}

const createNativeFollowGlide = (options: FollowGlideOptions): FollowGlide => {
    const { node, onSettle } = options;
    const now = options.now ?? (() => performance.now());
    let glide: { lastTop: number; issuedAt: number; stateEnd: number; landed: boolean } | null = null;
    const landed = () => {
        if (!glide) return;
        glide.landed = true;
        onSettle();
    };
    node.addEventListener('scrollend', landed);
    return {
        aim: (target, stateEnd, instant) => {
            glide = { lastTop: node.scrollTop, issuedAt: now(), stateEnd, landed: false };
            node.scrollTo({ top: target, behavior: instant ? 'auto' : 'smooth' });
        },
        isHeadingTo: (stateEnd, stateScroll) => {
            if (!glide) return false;
            const moving = Math.abs(stateScroll - glide.lastTop) > 0.5 || now() - glide.issuedAt < NATIVE_START_GRACE_MS;
            glide.lastTop = stateScroll;
            return moving && Math.abs(glide.stateEnd - stateEnd) <= 1;
        },
        isAimedAt: (stateEnd) => glide !== null && !glide.landed && Math.abs(glide.stateEnd - stateEnd) <= 1,
        stop: () => { glide = null; },
        dispose: () => {
            glide = null;
            node.removeEventListener('scrollend', landed);
        },
    };
};

export const createFollowGlide = (options: FollowGlideOptions): FollowGlide => {
    if (options.native) return createNativeFollowGlide(options);
    const { node, shouldContinue, onSettle, onYield } = options;
    const nextFrame = options.nextFrame ?? onNextFrame;
    const now = options.now ?? (() => performance.now());

    let frame: (() => void) | null = null;
    let position = 0;
    let velocity = 0;
    let target = 0;
    let written = 0;
    let lastTime = 0;
    let aimedStateEnd = 0;
    let paced = false;
    let pacedAt: number | null = null;
    let pacedTarget = 0;
    let paceRate = 0;
    let paceGap = 0;

    const stop = () => {
        frame?.();
        frame = null;
        velocity = 0;
    };

    const measurePace = (nextTarget: number) => {
        const at = now();
        const gap = pacedAt === null ? null : at - pacedAt;
        if (gap !== null && gap < PACE_MIN_GAP_MS) return;
        const wasPaced = paced;
        paced = gap !== null && gap <= PACE_MAX_GAP_MS && nextTarget > pacedTarget;
        if (paced && gap !== null) {
            const rate = (nextTarget - pacedTarget) / (gap / 1000);
            const seconds = gap / 1000;
            paceRate = wasPaced ? paceRate + (rate - paceRate) * PACE_RATE_WEIGHT : rate;
            paceGap = wasPaced ? paceGap + (seconds - paceGap) * PACE_RATE_WEIGHT : seconds;
        }
        pacedAt = at;
        pacedTarget = nextTarget;
    };

    const write = (top: number) => {
        node.scrollTop = top;
        written = node.scrollTop;
    };

    const settle = () => {
        stop();
        onSettle();
    };

    const step = (time: number) => {
        frame = null;
        if (!shouldContinue()) {
            stop();
            return;
        }
        if (Math.abs(node.scrollTop - written) > FOREIGN_WRITE_PX) {
            stop();
            onYield?.();
            return;
        }
        const dt = Math.min(MAX_STEP_S, Math.max(0, (time - lastTime) / 1000));
        lastTime = time;
        if (paced && now() - (pacedAt ?? 0) > PACE_MAX_GAP_MS) paced = false;
        if (paced && target > position) {
            const lag = target - position;
            const wanted = Math.min(lag / PACE_ARRIVE_S, Math.max(0, paceRate + (lag - paceRate * paceGap) / PACE_CORRECT_S));
            velocity += (wanted - velocity) * (1 - Math.exp(-PACE_EASE_PER_S * dt));
            position = Math.min(target, position + velocity * dt);
            const arrived = position >= target - SETTLE_DISTANCE_PX;
            write(arrived ? target : position);
            if (arrived || written < position - FOREIGN_WRITE_PX) {
                settle();
                return;
            }
            frame = nextFrame(step);
            return;
        }
        const offset = position - target;
        const c = velocity + OMEGA * offset;
        const decay = Math.exp(-OMEGA * dt);
        const nextOffset = (offset + c * dt) * decay;
        velocity = (velocity - OMEGA * c * dt) * decay;
        position = target + nextOffset;
        if (Math.abs(nextOffset) < SETTLE_DISTANCE_PX && Math.abs(velocity) < SETTLE_VELOCITY_PX_S) {
            write(target);
            settle();
            return;
        }
        write(position);
        if (written < position - FOREIGN_WRITE_PX && velocity > 0) {
            settle();
            return;
        }
        frame = nextFrame(step);
    };

    const aim = (nextTarget: number, stateEnd: number, instant: boolean) => {
        measurePace(nextTarget);
        target = nextTarget;
        aimedStateEnd = stateEnd;
        const actual = node.scrollTop;
        if (frame === null || Math.abs(actual - written) > FOREIGN_WRITE_PX) position = actual;
        written = actual;
        if (instant) {
            write(target);
            settle();
            return;
        }
        if (frame === null) {
            velocity = 0;
            lastTime = now();
            frame = nextFrame(step);
        }
    };

    const isHeadingTo = (stateEnd: number) => (
        frame !== null && Math.abs(aimedStateEnd - stateEnd) <= 1
    );

    return { aim, isHeadingTo, isAimedAt: isHeadingTo, stop, dispose: stop };
};
