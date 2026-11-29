import { renderBlocks, type RenderedBlock } from './markdownDom';

const CLOSED_FENCE = /(^|\n) {0,3}(`{3,}|~{3,})\s*$/;

const isSealed = (source: string, block: RenderedBlock): boolean => {
    const element = block.node instanceof HTMLElement ? block.node : null;
    if (!element) return false;
    const tag = element.tagName;
    if (tag === 'HR' || /^H[1-6]$/.test(tag)) return true;
    if (element.hasAttribute('data-oc-code-source')) {
        const text = source.slice(block.start, block.end);
        return text.split('\n').length > 1 && CLOSED_FENCE.test(text);
    }
    return false;
};

export class StreamedMarkdownView {
    readonly element: HTMLElement;
    private blocks: RenderedBlock[] = [];
    private source = '';
    parsedChars = 0;

    constructor() {
        this.element = document.createElement('div');
        this.element.setAttribute('data-oc-streamdown', '');
        this.element.setAttribute('data-oc-html-mode', 'text');
        this.element.setAttribute('data-code-wrap', 'true');
        this.element.setAttribute('data-table-wrap', 'true');
        this.element.className = 'whitespace-normal [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 min-w-0 space-y-0';
    }

    get text(): string {
        return this.source;
    }

    update(next: string): boolean {
        if (next === this.source) return false;
        if (!next.startsWith(this.source)) {
            this.reset();
        }
        let from = 0;
        const last = this.blocks.at(-1);
        if (last) {
            if (isSealed(this.source, last)) {
                from = last.end;
            } else {
                from = last.start;
                this.blocks.pop();
                last.node.parentNode?.removeChild(last.node);
            }
        }
        const slice = next.slice(from);
        this.parsedChars += slice.length;
        const fresh = renderBlocks(slice, from);
        if (fresh.length > 0) {
            const fragment = document.createDocumentFragment();
            for (const block of fresh) fragment.appendChild(block.node);
            this.element.appendChild(fragment);
            this.blocks.push(...fresh);
        }
        this.source = next;
        return true;
    }

    private reset(): void {
        this.element.textContent = '';
        this.blocks = [];
        this.source = '';
    }
}
