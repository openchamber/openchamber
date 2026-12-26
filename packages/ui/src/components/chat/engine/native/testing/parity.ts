import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button } from '@/components/ui/button';
import { canonicalChildren } from '../canonicalHtml';
import { IslandHub } from '../islandHub';
import type { NativeContext } from '../types';
import { ParityCapture, ParityProviders } from './ParityProviders';

const GENERATED_ID = /^(?:«r[a-z0-9]+»|:[rR][a-z0-9]+:|_[rR]_[a-z0-9]+_|base-ui-_r_[a-z0-9]+_)$/;
const REACT_ID = /(?:«r[a-z0-9]+»|:[rR][a-z0-9]+:|_[rR]_[a-z0-9]+_|base-ui-_r_[a-z0-9]+_)/g;

export function dropTooltipWiring(element: Element): void {
    if (element.getAttribute('data-slot') === 'tooltip-trigger') {
        element.removeAttribute('data-slot');
        element.removeAttribute('data-base-ui-tooltip-trigger');
        if (GENERATED_ID.test(element.id)) element.removeAttribute('id');
    }
    element.removeAttribute('data-row-tooltip');
}

export function parityHtml(node: Node): string {
    const copy = node.cloneNode(true);
    const ids = new Map<string, string>();
    const walker = document.createTreeWalker(copy, 128);
    const comments: Node[] = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    for (const comment of comments) comment.parentNode?.removeChild(comment);
    if (copy instanceof Element) for (const element of [copy, ...copy.querySelectorAll('*')]) {
        dropTooltipWiring(element);
        for (const name of element.getAttributeNames()) {
            const value = element.getAttribute(name);
            if (value === null) continue;
            let normal = value.replace(REACT_ID, (id) => {
                const known = ids.get(id);
                if (known) return known;
                const next = `react-id-${ids.size + 1}`;
                ids.set(id, next);
                return next;
            });
            if (name === 'style') normal = normal.replace(/\s*:\s*/g, ':').replace(/\s*;\s*/g, ';').replace(/;$/, '');
            if (normal !== value) element.setAttribute(name, normal);
        }
    }
    return canonicalChildren(copy).replaceAll('><', '>\n<');
}

type ButtonProps = React.ComponentProps<typeof Button>;

export function withLiveButtons(html: string): string {
    return html.replace(/\[Button (\S+) (\w+)\] ?([^"]*)/g, (_, variant: ButtonProps['variant'], size: ButtonProps['size'], className: string) => {
        const template = document.createElement('template');
        template.innerHTML = renderToStaticMarkup(React.createElement(Button, { variant, size, className }));
        return template.content.firstElementChild?.getAttribute('class') ?? '';
    });
}

export class ParityHarness {
    readonly hub = new IslandHub();
    readonly oracle = document.createElement('div');
    readonly native = document.createElement('div');
    private readonly reactRoot = document.createElement('div');
    private root: Root | null = null;
    private captured: NativeContext | null = null;

    constructor(readonly sessionId = 'parity-session', readonly directory = '/project') {
        document.body.append(this.reactRoot, this.native);
    }

    async render(oracle: React.ReactNode = null): Promise<NativeContext> {
        this.root ??= createRoot(this.reactRoot);
        const root = this.root;
        const capture = React.createElement(ParityCapture, {
            hub: this.hub, sessionId: this.sessionId, directory: this.directory,
            onContext: (context: NativeContext) => { this.captured = context; },
        });
        const tree = React.createElement(ParityProviders, { sessionId: this.sessionId, directory: this.directory },
            React.createElement('div', { 'data-parity-oracle': '' }, oracle), capture);
        await act(async () => root.render(tree));
        return this.context();
    }

    context(): NativeContext {
        if (!this.captured) throw new Error('Render the harness before reading its context');
        return this.captured;
    }

    async commit(change?: () => void): Promise<void> {
        await act(async () => {
            change?.();
            this.hub.commit();
        });
    }

    oracleHtml(): string {
        const oracle = this.reactRoot.querySelector('[data-parity-oracle]');
        if (!oracle) throw new Error('The oracle did not mount');
        return parityHtml(oracle);
    }

    nativeHtml(): string {
        return parityHtml(this.native);
    }

    async dispose(): Promise<void> {
        const root = this.root;
        if (root) await act(async () => root.unmount());
        this.root = null;
        this.reactRoot.remove();
        this.native.remove();
    }
}
