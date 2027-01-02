import { readRoomAddedForCard } from '@/components/chat/composer/state/composerInsetReaders';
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

    const resolveTarget = (scroll: number, target: number): number => {
        const streaming = findStreamingReply(node);
        const reply = streaming ?? (lastReply?.isConnected ? lastReply : null);
        lastReply = streaming;
        if (!reply) return target;
        if (eligibility.get(reply) === false) return target;
        const stop = readFollowStop(node, reply);
        if (!eligibility.has(reply)) eligibility.set(reply, scroll <= stop.limit + 1);
        if (eligibility.get(reply) !== true) return target;
        const cardRoom = readRoomAddedForCard(node.closest<HTMLElement>('[data-composer-bound]'));
        const held = resolveFollowStop(target, stop, node.clientHeight - options.footerSize() + cardRoom);
        if (!held.hold) return target;
        eligibility.set(reply, false);
        options.onStop();
        return Math.max(held.target, Math.min(scroll, held.target + cardRoom));
    };

    const passStop = () => {
        const reply = findStreamingReply(node) ?? lastReply;
        if (reply?.isConnected) eligibility.set(reply, false);
    };

    return {
        follow: () => {
            if (!options.canFollow()) return;
            const currentEnd = end();
            let currentTop = node.scrollTop;
            if (currentTop < seenTop - 1) {
                const restored = Math.min(currentEnd, seenTop);
                if (restored - currentTop > 1) {
                    node.scrollTop = restored;
                    currentTop = node.scrollTop;
                }
            }
            if (Math.abs(currentEnd - currentTop) <= 0.5) {
                if (!lastReply?.isConnected) {
                    const streaming = findStreamingReply(node);
                    if (streaming) {
                        lastReply = streaming;
                        if (!eligibility.has(streaming)) eligibility.set(streaming, true);
                    }
                }
                seenTop = currentTop;
                return;
            }
            const target = resolveTarget(currentTop, currentEnd);
            if (Math.abs(target - currentTop) > 0.5) {
                node.scrollTop = target;
                seenTop = node.scrollTop;
            } else {
                seenTop = currentTop;
            }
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
