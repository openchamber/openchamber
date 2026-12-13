import { onNextFrame } from '@/lib/timing/onNextFrame';
import { createFollowGlide } from './followGlide';
import { prefersReducedMotion, resolveFollowGlideTarget, resolveFollowStop } from './followScroll';
import { findStreamingReply, readFollowStop, resolveStopLandingTarget, type StopLanding } from './followStops';

const MAX_YIELD_CHECKS = 2;

const drawsScrollInWholePixels = (): boolean => (
    globalThis.CSS?.supports?.('-webkit-touch-callout', 'none') === true
);

interface LiveFollowOptions {
    readonly node: HTMLElement;
    readonly canFollow: () => boolean;
    readonly shouldContinue: () => boolean;
    readonly listEnd: () => { readonly end: number; readonly scroll: number; readonly departing: number } | null;
    readonly footerSize: () => number;
    readonly generation: () => number;
    readonly onStop: () => void;
    readonly onLanded: () => void;
}

export interface LiveFollow {
    readonly follow: () => void;
    readonly grew: (pin: () => void) => void;
    readonly passStop: () => void;
    readonly passSentReply: () => void;
    readonly isLanding: () => boolean;
    readonly endLanding: () => void;
    readonly clearLanding: () => void;
    readonly isAimedAt: (stateEnd: number) => boolean;
    readonly stop: () => void;
    readonly halt: () => void;
    readonly dispose: () => void;
}

export const createLiveFollow = (options: LiveFollowOptions): LiveFollow => {
    const { node } = options;
    const native = drawsScrollInWholePixels();
    const eligibility = new WeakMap<HTMLElement, boolean>();
    let lastReply: HTMLElement | null = null;
    let landing: StopLanding | null = null;
    let yields = 0;
    let cancelFrame: (() => void) | null = null;
    let disposed = false;
    let seenTop = node.scrollTop;
    const seeScroll = () => { seenTop = node.scrollTop; };
    node.addEventListener('scroll', seeScroll, { passive: true });
    const end = () => Math.max(0, node.scrollHeight - node.clientHeight);

    const landed = (fromGrowth = false) => {
        const pending = landing;
        if (pending) {
            const target = resolveStopLandingTarget(node, pending, options.generation(), options.footerSize());
            if (target !== null) {
                if (fromGrowth && pending.aimed !== null && Math.abs(pending.aimed - target) <= 1) return;
                pending.aimed = target;
                glide.aim(target, end(), prefersReducedMotion());
                return;
            }
            if (pending.generation === options.generation()) endLanding();
            else landing = null;
        }
        options.onLanded();
    };
    const glide = createFollowGlide({
        node,
        native,
        shouldContinue: options.shouldContinue,
        onSettle: () => landed(),
        onYield: () => {
            if (landing) landing.aimed = null;
            if (yields >= MAX_YIELD_CHECKS) return;
            yields += 1;
            landed();
        },
    });
    const endLanding = () => {
        landing = null;
        glide.stop();
        if (native) node.scrollTo({ top: node.scrollTop, behavior: 'auto' });
    };

    const aimAtEnd = () => {
        cancelFrame = null;
        if (disposed || !options.canFollow()) return;
        const state = options.listEnd();
        if (state && glide.isHeadingTo(state.end, state.scroll)) return;
        const viewportLength = node.clientHeight;
        const scroll = node.scrollTop;
        const glideTarget = resolveFollowGlideTarget(end() - (state?.departing ?? 0), scroll);
        if (glideTarget === null) {
            glide.stop();
            return;
        }
        let target = glideTarget;
        const streaming = findStreamingReply(node);
        const reply = streaming ?? (lastReply?.isConnected ? lastReply : null);
        lastReply = streaming;
        if (reply) {
            const stop = readFollowStop(node, reply);
            if (!eligibility.has(reply)) eligibility.set(reply, scroll <= stop.limit + 1);
            const held = eligibility.get(reply) === true
                ? resolveFollowStop(glideTarget, stop, viewportLength - options.footerSize())
                : null;
            if (held?.hold) {
                target = held.target;
                eligibility.set(reply, false);
                landing = { element: reply, generation: options.generation(), aimed: target };
                options.onStop();
            }
        }
        if (Math.abs(target - scroll) <= 1) {
            glide.stop();
            return;
        }
        if (target - scroll > viewportLength) node.scrollTop = target - viewportLength;
        glide.aim(target, end(), prefersReducedMotion());
    };

    const passStop = () => {
        const reply = findStreamingReply(node) ?? lastReply;
        if (reply?.isConnected) eligibility.set(reply, false);
    };

    return {
        follow: () => {
            const top = node.scrollTop;
            if (top < seenTop - 1 && options.canFollow()) {
                const restored = Math.min(end(), seenTop);
                if (restored - top > 1) node.scrollTop = restored;
            }
            seenTop = node.scrollTop;
            cancelFrame ??= onNextFrame(aimAtEnd);
        },
        grew: (pin) => {
            yields = 0;
            pin();
            if (landing) landed(true);
        },
        passStop,
        passSentReply: () => {
            passStop();
            lastReply = null;
        },
        isLanding: () => landing !== null,
        endLanding,
        clearLanding: () => { landing = null; },
        isAimedAt: (stateEnd) => glide.isAimedAt(stateEnd),
        stop: () => glide.stop(),
        halt: () => {
            landing = null;
            glide.stop();
        },
        dispose: () => {
            disposed = true;
            node.removeEventListener('scroll', seeScroll);
            cancelFrame?.();
            cancelFrame = null;
            landing = null;
            glide.dispose();
        },
    };
};
