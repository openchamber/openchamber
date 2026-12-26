import { getFileTypeIconHref } from '@/lib/fileTypeIcons';
import { hasTextSelectionInside } from '@/lib/textSelection';
import { cn } from '@/lib/utils';
import type { TurnChangedFile, TurnGroupingContext } from '../../../lib/turns/types';
import { TURN_ACTION_GROUP_CLASS } from '../../../message/body/AssistantTurnFooter';
import { MESSAGE_FOOTER_CONTAINER_STYLE } from '../../../message/body/messageBodyStyles';
import {
    getDisplayFileName, CHANGED_FILE_CHIP_BUTTON_CLASS_NAME,
    CHANGED_FILE_CHIP_CLASS_NAME, CHANGED_FILE_CHIP_HOVER_CLASS_NAME, CHANGED_FILE_CHIP_LIMIT, CHANGED_FILE_CHIP_STYLE,
} from '../../../message/body/changedFileChip';
import { createAssistantFacts } from './assistantFacts';
import { el, iconElement, patchChildren, syncAttribute, syncChildren, syncText } from '../dom';
import type { NativeContext } from '../types';

const emptyFiles: TurnChangedFile[] = [];

function fileChip(file: TurnChangedFile, interactive: boolean, context: NativeContext, open: (file: string) => void) {
    const node = interactive
        ? el('button', CHANGED_FILE_CHIP_BUTTON_CLASS_NAME, {
            type: 'button', title: file.file, 'aria-label': context.i18n.t('chat.changedFiles.actions.openFileTitle', { path: file.file }),
        })
        : el('span', 'inline-flex h-8 max-w-full items-center', { title: file.file });
    if (interactive) {
        node.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!hasTextSelectionInside(node)) open(file.file);
        });
    }
    const pill = el('span', cn(CHANGED_FILE_CHIP_CLASS_NAME, interactive && CHANGED_FILE_CHIP_HOVER_CLASS_NAME));
    pill.style.lineHeight = CHANGED_FILE_CHIP_STYLE.lineHeight;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', cn('block h-4 w-4 flex-shrink-0', 'h-3.5 w-3.5 flex-shrink-0'));
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    const use = document.createElementNS(icon.namespaceURI, 'use');
    const themeVariant = context.assistant?.theme?.metadata.variant === 'light' ? 'light' : 'dark';
    const href = getFileTypeIconHref(file.file, { themeVariant });
    use.setAttribute('href', href);
    use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
    icon.append(use);
    const name = el('span', 'max-w-52 truncate text-foreground/80', { title: file.file });
    name.textContent = getDisplayFileName(file.file);
    pill.append(icon, name);
    if (file.additions !== undefined && file.deletions !== undefined) {
        const counts = el('span', 'inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap tabular-nums typography-meta');
        const added = el('span', 'text-[var(--status-success)]');
        const removed = el('span', 'text-[var(--status-error)]');
        added.textContent = `+${file.additions}`;
        removed.textContent = `−${file.deletions}`;
        counts.append(added, ' ', removed);
        pill.append(counts);
    }
    node.append(pill);
    return node;
}

export function createNativeAssistantFooter(touchActions: boolean) {
    const element = el('div', 'mt-2 mb-1 flex flex-col gap-y-1.5', { 'data-message-footer': '' });
    Object.assign(element.style, MESSAGE_FOOTER_CONTAINER_STYLE);
    const header = el('div', 'flex items-center gap-3');
    const factsNode = el('div', 'message-footer__facts whitespace-nowrap typography-meta text-muted-foreground');
    const facts = createAssistantFacts(factsNode);
    const actions = touchActions ? header : el('div', TURN_ACTION_GROUP_CLASS, { 'data-message-action-group': 'true' });
    const changed = el('div', 'flex flex-wrap items-center gap-x-2.5 gap-y-1');
    header.append(factsNode);
    if (!touchActions) header.append(actions);
    element.append(header);
    const overflow = el('button', CHANGED_FILE_CHIP_BUTTON_CLASS_NAME, { type: 'button' });
    const overflowPill = el('span', cn(CHANGED_FILE_CHIP_CLASS_NAME, CHANGED_FILE_CHIP_HOVER_CLASS_NAME));
    overflowPill.style.lineHeight = CHANGED_FILE_CHIP_STYLE.lineHeight;
    const overflowChevron = el('span', 'inline-flex h-[round(1.35em,1px)] items-center');
    overflowChevron.append(iconElement('arrow-up-s', 'h-3.5 w-3.5'));
    const overflowText = document.createTextNode('');
    overflow.append(overflowPill);
    let files = emptyFiles;
    let context: NativeContext;
    let turnId: string | undefined;
    let latest = false;
    let expanded = false;
    const chips = new Map<string, { file: TurnChangedFile; interactive: boolean; node: HTMLElement }>();

    const open = (file: string) => context.assistant?.openTurnDiff({
        directory: context.directory ?? null,
        panelDirectory: context.assistant?.controls.effectiveDirectory ?? null,
        file,
        sessionId: context.sessionId,
        turnId: latest ? undefined : turnId,
    });
    overflow.onclick = (event) => {
        event.stopPropagation();
        expanded = !expanded;
        paint();
        if (!expanded && overflow.ownerDocument.activeElement === overflow) {
            overflow.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
    };

    function paint() {
        const hiddenCount = files.length - CHANGED_FILE_CHIP_LIMIT;
        const nodes = (expanded ? files : files.slice(0, CHANGED_FILE_CHIP_LIMIT)).map((file) => {
            const interactive = Boolean((latest || turnId) && file.inTurnDiff !== false);
            const previous = chips.get(file.file);
            if (previous && previous.interactive === interactive && sameFile(previous.file, file)) return previous.node;
            previous?.node.remove();
            const node = fileChip(file, interactive, context, open);
            chips.set(file.file, { file, interactive, node });
            return node;
        });
        const visible = new Set(nodes);
        for (const [name, chip] of chips) {
            if (!visible.has(chip.node)) {
                chip.node.remove();
                chips.delete(name);
            }
        }
        if (hiddenCount > 0) {
            const { t } = context.i18n;
            const label = expanded ? t('chat.changedFiles.actions.showFewer') : t('chat.changedFiles.actions.otherFiles', { count: hiddenCount });
            syncAttribute(overflow, 'aria-expanded', String(expanded));
            syncAttribute(overflow, 'aria-label', label);
            syncAttribute(overflow, 'data-row-tooltip', label);
            if (!expanded) syncText(overflowText, `+${hiddenCount}`);
            syncChildren(overflowPill, [expanded ? overflowChevron : overflowText]);
            nodes.push(overflow);
        } else {
            overflow.remove();
        }
        patchChildren(changed, nodes);
    }

    return {
        element, facts, actions, touchActions,
        update(showChangedFiles: boolean, turn: TurnGroupingContext | undefined, nextContext: NativeContext) {
            const nextFiles = showChangedFiles ? turn?.changedFiles ?? emptyFiles : emptyFiles;
            const nextLatest = turn?.isLatestTurn === true;
            const nextTurnId = turn?.snapshotTurnId;
            const newPresentation = context?.i18n !== nextContext.i18n
                || context?.assistant?.theme?.metadata.variant !== nextContext.assistant?.theme?.metadata.variant;
            const needsPaint = newPresentation || files !== nextFiles || latest !== nextLatest || turnId !== nextTurnId;
            context = nextContext;
            files = nextFiles;
            latest = nextLatest;
            turnId = nextTurnId;
            if (!showChangedFiles) {
                changed.remove();
                expanded = false;
            } else if (!changed.parentNode) element.append(changed);
            if (newPresentation) {
                for (const { node } of chips.values()) node.remove();
                chips.clear();
            }
            if (needsPaint) paint();
        },
        dispose() {
            facts.dispose();
            overflow.onclick = null;
            element.remove();
        },
    };
}

function sameFile(a: TurnChangedFile, b: TurnChangedFile) {
    return a.file === b.file && a.additions === b.additions && a.deletions === b.deletions && a.inTurnDiff === b.inTurnDiff;
}
