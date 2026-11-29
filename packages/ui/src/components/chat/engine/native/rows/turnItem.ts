import { createElement } from 'react';

import { readPromptOrigin } from '@/lib/opencode/prompt-origin';
import { readShellCompletion } from '@/lib/opencode/background-shell';
import { cn } from '@/lib/utils';
import { isSkippedTimelineMessage } from '../../../lib/timelineRoles';
import { turnHeaderCanStick } from '../../../lib/turns/stickyPrompt';
import type { ChatMessageEntry, Turn } from '../../../lib/turns/types';
import { isEmptyTextPart } from '../../../message/partUtils';
import { SessionPromptNotice } from '../../../message/TimelineNotice';
import { el, islandHost, syncAttribute, syncChildren, syncClass } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext } from '../types';
import { timelineNoticeElement } from './timelineNotice';
import { createNativeUserMessage, type NativeUserMessage, type UserMessageInput } from '../user/userMessage';

const STICKY_FADE_DESKTOP = '2.25rem';
const STICKY_FADE_MOBILE = '0.75rem';

type NoticeView = { kind: 'notice'; element: HTMLElement; island: IslandHandle; key: string };
type UserView = { kind: 'user'; view: NativeUserMessage };
type MessageView = NoticeView | UserView;

export type TurnItemInput = {
    turn: Turn;
    gapBelow: boolean;
    sessionPrompt: boolean;
    animateUserOnMount: (message: ChatMessageEntry) => boolean;
    onUserAnimationConsumed: (messageId: string) => void;
};

const isHiddenRecord = (message: ChatMessageEntry): boolean => isSkippedTimelineMessage(message.info) && !readShellCompletion(message.info);

export class TurnItemView {
    readonly element: HTMLElement;
    private sticky: HTMLDivElement | null = null;
    private stickyInner: HTMLDivElement | null = null;
    private noticeBox: HTMLDivElement | null = null;
    private prompt: MessageView | null = null;
    private origin: { island: IslandHandle; element: HTMLElement } | null = null;
    private readonly notices = new Map<string, MessageView>();

    constructor(input: TurnItemInput, private context: NativeContext) {
        this.element = el('section');
        this.update(input, context);
    }

    update(input: TurnItemInput, context: NativeContext): void {
        this.context = context;
        const { turn, gapBelow, sessionPrompt } = input;
        const isMobile = context.device.isMobile;
        const headerSticks = context.settings?.stickyUserHeader === true && !sessionPrompt && turnHeaderCanStick(turn.userMessage);
        const origin = sessionPrompt ? readPromptOrigin(turn.userMessage.info) : undefined;
        const opensWithNotice = origin !== undefined || turn.userMessage.info.role !== 'user';
        const answersAtOnce = turn.assistantMessages[0]?.parts.find((part) => part.type === 'tool' || (part.type === 'text' && !isEmptyTextPart(part)))?.type === 'text';
        const hasNotices = Boolean(turn.waitingNotices?.length);
        syncClass(this.element, cn(
            'relative w-full',
            gapBelow && 'pb-2',
            opensWithNotice && (answersAtOnce ? '[&_[data-notice-row]]:pb-2' : '[&_[data-notice-row]]:pb-0'),
            headerSticks && isMobile && 'pointer-events-none [&>*]:pointer-events-auto',
            headerSticks && isMobile && !hasNotices && 'pb-4',
        ));
        syncAttribute(this.element, 'id', `turn-${turn.turnId}`);
        syncAttribute(this.element, 'data-turn-id', turn.turnId);
        syncAttribute(this.element, 'data-scroll-spy-id', turn.turnId);

        const children: Node[] = [];
        if (headerSticks) {
            this.releaseOrigin();
            if (!this.sticky || !this.stickyInner) {
                this.sticky = el('div', 'sticky top-0 z-20 [overflow-anchor:none]', { 'data-turn-sticky-header': '' });
                this.stickyInner = el('div', 'relative z-10');
                this.sticky.appendChild(this.stickyInner);
            }
            const fade = isMobile ? STICKY_FADE_MOBILE : STICKY_FADE_DESKTOP;
            this.sticky.style.backgroundImage = `linear-gradient(to bottom, var(--surface-background) calc(100% - ${fade}), transparent)`;
            const prompt = this.renderPrompt(turn.userMessage, input);
            syncChildren(this.stickyInner, prompt ? [prompt] : []);
            children.push(this.sticky);
        } else if (origin) {
            this.releasePrompt();
            const element = createElement(SessionPromptNotice, { message: turn.userMessage, origin });
            if (this.origin) this.origin.island.update(element);
            else {
                const host = islandHost();
                this.origin = { element: host, island: context.islands.mount(host, element) };
            }
            children.push(this.origin.element);
        } else {
            this.releaseOrigin();
            const prompt = this.renderPrompt(turn.userMessage, input);
            if (prompt) children.push(prompt);
        }
        if (hasNotices) {
            if (!this.noticeBox) this.noticeBox = el('div');
            this.noticeBox.setAttribute('class', cn(headerSticks && isMobile && 'mt-4'));
            const seen = new Set<string>();
            const nodes: Node[] = [];
            for (const notice of turn.waitingNotices ?? []) {
                seen.add(notice.info.id);
                const node = this.renderMessage(notice, input, this.notices.get(notice.info.id) ?? null, (view) => {
                    if (view) this.notices.set(notice.info.id, view);
                    else this.notices.delete(notice.info.id);
                });
                if (node) nodes.push(node);
            }
            for (const [id, view] of this.notices) {
                if (seen.has(id)) continue;
                disposeView(view);
                this.notices.delete(id);
            }
            syncChildren(this.noticeBox, nodes);
            children.push(this.noticeBox);
        } else {
            for (const view of this.notices.values()) disposeView(view);
            this.notices.clear();
        }
        syncChildren(this.element, children);
    }

    private renderPrompt(message: ChatMessageEntry, input: TurnItemInput): Node | null {
        return this.renderMessage(message, input, this.prompt, (view) => { this.prompt = view; });
    }

    private renderMessage(message: ChatMessageEntry, input: TurnItemInput, current: MessageView | null, keep: (view: MessageView | null) => void): Node | null {
        const notice = timelineNoticeElement(message, false);
        if (notice) {
            if (current?.kind === 'notice') {
                current.island.update(notice);
                return current.element;
            }
            if (current) disposeView(current);
            const host = islandHost();
            const view: NoticeView = { kind: 'notice', element: host, island: this.context.islands.mount(host, notice), key: message.info.id };
            keep(view);
            return host;
        }
        if (isHiddenRecord(message)) {
            if (current) disposeView(current);
            keep(null);
            return null;
        }
        const userInput: UserMessageInput = {
            message,
            animateUserOnMount: input.animateUserOnMount(message),
            onUserAnimationConsumed: input.onUserAnimationConsumed,
        };
        if (current?.kind === 'user') {
            current.view.update(userInput, this.context);
            return current.view.hidden ? null : current.view.element;
        }
        if (current) disposeView(current);
        const view: UserView = { kind: 'user', view: createNativeUserMessage(userInput, this.context) };
        keep(view);
        return view.view.hidden ? null : view.view.element;
    }

    private releasePrompt(): void {
        if (this.prompt) disposeView(this.prompt);
        this.prompt = null;
    }

    private releaseOrigin(): void {
        this.origin?.island.dispose();
        this.origin = null;
    }

    dispose(): void {
        this.releasePrompt();
        this.releaseOrigin();
        for (const view of this.notices.values()) disposeView(view);
        this.notices.clear();
    }
}

const disposeView = (view: MessageView): void => {
    if (view.kind === 'notice') view.island.dispose();
    else view.view.dispose();
};
