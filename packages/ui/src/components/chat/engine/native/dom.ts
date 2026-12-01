import { DIRECTIONAL_ICONS } from '@/components/icon/directionalIcons';
import { ensureSpriteSymbol } from '@/components/icon/iconSprite';
import type { IconName } from '@/components/icon/icons';
import { cn } from '@/lib/utils';

type Attributes = Record<string, string | undefined>;

const withoutGroups = (className: string): string => className.split(/\s+/).filter((token) => !/^group(\/|$)/.test(token)).join(' ');

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, attrs?: Attributes): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (className) node.className = withoutGroups(className);
    if (attrs) setAttributes(node, attrs);
    return node;
};

export const setAttributes = (node: Element, attrs: Attributes): void => {
    for (const name in attrs) {
        const value = attrs[name];
        if (value === undefined) node.removeAttribute(name);
        else node.setAttribute(name, value);
    }
};

export const syncAttribute = (node: Element, name: string, value: string | undefined): void => {
    if (value === undefined) {
        if (node.hasAttribute(name)) node.removeAttribute(name);
    } else if (node.getAttribute(name) !== value) {
        node.setAttribute(name, value);
    }
};

export const syncClass = (node: Element, value: string): void => {
    const className = withoutGroups(value);
    if (node.className !== className) node.className = className;
};

export const syncText = (node: Node, text: string): void => {
    if (node.textContent !== text) node.textContent = text;
};

const ISLAND_HOST_SELECTOR = '[data-oc-island]';

export function islandHost(): HTMLDivElement;
export function islandHost(tag: 'span'): HTMLSpanElement;
export function islandHost(tag: 'div' | 'span'): HTMLElement;
export function islandHost(tag: 'div' | 'span' = 'div'): HTMLElement {
    const host = el(tag, undefined, { 'data-oc-island': '' });
    host.style.display = 'contents';
    return host;
}

export const isInsideIsland = (node: Element, root: Element): boolean => {
    const host = node.closest(ISLAND_HOST_SELECTOR);
    return host !== null && root.contains(host);
};

export const patchChildren = (parent: HTMLElement, children: readonly ChildNode[], end: ChildNode | null = null): void => {
    let next: ChildNode | null = end;
    for (let index = children.length - 1; index >= 0; index--) {
        const node = children[index];
        if (node.parentNode !== parent || node.nextSibling !== next) parent.insertBefore(node, next);
        next = node;
    }
};

export function syncChildren(parent: Node, children: readonly Node[]): void {
    let matching = parent.firstChild;
    let index = 0;
    while (matching && matching === children[index]) {
        matching = matching.nextSibling;
        index++;
    }
    if (!matching && index === children.length) return;
    const wanted = new Set(children);
    for (let child = parent.firstChild; child;) {
        const next = child.nextSibling;
        if (!wanted.has(child)) parent.removeChild(child);
        child = next;
    }
    let cursor = parent.firstChild;
    for (const child of children) {
        if (child === cursor) cursor = cursor.nextSibling;
        else parent.insertBefore(child, cursor);
    }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export const iconElement = (name: IconName, className = ''): SVGSVGElement => {
    ensureSpriteSymbol(name);
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', cn('remixicon', className));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('xmlns', SVG_NS);
    svg.setAttribute('aria-hidden', 'true');
    if (DIRECTIONAL_ICONS.has(name)) svg.setAttribute('data-directional', '');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#oc-${name}`);
    svg.appendChild(use);
    return svg;
};
