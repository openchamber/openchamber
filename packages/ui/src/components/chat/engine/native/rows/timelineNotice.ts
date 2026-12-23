import { createElement } from 'react';
import type { IconName } from '@/components/icon/icons';
import { buttonVariants } from '@/components/ui/button-variants';
import { readShellCompletion } from '@/lib/opencode/background-shell';
import { readDispatchedSessionResult } from '@/lib/opencode/dispatched-session';
import type { Message } from '@/lib/opencode/model';
import type { PromptOrigin } from '@/lib/opencode/prompt-origin';
import { readSessionNotice, sessionNoticePart } from '@/lib/opencode/session-notices';
import { isRunningSubagentRunMessage, readSubagentRun } from '@/lib/opencode/subagent-run';
import { OPENCODE_TOOLS } from '@/lib/opencode/tools';
import { readShareAnswer } from '@/lib/share-pages/answer';
import { cn } from '@/lib/utils';
import { readWorkflowReport } from '@/lib/workflows/report';
import { isBackgroundReportEntry, isTimelineNoticeRole } from '../../../lib/timelineRoles';
import { getFullText } from '../../../lib/messagePreview';
import type { ChatMessageEntry } from '../../../lib/turns/types';
import { shellCommandOf } from '../../../message/shellCommandOf';
import { rewindModesFor } from '../../../message/rewindModes';
import { UserActionOverlay } from '../user/UserActionOverlay';
import { toShellRow, toSubagentToolPart } from '../../../message/timelineNoticeToolParts';
import { NAME_SLOT, readWake, subagentWake, WORKFLOW_REPORT_ICONS } from '../../../message/wake';
import { machinePlaceLabel } from '../../../machinePlaceLabel';
import { createSessionNotice } from '../assistant/sessionNotice';
import { el, iconElement, syncAttribute, syncChildren, syncClass, syncText } from '../dom';
import { createExpandableToolRow } from '../tools';
import type { OverlayHandle } from '../islandHub';
import type { NativeContext } from '../types';
import { createNoticeDisclosure } from './noticeDisclosure';

const ACTION_CLASS = 'h-6 w-6 text-muted-foreground bg-transparent hover:text-foreground hover:!bg-transparent active:!bg-transparent focus-visible:!bg-transparent focus-visible:ring-2 focus-visible:ring-ring';
const QUIET_CLASS = 'inline-flex h-6 items-center gap-1.5 whitespace-nowrap typography-meta text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground';

type NoticeInput = { message: ChatMessageEntry; isFirstRow?: boolean; origin?: PromptOrigin; inline?: boolean };

export function isNoticeEntry({ info }: ChatMessageEntry): boolean {
    return isTimelineNoticeRole(info.role) || Boolean(readSessionNotice(info) || readShellCompletion(info) || isBackgroundReportEntry(info));
}

function readNotice(info: Message) {
    const notice = readSessionNotice(info);
    if (notice) return { kind: 'session' as const, notice, part: sessionNoticePart(info, notice, info.id, 'before') };
    if (info.role === 'compaction') return { kind: 'compaction' as const, info };
    if (info.role === 'shell') return { kind: 'shell' as const, ...toShellRow(info) };
    if (info.role !== 'synthetic') return;
    const run = readSubagentRun(info);
    if (run) return run.called ? { kind: 'called' as const, run } : { kind: 'subagent' as const, run, info };
    const dispatched = readDispatchedSessionResult(info);
    if (dispatched) return { kind: 'dispatched' as const, dispatched };
    const workflow = readWorkflowReport(info);
    if (workflow) return { kind: 'workflow' as const, workflow };
    const share = readShareAnswer(info);
    if (share) return { kind: 'share' as const, share };
    const shell = readShellCompletion(info);
    if (shell) return { kind: 'wake' as const, shell, command: shellCommandOf(info) };
}

function wakeTitle(title: string, name: string): (Node | string)[] {
    const [before, after] = title.split(NAME_SLOT);
    if (after === undefined) return [title];
    const label = el('bdi');
    label.style.color = 'var(--tools-title)';
    label.textContent = name;
    return [before, label, after];
}

function noticeAction(icon: IconName, listener: () => void, external = false) {
    const button = el('button', external ? QUIET_CLASS : cn(buttonVariants({ variant: 'ghost', size: 'icon', className: ACTION_CLASS })), {
        type: 'button', 'data-slot': external ? undefined : 'tooltip-trigger', 'data-size': external ? undefined : 'icon',
    });
    const text = document.createTextNode('');
    button.append(iconElement(icon, external ? 'size-3.5 shrink-0' : 'h-3 w-3'));
    if (external) button.append(text);
    button.onclick = (event) => { if (external) event.stopPropagation(); listener(); };
    if (external) button.onpointerdown = (event) => event.stopPropagation();
    return {
        button,
        update(label: string, tooltip: string) {
            syncAttribute(button, 'aria-label', external ? undefined : label);
            syncAttribute(button, 'data-row-tooltip', tooltip);
            if (external) syncText(text, label);
        },
        dispose() { button.onclick = null; button.onpointerdown = null; },
    };
}

export class TimelineNoticeView {
    readonly element = el('div', undefined, { 'data-notice-row': '' });
    private readonly column = el('div', 'chat-message-column');
    private context: NativeContext;
    private input: NoticeInput;
    private data: ReturnType<typeof readNotice>;
    private kind: NonNullable<ReturnType<typeof readNotice>>['kind'] | 'prompt' | undefined;
    private details?: ReturnType<typeof createNoticeDisclosure>;
    private sessionNotice?: ReturnType<typeof createSessionNotice>;
    private tool?: ReturnType<typeof createExpandableToolRow>;
    private group?: HTMLElement;
    private actions?: HTMLElement;
    private external?: ReturnType<typeof noticeAction>;
    private revert?: ReturnType<typeof noticeAction>;
    private revertOverlay?: OverlayHandle;
    private fork?: ReturnType<typeof noticeAction>;
    private compactionLine?: HTMLElement;
    private modelTitle?: string;
    private compactionError?: HTMLElement;

    constructor(input: NoticeInput, context: NativeContext) {
        this.input = input;
        this.context = context;
        this.element.append(this.column);
        this.draw(input, context);
    }

    update(input: NoticeInput, context: NativeContext) {
        const { origin } = this.input;
        if (this.input.message === input.message && this.input.isFirstRow === input.isFirstRow && this.context === context
            && origin?.sessionID === input.origin?.sessionID && origin?.title === input.origin?.title) return;
        this.draw(input, context);
    }

    get visible() { return this.kind !== undefined; }

    private draw(input: NoticeInput, context: NativeContext) {
        const info = input.message.info;
        if (info !== this.input.message.info || !this.data) this.data = readNotice(info);
        const data = this.data;
        const kind = input.origin ? 'prompt' : data?.kind;
        if (kind !== this.kind || info.id !== this.input.message.info.id || info.sessionID !== this.input.message.info.sessionID) this.dispose();
        this.input = input;
        this.context = context;
        this.kind = kind;
        if (!kind) return;
        const mobile = context.notices?.mobile ?? context.device.isMobile;
        const { t } = context.i18n;
        syncClass(this.column, input.inline ? '' : 'chat-message-column');
        syncAttribute(this.element, 'data-folded-message-id', input.inline ? info.id : undefined);
        syncClass(this.element, input.inline ? 'w-full' : cn('w-full', kind === 'compaction' ? 'pt-1' : 'pb-2', kind === 'shell' && input.isFirstRow && (mobile ? 'pt-2' : 'pt-4')));

        if (input.origin) {
            const title = context.notices?.session(input.origin.sessionID)?.title?.trim() || input.origin.title;
            const details = this.disclosure({
                text: getFullText(input.message.parts), icon: 'chat-ai-3',
                title: () => title ? wakeTitle(t('chat.message.userText.promptedBy', { title: NAME_SLOT }), title) : [t('chat.message.userText.promptedByUnknown')],
                expand: t('chat.sessionNotice.showDetails'), collapse: t('chat.sessionNotice.hideDetails'),
                action: this.openAction(),
            });
            this.drawGroup(details, false, info.id);
        } else if (data?.kind === 'session') {
            this.sessionNotice ??= createSessionNotice(data.part.id);
            this.sessionNotice.update(data.part, data.notice, context);
            const block = this.sessionNotice.element;
            syncChildren(this.column, block ? [block] : []);
        } else if (data?.kind === 'shell' || data?.kind === 'subagent') {
            const childStart = data.kind === 'subagent' ? context.notices?.session(data.run.childSessionID)?.created : undefined;
            if (data.kind === 'shell') this.drawTool(data);
            else {
                const part = toSubagentToolPart(data.info, data.run, childStart ?? info.time.created);
                this.drawGroup(this.drawTool({ part }), !isRunningSubagentRunMessage(info.id));
            }
        } else if (data?.kind === 'compaction') this.drawCompaction(data.info);
        else if (data) {
            const wake = data.kind === 'called'
                ? subagentWake(data.run, t, 'notice', context.agents, context.toolRows?.resolvePresentation(OPENCODE_TOOLS.subagent)?.title)
                : readWake(info, t);
            if (!wake) return;
            const answer = data.kind === 'dispatched' || data.kind === 'called';
            const place = data.kind === 'dispatched' && context.notices?.hasPairedMachines
                ? machinePlaceLabel(t, data.dispatched.machine?.name, data.dispatched.chosenByAuto) : undefined;
            const workflow = data.kind === 'workflow';
            const share = data.kind === 'share' ? data.share : undefined;
            const summary = share && (share.summary?.replace(/\s+/g, ' ') ?? share.title.trim());
            const text = data.kind === 'dispatched' ? data.dispatched.output : data.kind === 'called' ? data.run.output
                : data.kind === 'workflow' ? data.workflow.output : data.kind === 'share' ? data.share.output
                : `${data.shell.output}\n\n\`\`\`\`sh\n${data.command}\n\`\`\`\``;
            const disclosure = this.disclosure({
                text, icon: data.kind === 'workflow' ? WORKFLOW_REPORT_ICONS[data.workflow.state] : wake.icon, failed: wake.failed,
                title: () => share ? [summary ? t('chat.sharePage.answer.title', { label: share.label, summary })
                    : t('chat.sharePage.answer.titleUntitled', { label: share.label })] : data.kind === 'wake' ? [wake.title]
                    : wakeTitle(wake.title, wake.name),
                place,
                expand: t(answer ? 'chat.dispatchedSession.showAnswer' : workflow ? 'chat.workflow.report.show' : share ? 'chat.sharePage.answer.show' : 'chat.sessionNotice.showDetails'),
                collapse: t(answer ? 'chat.dispatchedSession.hideAnswer' : workflow ? 'chat.workflow.report.hide' : share ? 'chat.sharePage.answer.hide' : 'chat.sessionNotice.hideDetails'),
                action: answer ? this.openAction() : undefined,
            });
            syncChildren(this.column, disclosure ? [disclosure] : []);
        }
    }

    private drawTool(input: Parameters<typeof createExpandableToolRow>[0]) {
        const context = this.context;
        const toolContext = context.notices && context.notices.mobile !== context.device.isMobile
            ? { ...context, device: { ...context.device, isMobile: context.notices.mobile } } : context;
        if (this.tool) this.tool.update(input, toolContext);
        else this.tool = createExpandableToolRow(input, toolContext);
        if (this.kind === 'shell') syncChildren(this.column, [this.tool.element]);
        return this.tool.element;
    }

    private disclosure(input: Parameters<ReturnType<typeof createNoticeDisclosure>['update']>[0]) {
        this.details ??= createNoticeDisclosure(this.input.message.info.id);
        return this.details.update(input, this.context) ? this.details.element : undefined;
    }

    private drawCompaction(info: Extract<Message, { role: 'compaction' }>) {
        const { t } = this.context.i18n;
        const running = info.status === 'running';
        const failed = info.status === 'failed';
        const summary = info.summary.trim();
        const model = info.status === 'completed' && info.model ? `${info.model.providerID}/${info.model.id}` : undefined;
        const label = t(running ? 'chat.compaction.running' : failed ? 'chat.compaction.failed' : 'chat.compaction.completed');
        const icon = failed ? 'error-warning' : 'scissors';
        const title = () => {
            if (!model) return [label];
            const name = el('bdi', 'font-normal break-all', { title: model });
            name.style.color = 'var(--tools-description)';
            name.textContent = ` · ${model}`;
            return [label, name];
        };
        const details = this.disclosure({ text: summary, title, icon, failed, streaming: running,
            expand: t('chat.compaction.showSummary'), collapse: t('chat.compaction.hideSummary') });
        const nodes: HTMLElement[] = details ? [details] : [];
        if (!running && !summary) {
            this.compactionLine ??= el('div', 'flex items-center gap-1.5 py-1.5 sm:py-1 ps-px typography-meta');
            this.compactionLine.style.color = 'var(--tools-description)';
            const glyph = iconElement(icon, cn('h-3.5 w-3.5 shrink-0', failed && 'text-[var(--status-error)]'));
            if (!failed) glyph.style.color = 'var(--tools-icon)';
            const text = el('span');
            text.append(...title());
            const signature = `${icon}:${label}:${model ?? ''}`;
            if (this.modelTitle !== signature) {
                this.modelTitle = signature;
                this.compactionLine.replaceChildren(glyph, text);
            }
            nodes.push(this.compactionLine);
        }
        if (info.error) {
            this.compactionError ??= el('div', 'ps-5 typography-meta text-[var(--status-error)] break-words');
            syncText(this.compactionError, info.error.message);
            nodes.push(this.compactionError);
        }
        syncChildren(this.column, nodes);
    }

    private drawGroup(content: Node | undefined, canCut: boolean, messageId?: string) {
        const { notices, i18n: { t } } = this.context;
        this.group ??= el('div', 'group/subagent-run relative');
        syncAttribute(this.group, 'data-message-id', messageId);
        const nodes = content ? [content] : [];
        if (canCut && notices?.surface !== 'peek') {
            this.actions ??= el('div');
            this.revert ??= noticeAction('arrow-go-back', () => {
                if (this.context.conversationOnlyRewind === undefined) return;
                const { sessionID, id } = this.input.message.info;
                if (!this.context.conversationOnlyRewind) {
                    this.context.notices?.revert(sessionID, id, { files: true });
                    return;
                }
                const anchor = this.revert?.button;
                const overlays = this.context.overlays;
                if (!anchor || !overlays) return;
                if (this.revertOverlay) { this.closeRewindMenu(true); return; }
                const { i18n: { t }, device } = this.context;
                const sheet = device.isMobile || device.isTablet;
                syncAttribute(anchor, 'data-popup-open', '');
                syncAttribute(anchor, 'aria-expanded', 'true');
                this.revertOverlay = overlays.open(anchor, createElement(UserActionOverlay, {
                    anchor, sheet, title: t('chat.messageBody.actions.revert'), timestamp: null,
                    initialItem: document.activeElement === anchor ? 'first' : undefined,
                    close: (restoreFocus) => this.closeRewindMenu(restoreFocus),
                    actions: rewindModesFor(this.context.conversationOnlyRewind).map(({ label, files }) => ({
                        id: label, label: t(label), icon: 'arrow-go-back' as const,
                        run: () => this.context.notices?.revert(sessionID, id, { files }),
                    })),
                }));
            });
            if (!this.context.conversationOnlyRewind) this.closeRewindMenu(false);
            this.revert.update(t('chat.messageBody.actions.revertAria'), t('chat.messageBody.actions.revert'));
            syncAttribute(this.revert.button, 'disabled', this.context.conversationOnlyRewind === undefined ? '' : undefined);
            syncAttribute(this.revert.button, 'aria-haspopup', this.context.conversationOnlyRewind
                ? (this.context.device.isMobile || this.context.device.isTablet ? 'dialog' : 'menu') : undefined);
            syncAttribute(this.revert.button, 'aria-expanded', this.context.conversationOnlyRewind ? String(Boolean(this.revertOverlay)) : undefined);
            const buttons = [this.revert.button];
            if (notices?.surface !== 'mini-chat') {
                this.fork ??= noticeAction('git-branch', () => {
                    const { sessionID, id } = this.input.message.info;
                    this.context.notices?.fork(sessionID, id);
                });
                this.fork.update(t('chat.messageBody.actions.forkAria'), t('chat.messageBody.actions.fork'));
                buttons.push(this.fork.button);
            }
            syncClass(this.actions, cn('flex items-center justify-end gap-1.5', (notices?.mobile ?? this.context.device.isMobile) ? 'opacity-100'
                : 'absolute end-0 top-0.5 bg-background ps-2 pointer-events-none opacity-0 transition-opacity duration-150 group-hover/subagent-run:pointer-events-auto group-hover/subagent-run:opacity-100 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 has-[[data-popup-open]]:pointer-events-auto has-[[data-popup-open]]:opacity-100'));
            syncChildren(this.actions, buttons);
            nodes.push(this.actions);
        } else {
            this.closeRewindMenu(false);
        }
        syncChildren(this.group, nodes);
        syncChildren(this.column, [this.group]);
    }

    private openAction() {
        this.external ??= noticeAction('external-link', () => {
            const id = this.input.origin?.sessionID ?? (this.data?.kind === 'dispatched' ? this.data.dispatched.sessionID
                : this.data?.kind === 'called' ? this.data.run.childSessionID : undefined);
            if (id) this.context.notices?.open(id);
        }, true);
        const { t } = this.context.i18n;
        this.external.update(t('chat.dispatchedSession.open'), t('contextTooltips.chat.dispatchedOpen'));
        return this.external.button;
    }

    private closeRewindMenu(restoreFocus: boolean) {
        this.revertOverlay?.close();
        this.revertOverlay = undefined;
        const anchor = this.revert?.button;
        if (!anchor) return;
        syncAttribute(anchor, 'data-popup-open', undefined);
        syncAttribute(anchor, 'aria-expanded', 'false');
        if (restoreFocus && anchor.isConnected) anchor.focus();
    }

    dispose() {
        this.closeRewindMenu(false);
        this.details?.dispose();
        this.details = undefined;
        this.sessionNotice?.dispose();
        this.sessionNotice = undefined;
        this.tool?.dispose();
        this.tool = undefined;
        this.external?.dispose();
        this.revert?.dispose();
        this.fork?.dispose();
        this.external = this.revert = this.fork = undefined;
        this.group = this.actions = this.compactionLine = this.compactionError = undefined;
        this.modelTitle = undefined;
        this.column.replaceChildren();
    }
}
