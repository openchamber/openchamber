import { attachmentBasename } from '@/lib/attachmentIdentity';
import {
    attachmentCitationsOutsideCode, findAttachmentPart, getIssueLinkKind, resolveAttachmentOpenTarget,
} from '@/lib/messages/attachmentPreview';
import { extractTerminalContexts } from '@/lib/messages/terminalContext';
import type { FilePart, Part } from '@/lib/opencode/model';
import { userMarkdownCodeRanges } from './userTextPartContent';

const textSelector = '[data-user-text-part]';

const chipFits = (chip: HTMLElement, viewport: HTMLElement): boolean => (
    viewport.scrollHeight <= viewport.clientHeight
    || chip.getBoundingClientRect().bottom + viewport.scrollTop <= viewport.getBoundingClientRect().top + viewport.clientHeight + 1
);

export function observeAttachmentTileVisibility(
    container: HTMLElement, parts: readonly Part[], plain: boolean, onCovered: (covered: ReadonlySet<FilePart>) => void,
): () => void {
    const files = parts.filter((part): part is FilePart => part.type === 'file' && Boolean(part.url));
    const candidates = new Map<string, FilePart>();
    for (const file of files) {
        if (!file.filename || file.mime?.startsWith('image/') || getIssueLinkKind(file) !== null) continue;
        const name = attachmentBasename(file.filename).trim().toLowerCase();
        if (findAttachmentPart(name, files) !== file || resolveAttachmentOpenTarget(file, files) === null) continue;
        candidates.set(name, file);
    }
    let covered: Set<FilePart> | undefined;
    if (!candidates.size) {
        onCovered(new Set());
        return () => {};
    }

    const proseByPart = new Map<string, Map<string, boolean[]>>();
    if (plain) {
        const names = [...candidates.keys()];
        for (const part of parts) {
            if (part.type !== 'text' || !part.text.includes('[')) continue;
            const { visibleText } = extractTerminalContexts(part.text);
            proseByPart.set(part.id, attachmentCitationsOutsideCode(visibleText, names, userMarkdownCodeRanges(visibleText)));
        }
    }

    const readCovered = () => {
        const next = new Set<FilePart>();
        if (!container.isConnected) return next;
        const active = container.ownerDocument.activeElement;
        const focusedTile = active && container.parentElement?.contains(active)
            ? active.getAttribute('data-attachment-tile-part') : null;
        const sticky = container.closest('[data-turn-sticky-header]') !== null;
        let focusChip: HTMLElement | undefined;
        for (const text of container.querySelectorAll<HTMLElement>(textSelector)) {
            const clamped = text.classList.contains('line-clamp-2');
            const prose = proseByPart.get(text.getAttribute('data-user-text-part') ?? '');
            const chipsByName = new Map<string, HTMLElement[]>();
            for (const chip of text.querySelectorAll<HTMLElement>('[data-attachment-open]')) {
                const name = chip.getAttribute('data-attachment-open')?.trim().toLowerCase();
                if (!name || !candidates.has(name) || chip.closest('code, pre')) continue;
                const chips = chipsByName.get(name);
                if (chips) chips.push(chip);
                else chipsByName.set(name, [chip]);
            }
            for (const [name, chips] of chipsByName) {
                const file = candidates.get(name);
                if (!file || next.has(file)) continue;
                const occurrences = prose?.get(name);
                const allInProse = occurrences?.every(Boolean);
                const visibleChip = chips.find((chip, index) => (
                    (!plain || allInProse || (occurrences?.length === chips.length && occurrences[index]))
                    && (!clamped || chipFits(chip, text))
                    && (!sticky || chipFits(chip, container))
                ));
                if (!visibleChip) continue;
                next.add(file);
                if (file.id === focusedTile) focusChip = visibleChip;
            }
        }
        focusChip?.focus({ preventScroll: true });
        return next;
    };

    const measure = () => {
        const next = readCovered();
        if (covered && next.size === covered.size && [...covered].every((file) => next.has(file))) return;
        covered = next;
        onCovered(next);
    };

    const resize = new ResizeObserver(measure);
    const observeTextSizes = () => {
        resize.disconnect();
        resize.observe(container);
        for (const text of container.querySelectorAll<HTMLElement>(textSelector)) {
            resize.observe(text);
            if (!plain) for (const child of text.children) resize.observe(child);
        }
    };
    observeTextSizes();
    const mutations = new MutationObserver((records) => {
        if (records.some(({ type }) => type === 'childList')) observeTextSizes();
        measure();
    });
    mutations.observe(container, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'data-attachment-open'] });
    let watching = true;
    measure();
    if (!container.isConnected) queueMicrotask(() => { if (watching) measure(); });
    return () => {
        watching = false;
        mutations.disconnect();
        resize.disconnect();
    };
}
