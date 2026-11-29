import { animate, type AnimationPlaybackControls } from 'motion';
import type { IconName } from '@/components/icon/icons';
import { isInvisibleText } from '@/lib/invisibleText';
import type { I18nKey } from '@/lib/i18n';
import type { ToolPart } from '@/lib/opencode/model';
import type { PullRequestNotice, SessionNotice } from '@/lib/opencode/session-notices';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { changeRequestTermOfUrl } from '@/lib/source-control/repositoryUrlMatcher';
import { afterDelay } from '@/lib/timing/afterDelay';
import { cn } from '@/lib/utils';
import { dispatchRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import { el, iconElement, islandHost, syncAttribute, syncChildren, syncClass, syncText } from '../dom';
import type { I18nValue, NativeContext } from '../types';
import { mountSessionNoticeDetails } from './sessionNoticeDetails';

const pullRequestEventLabels: Record<PullRequestNotice['events'][number], I18nKey> = {
    merged: 'chat.sessionNotice.pullRequest.merged',
    closed: 'chat.sessionNotice.pullRequest.closed',
    'checks-failed': 'chat.sessionNotice.pullRequest.checksFailed',
    'checks-passed': 'chat.sessionNotice.pullRequest.checksPassed',
    conflict: 'chat.sessionNotice.pullRequest.conflict',
    behind: 'chat.sessionNotice.pullRequest.behind',
    activity: 'chat.sessionNotice.pullRequest.activity',
    'queue-removed': 'chat.sessionNotice.pullRequest.queueRemoved',
};

const rowText = 'typography-meta !text-[length:var(--text-meta)] !leading-5 sm:!leading-6 tracking-normal';
const descriptionText = 'min-w-0 truncate';
const iconSize = 'h-3.5 w-3.5';
const errorIcon = 'text-[var(--status-error)]';
const durationMs = 200;
let nextDetailId = 0;

type Line = { title: string; icon: IconName; iconClass?: string };
type NoticeLine = Line & (
    { mode: 'plain' }
    | { mode: 'link'; url: string; description: string }
    | { mode: 'folded'; group: 'basic' | 'wait' | 'page' | 'lead'; text: string }
);

function noticeLine(notice: SessionNotice, t: I18nValue['t'], repositoryUrls: NonNullable<NativeContext['assistant']>['repositoryUrls'] | undefined): NoticeLine {
    switch (notice.kind) {
        case 'pull-request': {
            const term = repositoryUrls ? changeRequestTermOfUrl(notice.url, repositoryUrls) : 'pullRequest';
            const names = notice.failedChecks.join(', ');
            const authors = notice.authors.join(', ');
            const description = notice.events.map((event) => {
                if (event === 'checks-failed' && names) return t('chat.sessionNotice.pullRequest.checksFailedNames', { names });
                if (event === 'activity' && authors) return t('chat.sessionNotice.pullRequest.activityNames', { names: authors });
                if (event === 'queue-removed' && notice.queueRemovalReason) return t('chat.sessionNotice.pullRequest.queueRemovedWithReason', { reason: notice.queueRemovalReason });
                return t(pullRequestEventLabels[event]);
            }).join(' · ');
            return { mode: 'link', icon: 'git-pull-request', iconClass: notice.events.includes('checks-failed') ? errorIcon : undefined,
                title: t(changeRequestCopy('chat.sessionNotice.pullRequest.title', term), { number: notice.number }), description, url: notice.url };
        }
        case 'extension-wait':
            if (notice.timerMinutes !== undefined && notice.outcome === 'fired') {
                return { mode: 'plain', icon: 'timer', title: t('chat.waits.timerFired', { minutes: notice.timerMinutes }) };
            }
            return { mode: 'folded', group: 'wait', icon: 'timer', iconClass: notice.outcome === 'ended' ? 'text-[var(--status-warning)]' : undefined,
                title: notice.scriptMinutes === undefined ? notice.subject : t('chat.waits.script', { minutes: notice.scriptMinutes }), text: notice.summary };
        case 'page-answer': {
            const title = notice.outcome === 'answered' ? t('chat.sessionNotice.pageAnswer.answered', { title: notice.title, summary: notice.summary })
                : notice.outcome === 'declined' ? t('chat.sessionNotice.pageAnswer.declined', { title: notice.title })
                : t('chat.sessionNotice.pageAnswer.notDrawn', { title: notice.title });
            if (!notice.details) return { mode: 'plain', icon: 'survey', title };
            const failed = notice.outcome === 'ui-not-drawn';
            return { mode: 'folded', group: 'page', icon: failed ? 'error-warning' : 'survey', iconClass: failed ? errorIcon : undefined, title, text: notice.details };
        }
        case 'lead-handover':
            return { mode: 'plain', icon: 'lead', title: t('chat.sessionNotice.leadHandover', { title: notice.title }) };
        case 'lead-answer': {
            const [single] = notice.answers;
            if (single && notice.answers.length === 1 && notice.suggestions.length === 0) {
                return { mode: 'plain', icon: 'survey', title: t('chat.sessionNotice.leadAnswer', { question: single.question, answer: single.answer }) };
            }
            const text = [
                ...notice.answers.map(({ question, answer }) => `- ${question}\n  **${answer}**`),
                ...notice.suggestions.map(({ item, accepted }) => `- ${item}\n  **${t(accepted ? 'chat.leadDigest.accepted' : 'chat.leadDigest.declined')}**`),
            ].join('\n');
            return { mode: 'folded', group: 'lead', icon: 'survey', title: t('chat.sessionNotice.leadReply'), text };
        }
        case 'plugin':
            return { mode: 'folded', group: 'basic', icon: 'information', title: notice.label, text: notice.text };
        case 'restart':
            return { mode: 'folded', group: 'basic', icon: 'information', title: t('chat.sessionNotice.restart'), text: notice.text };
        case 'command-failed':
            return { mode: 'folded', group: 'basic', icon: 'error-warning', iconClass: errorIcon,
                title: t('chat.sessionNotice.commandFailed', { command: notice.command }), text: notice.text };
        case 'moved': {
            const folder = notice.folder && (notice.folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || notice.folder);
            return { mode: 'folded', group: 'basic', icon: 'information', text: notice.text,
                title: folder ? t('chat.sessionNotice.moved', { folder }) : t('chat.sessionNotice.movedUnknown') };
        }
    }
}

function noticeSummary(text: string): string {
    const flat = text.slice(0, 4000)
        .replace(/<!--\s*-->/g, '')
        .replace(/```[\w]*\n?([\s\S]*?)```/g, (_, inner: string) => inner.trim())
        .replace(/```[\w]*\n?/g, '')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
        .replace(/_{1,3}([^_]+)_{1,3}/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^>\s?/gm, '')
        .replace(/^[-*_]{3,}\s*$/gm, '')
        .replace(/\s+/g, ' ').trim();
    if (flat.length <= 400) return text.length > 4000 && flat ? `${flat}…` : flat;
    const cut = flat.lastIndexOf(' ', 400);
    return `${flat.slice(0, cut > 0 ? cut : 400).trimEnd()}…`;
}

function description(className: string, attrs?: Record<string, string>) {
    const span = el('span', className, attrs);
    span.style.color = 'var(--tools-description)';
    return span;
}

function syncIcon(wrapper: HTMLElement, icon: IconName, className = iconSize) {
    if (wrapper.querySelector('use')?.getAttribute('href') !== `#oc-${icon}`) wrapper.replaceChildren(iconElement(icon, className));
    else if (wrapper.firstElementChild) syncAttribute(wrapper.firstElementChild, 'class', cn('remixicon', className));
}

function noticeHref(url: string): string {
    try {
        if (new URL(url).protocol === 'javascript:') return "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')";
    } catch {
        return url;
    }
    return url;
}

function createNoticeLine(mode: 'plain' | 'link', openLink?: (url: string) => void) {
    const baseClass = 'flex w-full min-w-0 items-center gap-1.5';
    const element = mode === 'link'
        ? el('a', `group/notice ${baseClass} rounded-xl py-1.5 sm:py-1 ps-px pe-2 text-start focus-visible:outline-none`, { target: '_blank', rel: 'noopener noreferrer' })
        : el('div', `${baseClass} py-1.5 sm:py-1 ps-px pe-2`);
    const icon = el('span', 'flex-shrink-0');
    icon.style.color = 'var(--tools-icon)';
    const title = description(`${rowText} ${mode === 'link' ? 'flex-shrink-0 font-normal group-hover/notice:underline group-focus-visible/notice:underline' : descriptionText}`,
        mode === 'plain' ? { dir: 'auto' } : undefined);
    const changes = description(`${rowText} ${descriptionText}`);
    let url = '';
    const click = (event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        openLink?.(url);
    };
    element.append(icon, title);
    if (element instanceof HTMLAnchorElement) {
        element.append(changes);
        element.addEventListener('click', click);
    }
    return {
        element,
        update(line: Extract<NoticeLine, { mode: 'plain' | 'link' }>) {
            syncIcon(icon, line.icon, cn(iconSize, line.iconClass));
            syncText(title, line.title);
            if (line.mode === 'link') {
                url = line.url;
                syncAttribute(element, 'href', noticeHref(url));
                syncAttribute(changes, 'title', line.description);
                syncText(changes, line.description);
            } else {
                syncAttribute(title, 'title', line.title);
            }
        },
        dispose() {
            if (element instanceof HTMLAnchorElement) element.removeEventListener('click', click);
            element.remove();
        },
    };
}

function createDisclosure(blockId: string) {
    const element = el('div', undefined, { 'data-reasoning-block-id': blockId, 'data-message-text-export-root': 'true' });
    const id = `oc-notice-detail-${++nextDetailId}`;
    const button = el('div', 'group/tool flex gap-1.5 pe-2 ps-px py-1.5 sm:py-1 rounded-xl cursor-pointer items-center', { role: 'button', tabindex: '0', 'aria-controls': id });
    const heading = el('div', 'flex items-center gap-1.5 min-w-0 max-w-full');
    const icons = el('div', 'relative h-3.5 w-3.5 flex-shrink-0 cursor-pointer');
    const icon = el('div');
    const arrow = el('div');
    icon.style.color = arrow.style.color = 'var(--tools-icon)';
    icons.append(icon, arrow);
    const title = description('typography-meta font-normal !text-[length:var(--text-meta)] !leading-5 sm:!leading-6 tracking-normal');
    heading.append(icons, title);
    const summaryBox = el('div', `flex items-center gap-1 flex-1 min-w-0 ${rowText}`);
    summaryBox.style.color = 'var(--tools-description)';
    const excerpt = description(`${descriptionText} ${rowText}`);
    const empty = el('span', 'min-w-0 flex-1');
    button.append(heading, summaryBox);
    element.append(button);

    let expanded = false;
    let text: string | undefined;
    let summary = '';
    let context: NativeContext;
    let body: ReturnType<typeof buildBody> | undefined;

    function paintDisclosure() {
        syncAttribute(button, 'aria-expanded', String(expanded));
        syncAttribute(button, 'aria-label', context.i18n.t(expanded ? 'chat.sessionNotice.hideDetails' : 'chat.sessionNotice.showDetails'));
        syncClass(icon, cn('absolute inset-0 transition-opacity', expanded ? 'opacity-0' : 'group-hover/tool:opacity-0'));
        syncClass(arrow, cn('absolute inset-0 transition-opacity flex items-center justify-center', expanded ? 'opacity-100' : 'opacity-0 group-hover/tool:opacity-100'));
        syncIcon(arrow, expanded ? 'arrow-down-s' : 'arrow-right-s');
        syncChildren(summaryBox, [!expanded && summary ? excerpt : empty]);
    }

    function buildBody(value: string) {
        const region = el('div', undefined, { id });
        region.style.height = '0px';
        region.style.overflow = 'hidden';
        region.style.setProperty('overflow-anchor', 'none');
        const frame = el('div', 'relative ms-2 ps-3 pt-1 pb-2');
        const line = el('span', 'absolute cursor-pointer', { 'aria-hidden': 'true' });
        line.style.cssText = 'inset-inline-start: -6px; top: 0px; bottom: 0px; width: 12px';
        const stroke = el('span', 'absolute w-px');
        stroke.style.cssText = 'inset-inline-start: 6px; top: 0px; bottom: 0px; background-color: var(--tools-border)';
        line.append(stroke);
        const host = islandHost();
        frame.append(line, host);
        region.append(frame);
        element.append(region);

        let animation: AnimationPlaybackControls | undefined;
        let cancelClose: (() => void) | undefined;
        let mounted = false;

        function move() {
            if (!mounted) return;
            animation?.stop();
            region.style.overflow = 'hidden';
            region.style.height = expanded ? '0px' : `${region.scrollHeight}px`;
            const next = animate(region, { height: expanded ? 'auto' : '0px' }, { duration: durationMs / 1000, ease: 'easeOut' });
            animation = next;
            void next.finished.then(() => {
                if (animation !== next) return;
                animation = undefined;
                if (expanded) {
                    region.style.height = 'auto';
                    region.style.overflow = 'visible';
                }
            }).catch(() => undefined);
        }

        const details = mountSessionNoticeDetails(host, context.islands, value, blockId, () => {
            mounted = true;
            if (expanded) move();
        });
        const click = (event: MouseEvent) => { event.stopPropagation(); toggle(); };
        line.addEventListener('click', click);
        return {
            update: details.update,
            paint() {
                cancelClose?.();
                cancelClose = undefined;
                region.setAttribute('aria-hidden', String(!expanded));
                frame.style.opacity = expanded ? '1' : '0';
                frame.style.transform = expanded ? 'translateY(0)' : 'translateY(-4px)';
                frame.style.transition = 'opacity 180ms ease-out, transform 180ms ease-out';
                move();
                if (!expanded) {
                    cancelClose = afterDelay(durationMs, () => {
                        clearBody();
                        context.islands.requestCommit?.();
                    });
                }
            },
            dispose() {
                cancelClose?.();
                const running = animation;
                animation = undefined;
                running?.stop();
                line.removeEventListener('click', click);
                details.dispose();
                region.remove();
            },
        };
    }

    function clearBody() {
        body?.dispose();
        body = undefined;
    }

    function toggle() {
        if (text === undefined) return;
        if (!expanded) dispatchRowExpand(element);
        expanded = !expanded;
        paintDisclosure();
        body ??= buildBody(text);
        body.paint();
        context.islands.requestCommit?.();
    }

    function keyDown(event: KeyboardEvent) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        toggle();
    }

    button.addEventListener('click', toggle);
    button.addEventListener('keydown', keyDown);
    return {
        element,
        update(line: Extract<NoticeLine, { mode: 'folded' }>, nextContext: NativeContext) {
            context = nextContext;
            if (isInvisibleText(line.text)) {
                clearBody();
                text = undefined;
                element.remove();
                return;
            }
            if (text !== line.text) {
                text = line.text;
                summary = noticeSummary(text);
                syncText(excerpt, summary);
                syncAttribute(excerpt, 'title', summary);
                body?.update(text);
                if (expanded && !body) {
                    body = buildBody(text);
                    body.paint();
                }
            }
            syncText(title, line.title);
            syncIcon(icon, line.icon, cn(iconSize, line.iconClass));
            paintDisclosure();
        },
        get visible() { return text !== undefined; },
        dispose() {
            button.removeEventListener('click', toggle);
            button.removeEventListener('keydown', keyDown);
            clearBody();
            element.remove();
        },
    };
}

export function createSessionNotice(blockId: string) {
    const node = document.createComment('');
    let row: ReturnType<typeof createNoticeLine> | undefined;
    let folded: ReturnType<typeof createDisclosure> | undefined;
    let kind: 'plain' | 'link' | Extract<NoticeLine, { mode: 'folded' }>['group'] | undefined;
    let part: ToolPart | undefined;
    let t: I18nValue['t'] | undefined;
    let context: NativeContext | undefined;

    return {
        node,
        get element() { return row?.element ?? (folded?.visible ? folded.element : undefined); },
        update(nextPart: ToolPart, notice: SessionNotice, nextContext: NativeContext) {
            const same = part === nextPart && t === nextContext.i18n.t && context?.assistant?.repositoryUrls === nextContext.assistant?.repositoryUrls;
            context = nextContext;
            if (same) return;
            part = nextPart;
            t = context.i18n.t;
            const line = noticeLine(notice, t, context.assistant?.repositoryUrls);
            const nextKind = line.mode === 'folded' ? line.group : line.mode;
            if (kind !== nextKind) {
                row?.dispose();
                folded?.dispose();
                row = folded = undefined;
                kind = nextKind;
            }
            if (line.mode === 'folded') {
                folded ??= createDisclosure(blockId);
                folded.update(line, context);
            } else {
                row ??= createNoticeLine(line.mode, (url) => context?.assistant?.openNoticeLink(url));
                row.update(line);
            }
        },
        dispose() {
            row?.dispose();
            folded?.dispose();
        },
    };
}
