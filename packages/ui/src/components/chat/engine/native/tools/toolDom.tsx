import React from 'react';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { createShimmerSlot } from '@/components/ui/shimmer';
import { getFileTypeIconHref } from '@/lib/fileTypeIcons';
import type { GuestToolRule } from '@/lib/guests/tool-presentation';
import { cn } from '@/lib/utils';
import { afterDelay } from '@/lib/timing/afterDelay';
import { resolveToolIcon, TOOL_ICON_CLASS } from '../../../message/parts/toolPresentation';
import { SHELL_TOKEN_CLASS, tokenizeShellCommand } from '../../../message/parts/toolRow/shellCommandPreview';
import { SHELL_LABEL_COMMAND_CLASS, shellCallLabelClasses, shellCallTooltip } from '../../../message/parts/toolRow/shellCallLabelClasses';
import { el, iconElement, syncAttribute, syncChildren, syncClass, syncText } from '../dom';
import type { IslandHandle, IslandSink } from '../islandHub';

export const TOOL_COLOR = 'var(--tools-title)';
export const DESCRIPTION_COLOR = 'var(--tools-description)';
export const ICON_COLOR = 'var(--tools-icon)';
export const ERROR_COLOR = 'var(--status-error)';
export const ICON_ACTION_CLASS = 'oc-row-icon-button flex-shrink-0 inline-flex h-4 w-4 items-center justify-center rounded transition-opacity opacity-60 hover:opacity-100 focus-visible:opacity-100';

export function syncColor(element: HTMLElement, color: string): void {
    if (element.style.color !== color) element.style.color = color;
}

export function textSpan() {
    const node = el('span');
    const text = document.createTextNode('');
    node.append(text);
    return {
        node,
        sync(value: string, className: string, color?: string, title?: string, animate = false) {
            syncClass(node, animate ? cn('oc-text-generate inline-block align-baseline', className) : className);
            syncAttribute(node, 'title', title);
            if (color !== undefined) syncColor(node, color);
            else syncAttribute(node, 'style', undefined);
            syncText(text, value);
        },
    };
}

export function shellCommandSpan() {
    const node = el('span');
    let lastValue: string | undefined;
    return {
        node,
        sync(value: string, className: string, color?: string, title?: string, animate = false) {
            syncClass(node, animate ? cn('oc-text-generate inline-block align-baseline', className) : className);
            syncAttribute(node, 'title', title);
            if (color !== undefined) syncColor(node, color);
            if (value === lastValue) return;
            lastValue = value;
            const children: Node[] = [];
            for (const token of tokenizeShellCommand(value)) {
                if (token.kind === 'plain') {
                    children.push(document.createTextNode(token.text));
                } else {
                    const span = el('span', SHELL_TOKEN_CLASS[token.kind]);
                    span.textContent = token.text;
                    children.push(span);
                }
            }
            node.replaceChildren(...children);
        },
    };
}

export function shellCallLabel() {
    const node = el('span');
    const title = textSpan();
    const command = shellCommandSpan();
    const space = document.createTextNode(' ');
    syncAttribute(title.node, 'dir', 'auto');
    syncAttribute(command.node, 'dir', 'ltr');
    return {
        node,
        sync(description: string, preview: string, open: boolean, className: string, animate: boolean) {
            const classes = shellCallLabelClasses(open);
            syncClass(node, cn(classes.label, className));
            syncAttribute(node, 'title', shellCallTooltip(description, preview));
            title.sync(description, cn(classes.title), TOOL_COLOR, undefined, animate);
            if (!open) command.sync(preview, cn(SHELL_LABEL_COMMAND_CLASS), undefined, undefined, animate);
            syncChildren(node, open ? [title.node] : [title.node, space, command.node]);
        },
    };
}

export function busyTitle(node: HTMLSpanElement) {
    const shimmer = createShimmerSlot();
    let active = false;
    let started: number | undefined;
    let cancelDelay: (() => void) | undefined;
    let busy = false;
    let paused = false;
    let baseClass = '';
    const sync = () => {
        syncClass(node, cn('transition-opacity duration-200', busy && 'opacity-70', baseClass));
        shimmer(busy && !paused ? node : undefined);
    };
    return {
        update(nextActive: boolean, nextBaseClass: string, minimum: number, nextPaused = false) {
            baseClass = nextBaseClass;
            paused = nextPaused;
            if (nextActive !== active) {
                active = nextActive;
                cancelDelay?.();
                if (active) {
                    started ??= Date.now();
                    busy = true;
                } else if (busy && started !== undefined) {
                    const elapsed = Date.now() - started;
                    if (elapsed >= 5 * 60 * 1000) {
                        busy = false;
                        started = undefined;
                    }
                    else cancelDelay = afterDelay(Math.max(0, minimum - elapsed), () => {
                        busy = false;
                        started = undefined;
                        sync();
                    });
                }
            }
            sync();
        },
        dispose() {
            cancelDelay?.();
            shimmer(undefined);
        },
    };
}

export function toolIcon(parent: HTMLElement) {
    let iconNode: SVGSVGElement | undefined;
    let iconName: string | undefined;
    let iconSrc: string | undefined;
    let island: IslandHandle | undefined;
    return {
        update(tool: string, presentation: GuestToolRule | null, sink: IslandSink) {
            const resolved = resolveToolIcon(tool, presentation);
            if (resolved.icon === iconName && resolved.iconSrc === iconSrc) return;
            iconName = resolved.icon;
            iconSrc = resolved.iconSrc;
            if (iconSrc) {
                iconNode?.remove();
                iconNode = undefined;
                const element = <GuestIcon {...resolved} className={TOOL_ICON_CLASS} />;
                if (island) island.update(element);
                else island = sink.mount(parent, element);
            } else {
                island?.dispose();
                island = undefined;
                const next = iconElement(resolved.icon, TOOL_ICON_CLASS);
                if (iconNode) iconNode.replaceWith(next);
                else parent.append(next);
                iconNode = next;
            }
        },
        dispose: () => island?.dispose(),
    };
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

export function fileIcon(className = 'h-3.5 w-3.5') {
    const node = document.createElementNS(SVG_NS, 'svg');
    node.setAttribute('class', cn('block h-4 w-4 flex-shrink-0', className));
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('focusable', 'false');
    const use = document.createElementNS(SVG_NS, 'use');
    node.append(use);
    let lastPath: string | undefined;
    let lastTheme: 'dark' | 'light' | undefined;
    return {
        node,
        update(path: string, theme: 'dark' | 'light') {
            if (path === lastPath && theme === lastTheme) return;
            lastPath = path;
            lastTheme = theme;
            const href = getFileTypeIconHref(path, { themeVariant: theme });
            syncAttribute(use, 'href', href);
            if (use.getAttributeNS(XLINK_NS, 'href') !== href) use.setAttributeNS(XLINK_NS, 'xlink:href', href);
        },
    };
}

export function toolPath({ className, singleClassName, nested }: {
    className: string;
    singleClassName: string;
    nested: boolean;
}) {
    const single = textSpan();
    const split = el('span', className, { dir: 'ltr' });
    const absolute = el('span', 'flex-shrink-0');
    const separator = el('span', 'flex-shrink-0');
    const folder = el('span', 'oc-ui-start-align min-w-0 shrink truncate whitespace-nowrap');
    const name = textSpan();
    const folderText = document.createTextNode('');
    folder.append(folderText);
    absolute.textContent = '/';
    separator.textContent = '/';
    for (const node of [absolute, separator, folder]) syncColor(node, DESCRIPTION_COLOR);
    folder.style.direction = 'rtl';
    folder.style.unicodeBidi = 'plaintext';
    return (path: string, animate: boolean): HTMLSpanElement => {
        const slash = path.lastIndexOf('/');
        if (slash === -1) {
            single.sync(path, singleClassName, TOOL_COLOR, nested ? undefined : path, animate);
            return single.node;
        }
        const dir = path.slice(0, slash);
        const hasRoot = dir.startsWith('/');
        syncText(folderText, hasRoot ? dir.slice(1) : dir);
        const basename = path.slice(slash + 1);
        name.sync(basename, 'flex-shrink-0', TOOL_COLOR, undefined, animate);
        syncChildren(split, [
            ...(hasRoot ? [absolute] : []), folder, separator, ...(!animate || basename ? [name.node] : []),
        ]);
        if (!nested) syncAttribute(split, 'title', path);
        return split;
    };
}

export function toolDiffCount() {
    const node = el('span', 'inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap tabular-nums typography-meta');
    const addedNode = el('span', 'text-[var(--status-success)]');
    const removedNode = el('span', 'text-[var(--status-error)]');
    const addedText = document.createTextNode('');
    const removedText = document.createTextNode('');
    const gap = document.createTextNode(' ');
    addedNode.append(addedText);
    removedNode.append(removedText);
    return (added: number, removed: number, hideZero = false) => {
        const showAdded = !hideZero || added > 0;
        const showRemoved = !hideZero || removed > 0;
        if (showAdded) syncText(addedText, `+${added}`);
        if (showRemoved) syncText(removedText, `−${removed}`);
        syncChildren(node, [
            ...(showAdded ? [addedNode] : []),
            ...(showAdded && showRemoved ? [gap] : []),
            ...(showRemoved ? [removedNode] : []),
        ]);
        return showAdded || showRemoved ? node : null;
    };
}
