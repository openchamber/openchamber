import { resolveFollowStop } from './followScroll';
import { findStreamingReply, readFollowStop } from './followStops';

interface LiveFollowOptions {
    readonly node: HTMLElement;
    readonly canFollow: () => boolean;
    readonly footerSize: () => number;
    readonly onStop: () => void;
}

export interface LiveFollow {
    readonly follow: () => void;
    readonly passStop: () => void;
    readonly passSentReply: () => void;
    readonly dispose: () => void;
}

export const createLiveFollow = (options: LiveFollowOptions): LiveFollow => {
    const { node } = options;
    const eligibility = new WeakMap<HTMLElement, boolean>();
    let lastReply: HTMLElement | null = null;
    let seenTop = node.scrollTop;
    const seeScroll = () => { seenTop = node.scrollTop; };
    node.addEventListener('scroll', seeScroll, { passive: true });
    const end = () => Math.max(0, node.scrollHeight - node.clientHeight);

    const resolveTarget = (scroll: number): number => {
        const target = end();
        const streaming = findStreamingReply(node);
        const reply = streaming ?? (lastReply?.isConnected ? lastReply : null);
        lastReply = streaming;
        if (!reply) return target;
        const stop = readFollowStop(node, reply);
        if (!eligibility.has(reply)) eligibility.set(reply, scroll <= stop.limit + 1);
        if (eligibility.get(reply) !== true) return target;
        const held = resolveFollowStop(target, stop, node.clientHeight - options.footerSize());
        if (!held.hold) return target;
        eligibility.set(reply, false);
        options.onStop();
        return held.target;
    };

    const passStop = () => {
        const reply = findStreamingReply(node) ?? lastReply;
        if (reply?.isConnected) eligibility.set(reply, false);
    };

    return {
        follow: () => {
            if (!options.canFollow()) return;
            if (node.scrollTop < seenTop - 1) {
                const restored = Math.min(end(), seenTop);
                if (restored - node.scrollTop > 1) node.scrollTop = restored;
            }
            const target = resolveTarget(node.scrollTop);
            if (Math.abs(target - node.scrollTop) > 0.5) node.scrollTop = target;
            seenTop = node.scrollTop;
        },
        passStop,
        passSentReply: () => {
            passStop();
            lastReply = null;
        },
        dispose: () => {
            node.removeEventListener('scroll', seeScroll);
        },
    };
};
