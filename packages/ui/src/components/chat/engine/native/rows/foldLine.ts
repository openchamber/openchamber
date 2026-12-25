import type { IconName } from '@/components/icon/icons';
import { cn } from '@/lib/utils';
import { dispatchRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import { TOOL_ROW_DESCRIPTION_CLASS } from '../../../message/parts/toolRow/toolRowStyles';
import { el, iconElement, syncAttribute, syncClass } from '../dom';
import { FoldLabelMotion, type FoldLabelDom } from './foldLabelMotion';

export type FoldLineState = { icon: IconName; failed: boolean; open: boolean; controls?: string };

const BUTTON_CLASS = cn('group/fold flex w-full min-w-0 items-center gap-1.5 rounded-xl py-1.5 sm:py-1 ps-px pe-2 text-start', TOOL_ROW_DESCRIPTION_CLASS);
export const FOLD_TITLE_CLASS = 'font-medium text-[color-mix(in_oklab,var(--tools-title)_60%,var(--surface-muted-foreground))] transition-colors group-hover/fold:text-[var(--tools-title)] group-focus-visible/fold:text-[var(--tools-title)]';
const CLOSED_CARET_CLASS = cn('absolute inset-0 size-3.5', 'opacity-0 group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100');

export class FoldLineView {
    readonly element: HTMLDivElement;
    readonly button: HTMLButtonElement;
    private readonly iconBox: HTMLSpanElement;
    private state: FoldLineState | null = null;
    private trailing: HTMLElement | null = null;
    private motion: FoldLabelMotion | null = null;

    constructor(private onToggle: (event: MouseEvent) => void) {
        this.element = el('div', 'chat-message-column');
        this.button = el('button', BUTTON_CLASS, { type: 'button' });
        this.button.style.color = 'var(--tools-description)';
        this.iconBox = el('span');
        this.button.appendChild(this.iconBox);
        this.element.appendChild(this.button);
        this.button.addEventListener('click', this.handleClick);
    }

    setOnToggle(onToggle: (event: MouseEvent) => void): void {
        this.onToggle = onToggle;
    }

    append(...nodes: Node[]): void {
        this.button.append(...nodes);
    }

    setTrailing(node: HTMLElement | null): void {
        if (node === this.trailing) return;
        this.trailing?.remove();
        this.trailing = node;
        syncClass(this.element, node ? 'chat-message-column flex items-center' : 'chat-message-column');
        syncClass(this.button, node ? cn(BUTTON_CLASS, 'w-auto max-w-full') : BUTTON_CLASS);
        if (node) this.element.appendChild(node);
    }

    replaceContent(...nodes: Node[]): void {
        this.button.replaceChildren(this.iconBox, ...nodes);
    }

    showLabel(label: FoldLabelDom, animate: boolean): void {
        this.motion ??= new FoldLabelMotion(this.button, this.iconBox);
        this.motion.show(label, animate);
    }

    sync(next: FoldLineState): void {
        const previous = this.state;
        this.state = next;
        syncAttribute(this.button, 'aria-expanded', next.open ? 'true' : 'false');
        syncAttribute(this.button, 'aria-controls', next.controls);
        if (previous && previous.icon === next.icon && previous.failed === next.failed && previous.open === next.open) return;
        syncClass(this.iconBox, cn('relative size-3.5 shrink-0', next.failed && 'text-[var(--status-error)]'));
        this.iconBox.style.color = next.failed ? '' : 'var(--tools-icon)';
        if (!this.iconBox.getAttribute('style')) this.iconBox.removeAttribute('style');
        const icons: Node[] = [];
        if (!next.open) icons.push(iconElement(next.icon, 'absolute inset-0 size-3.5 group-hover/fold:opacity-0 group-focus-visible/fold:opacity-0'));
        icons.push(iconElement(next.open ? 'arrow-down-s' : 'arrow-right-s', next.open ? 'absolute inset-0 size-3.5' : CLOSED_CARET_CLASS));
        this.iconBox.replaceChildren(...icons);
    }

    private readonly handleClick = (event: MouseEvent): void => {
        if (!this.state?.open && event.currentTarget instanceof HTMLElement) dispatchRowExpand(event.currentTarget);
        this.onToggle(event);
    };

    dispose(): void {
        this.motion?.dispose();
        this.button.removeEventListener('click', this.handleClick);
    }
}
