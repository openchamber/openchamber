import { openSkillSettings } from '@/components/sections/skills/openSkillSettings';
import type { IconName } from '@/components/icon/icons';
import { getFileTypeIconHref } from '@/lib/fileTypeIcons';
import {
    buildAgentMentionUrl, INLINE_REFERENCE_CHIP_CLASS, INTERACTIVE_REFERENCE_CHIP_CLASS, REFERENCE_CHIP_LABEL_CLASS,
} from '@/lib/messages/inlineMessageLinks';
import { getDirectoryForFilePath } from '@/lib/path-utils';
import { appOwnOrigins } from '@/lib/router/appOrigins';
import { openSessionLink } from '@/lib/router/openSessionFromRoute';
import { findSessionLinks, parseSessionLink, sessionLinkKey, type SessionLinkTarget } from '@/lib/sessionLinks';
import { useUIStore } from '@/stores/useUIStore';
import { findAttachmentCitationRanges } from '../../../attachmentCitations';
import { resolveKnownName } from '../../../composer/language/prefixTokens';
import { isVSCodeRuntime } from '@/lib/desktop';
import type { ContextPartPayload } from '@/lib/messages/contextParts';
import { joinChipPunctuation } from '../../../message/parts/attachmentCitationChips';
import { markPlainTextLineDirections } from '../../../message/parts/plainTextLineDirection';
import { inlineReferenceRanges, type ReferenceLinkChips } from '../../../message/parts/referenceLinkChips';
import type { SessionMentionChips } from '../../../message/parts/sessionMentionChips';
import { SKILL_TOKEN_PATTERN } from '../../../message/parts/userTextPartContent';
import type { AgentMentionInfo } from '../../../message/types';
import { isSkillFilePath } from '../../../work-status/loadedSkills';
import { el, iconElement } from '../dom';
import type { NativeContext } from '../types';

type InlineNode = string | HTMLElement;
const isChip = (node: InlineNode): node is HTMLElement => node instanceof HTMLElement;
const CHIP_ICON_CLASS = 'h-[1.1em] w-[1.1em] shrink-0';

const addLabel = (chip: HTMLElement, label: string, icon: SVGSVGElement) => {
    const labelNode = el('span', REFERENCE_CHIP_LABEL_CLASS);
    labelNode.textContent = label;
    chip.append(icon, labelNode);
};

export function inlineButtonStyle(button: HTMLElement): void {
    button.style.minHeight = '0';
    button.style.minWidth = '0';
}

function chipButton(label: string, title: string, icon: IconName, activate: (event: MouseEvent) => void, isolate = false) {
    const button = el('button', `${INTERACTIVE_REFERENCE_CHIP_CLASS}${isolate ? ' [unicode-bidi:isolate]' : ''}`, {
        type: 'button', dir: isolate ? 'ltr' : undefined, title,
    });
    inlineButtonStyle(button);
    addLabel(button, label, iconElement(icon, CHIP_ICON_CLASS));
    button.onclick = (event) => {
        event.stopPropagation();
        activate(event);
    };
    return button;
}

export function openSkill(context: NativeContext, name: string): void {
    const paths = context.user?.skillPaths;
    if (!paths?.has(name)) return;
    const path = paths.get(name);
    if (!isSkillFilePath(path)) {
        openSkillSettings(name, context.directory);
        return;
    }
    useUIStore.getState().openContextFile(context.directory || getDirectoryForFilePath('', path) || '/', path);
}

function splitChips<R extends { start: number; end: number }>(
    text: string,
    ranges: readonly R[],
    makeChip: (range: R) => HTMLElement | undefined,
): InlineNode[] {
    const nodes: InlineNode[] = [];
    let cursor = 0;
    for (const range of ranges) {
        const chip = makeChip(range);
        if (!chip) continue;
        if (range.start > cursor) nodes.push(text.slice(cursor, range.start));
        nodes.push(chip);
        cursor = range.end;
    }
    if (cursor < text.length || nodes.length === 0) nodes.push(text.slice(cursor));
    return nodes;
}

const splitStrings = (nodes: readonly InlineNode[], split: (text: string) => InlineNode[]): InlineNode[] => (
    nodes.flatMap((node) => isChip(node) ? [node] : split(node))
);

function splitSkills(text: string, context: NativeContext): InlineNode[] {
    const paths = context.user?.skillPaths;
    if (!paths?.size) return [text];
    const runs: InlineNode[] = [];
    let cursor = 0;
    for (const match of text.matchAll(SKILL_TOKEN_PATTERN)) {
        const prefix = match[1] || '';
        const name = resolveKnownName(match[2], (candidate) => paths.has(candidate));
        if (!name) continue;
        if (match.index > cursor) runs.push(text.slice(cursor, match.index));
        if (prefix) runs.push(prefix);
        runs.push(chipButton(name, `$${name}`, 'book-open', () => openSkill(context, name), true));
        cursor = match.index + prefix.length + name.length + 1;
    }
    if (cursor < text.length || runs.length === 0) runs.push(text.slice(cursor));
    return runs;
}

function insertAgent(nodes: InlineNode[], mention: AgentMentionInfo | undefined): InlineNode[] {
    if (!mention?.token) return nodes;
    for (let index = 0; index < nodes.length; index++) {
        const text = nodes[index];
        if (isChip(text)) continue;
        const offset = text.indexOf(mention.token);
        if (offset === -1) continue;
        const agent = el('a', 'text-primary hover:underline [unicode-bidi:isolate]', {
            href: buildAgentMentionUrl(mention.name), dir: 'ltr', target: '_blank', rel: 'noopener noreferrer',
        });
        agent.textContent = mention.token;
        agent.onclick = (event) => event.stopPropagation();
        nodes.splice(index, 1, text.slice(0, offset), agent, text.slice(offset + mention.token.length));
        break;
    }
    return nodes;
}

export function attachmentCitationNodes(
    text: string, filenames: readonly string[], themeVariant: 'light' | 'dark', isOpenable?: (name: string) => boolean,
): InlineNode[] {
    if (!filenames.length) return [text];
    return splitChips(text, findAttachmentCitationRanges(text, [...filenames]), ({ start, end }) => {
        const name = text.slice(start + 1, end - 1).trim();
        const openable = isOpenable?.(name);
        const node = openable
            ? el('button', INTERACTIVE_REFERENCE_CHIP_CLASS, { type: 'button', 'data-attachment-open': name, title: name })
            : el('span', INLINE_REFERENCE_CHIP_CLASS, { title: name });
        if (openable) inlineButtonStyle(node);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'block flex-shrink-0 h-[1.1em] w-[1.1em] shrink-0');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        const use = document.createElementNS(svg.namespaceURI, 'use');
        const href = getFileTypeIconHref(name, { themeVariant });
        use.setAttribute('href', href);
        use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
        svg.append(use);
        addLabel(node, name, svg);
        return node;
    });
}

export function plainUserText(
    text: string,
    mention: AgentMentionInfo | undefined,
    filenames: readonly string[],
    isOpenable: (name: string) => boolean,
    sessions: SessionMentionChips,
    references: ReferenceLinkChips,
    context: NativeContext,
): InlineNode[] {
    let nodes = insertAgent(splitSkills(text, context), mention);
    if (sessions.size) {
        const origins = appOwnOrigins();
        nodes = splitStrings(nodes, (run) => splitChips(run, findSessionLinks(run, origins), ({ target }) => sessionChip(target, sessions)));
    }
    if (references.size) {
        nodes = splitStrings(nodes, (run) => splitChips(run, inlineReferenceRanges(run), ({ link }) => referenceChip(link, references, context)));
    }
    nodes = splitStrings(nodes, (run) => attachmentCitationNodes(run, filenames, context.user?.themeVariant ?? 'dark', isOpenable));
    return markPlainTextLineDirections(joinChipPunctuation(nodes, isChip, (chip, trailing) => {
        const wrap = el('span', 'whitespace-nowrap');
        wrap.append(chip, trailing);
        return wrap;
    }), isChip, (dir) => el('span', undefined, { 'data-oc-line-dir': dir, 'aria-hidden': 'true' }));
}

function sessionChip(target: SessionLinkTarget, sessions: SessionMentionChips) {
    const chip = sessions.get(sessionLinkKey(target));
    return chip && chipButton(chip.label, chip.title, chip.icon, () => void openSessionLink(target.sessionId, target.messageId));
}

export function pageChip(page: Extract<ContextPartPayload, { kind: 'shared-page' }>, context: NativeContext) {
    const title = page.title || context.i18n.t('chat.sharedPage.chip.label', { host: page.host });
    const button = chipButton(title, title, 'pages', () => {
        if (page.receivedId) context.user?.openReceivedPage(page.receivedId, title);
    });
    button.dataset.component = 'received-page-pill';
    button.disabled = !page.receivedId || isVSCodeRuntime();
    button.lastElementChild?.setAttribute('dir', 'auto');
    return button;
}

function referenceChip(href: string, references: ReferenceLinkChips, context: NativeContext) {
    const reference = references.get(href);
    if (!reference) return;
    if ('page' in reference) return pageChip(reference.page, context);
    const { chip, url } = reference;
    return chipButton(chip.label, chip.title, chip.icon, (event) => {
        event.preventDefault();
        context.user?.openAttachment({ kind: 'external', url }, event);
    }, true);
}

export function userMarkdownLink(href: string, sessions: SessionMentionChips, references: ReferenceLinkChips, context: NativeContext) {
    const target = sessions.size > 0 ? parseSessionLink(href, appOwnOrigins()) : null;
    return (target && sessionChip(target, sessions)) || referenceChip(href, references, context);
}
