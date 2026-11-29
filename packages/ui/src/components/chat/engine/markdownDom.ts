import type { Nodes, Root, RootContent, PhrasingContent, TableRow } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { CODE_LINE_CLASS } from '../markdown/codeBlockHtml';
import { highlightsLineHtml, highlightsNow, loadHighlights } from '../markdown/highlightsEngine';
import { iconElement } from './engineIcons';

const CLASS = {
    h1: 'mt-6 mb-2 font-semibold text-3xl',
    h2: 'mt-6 mb-2 font-semibold text-2xl',
    h3: 'mt-6 mb-2 font-semibold text-xl',
    h4: 'mt-6 mb-2 font-semibold text-lg',
    h5: 'mt-6 mb-2 font-semibold text-base',
    h6: 'mt-6 mb-2 font-semibold text-sm',
    ol: 'list-inside list-decimal whitespace-normal [li_&]:ps-6',
    ul: 'list-inside list-disc whitespace-normal [li_&]:ps-6',
    hr: 'my-6 border-border',
    blockquote: 'my-4 border-muted-foreground/30 border-s-4 ps-4 text-muted-foreground italic',
    link: 'wrap-anywhere font-medium text-primary underline',
    strong: 'font-semibold',
    codeBlock: 'relative my-4 flex w-full flex-col gap-2 rounded-xl border border-border bg-sidebar p-2',
    codeHeader: 'flex h-8 items-center text-muted-foreground text-xs',
    codeActions: 'pointer-events-auto flex shrink-0 items-center gap-2 rounded-md border border-sidebar bg-sidebar/80 px-1.5 py-1 supports-[backdrop-filter]:bg-sidebar/70 supports-[backdrop-filter]:backdrop-blur',
    actionButton: "group relative inline-flex items-center justify-center whitespace-nowrap typography-ui-label font-medium shrink-0 select-none transition-[background-color,border-color,color,opacity] duration-150 ease-out outline-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 text-foreground hover:bg-interactive-hover hover:text-foreground h-6 gap-1 px-2 typography-micro has-[>svg]:px-1.5 rounded-[5px]",
    tableScroll: 'overlay-scrollbar-target overlay-scrollbar-container flex-none w-full h-auto overflow-auto',
    th: 'whitespace-nowrap px-4 py-2 text-start font-semibold text-sm',
    td: 'px-4 py-2 text-sm',
} as const;

const SAFE_LINK = /^(https?:|mailto:)/i;

const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

const processor = unified().use(remarkParse).use(remarkGfm, { singleTilde: false });

export const parseMarkdown = (source: string): Root => processor.parse(source);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, attrs?: Record<string, string>): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (attrs) for (const name in attrs) node.setAttribute(name, attrs[name]);
    return node;
};

const appendPhrasing = (parent: HTMLElement, children: readonly PhrasingContent[]): void => {
    for (const child of children) {
        const node = phrasing(child);
        if (node) parent.appendChild(node);
    }
};

const phrasing = (node: PhrasingContent): Node | null => {
    switch (node.type) {
        case 'text':
            return document.createTextNode(node.value);
        case 'strong': {
            const out = el('strong');
            appendPhrasing(out, node.children);
            return out;
        }
        case 'emphasis': {
            const out = el('em');
            appendPhrasing(out, node.children);
            return out;
        }
        case 'delete': {
            const out = el('del');
            appendPhrasing(out, node.children);
            return out;
        }
        case 'inlineCode': {
            const out = el('code', undefined, { dir: 'ltr', 'data-streamdown': 'inline-code' });
            out.textContent = node.value;
            return out;
        }
        case 'break':
            return el('br');
        case 'link': {
            const out = SAFE_LINK.test(node.url)
                ? el('a', CLASS.link, { 'data-streamdown': 'link', href: node.url, target: '_blank', rel: 'noopener noreferrer' })
                : el('span', CLASS.link, { 'data-streamdown': 'link' });
            appendPhrasing(out, node.children);
            return out;
        }
        case 'html':
            return document.createTextNode(node.value);
        case 'image':
            return document.createTextNode(node.alt ?? '');
        case 'linkReference': {
            const out = el('span');
            appendPhrasing(out, node.children);
            return out;
        }
        default:
            return null;
    }
};

const codeLinesHtml = (lang: string, code: string): string | null => {
    const input = highlightsNow(lang || 'text', code);
    if (!input) return null;
    return highlightsLineHtml(input).map((line) => `<span class="${CODE_LINE_CLASS}">${line || '\n'}</span>`).join('');
};

const plainCodeLines = (code: string): DocumentFragment => {
    const fragment = document.createDocumentFragment();
    for (const line of code.split('\n')) {
        const span = el('span', CODE_LINE_CLASS);
        span.textContent = line.length > 0 ? line : '\n';
        fragment.appendChild(span);
    }
    return fragment;
};

const codeBlock = (lang: string, code: string): HTMLElement => {
    const outer = el('div', undefined, { 'data-code-wrap': 'true', 'data-oc-code-source': code });
    const block = el('div', CLASS.codeBlock, { 'data-language': lang, 'data-streamdown': 'code-block', dir: 'ltr' });
    block.style.contentVisibility = 'auto';
    block.style.containIntrinsicSize = 'auto 200px';
    const header = el('div', CLASS.codeHeader, { 'data-language': lang, 'data-streamdown': 'code-block-header' });
    const label = el('span', 'ml-1 font-mono lowercase');
    label.textContent = lang;
    header.appendChild(label);
    const actionsHost = el('div', 'pointer-events-none absolute top-0 end-0 flex items-center');
    const actions = el('div', CLASS.codeActions, { 'data-streamdown': 'code-block-actions' });
    const copy = el('button', CLASS.actionButton, { type: 'button', 'data-export-ignore': 'true', 'aria-label': 'Copy code', 'data-engine-action': 'copy-code' });
    copy.appendChild(iconElement('file-copy', ''));
    actions.appendChild(copy);
    actionsHost.appendChild(actions);
    const body = el('div', undefined, { 'data-streamdown': 'code-block-body', 'data-language': lang });
    const pre = el('pre');
    const codeEl = el('code', '[counter-increment:line_0] [counter-reset:line]');
    const html = codeLinesHtml(lang, code);
    if (html !== null) {
        codeEl.innerHTML = html;
    } else {
        codeEl.appendChild(plainCodeLines(code));
        void loadHighlights().then(() => {
            const late = codeLinesHtml(lang, code);
            if (late !== null && codeEl.isConnected) codeEl.innerHTML = late;
        });
    }
    pre.appendChild(codeEl);
    body.appendChild(pre);
    block.append(header, actionsHost, body);
    outer.appendChild(block);
    return outer;
};

const tableRow = (row: TableRow, header: boolean, align: readonly (string | null | undefined)[]): HTMLTableRowElement => {
    const tr = el('tr', 'border-border', { 'data-streamdown': 'table-row' });
    row.children.forEach((cell, index) => {
        const td = header
            ? el('th', CLASS.th, { 'data-streamdown': 'table-header-cell' })
            : el('td', CLASS.td, { 'data-streamdown': 'table-cell' });
        const cellAlign = align[index];
        if (cellAlign) td.style.textAlign = cellAlign;
        appendPhrasing(td, cell.children);
        tr.appendChild(td);
    });
    return tr;
};

const block = (node: RootContent): HTMLElement | Text | null => {
    switch (node.type) {
        case 'paragraph': {
            const p = el('p', undefined, { dir: 'auto', 'data-streamdown': 'paragraph' });
            appendPhrasing(p, node.children);
            return p;
        }
        case 'heading': {
            const tag = HEADING_TAGS[node.depth - 1];
            const h = el(tag, CLASS[tag], { 'data-streamdown': `heading-${node.depth}`, dir: 'auto' });
            appendPhrasing(h, node.children);
            return h;
        }
        case 'list': {
            const list = node.ordered
                ? el('ol', CLASS.ol, { 'data-streamdown': 'ordered-list', dir: 'auto' })
                : el('ul', CLASS.ul, { 'data-streamdown': 'unordered-list', dir: 'auto' });
            if (node.ordered && node.start !== undefined && node.start !== null && node.start !== 1) list.setAttribute('start', String(node.start));
            for (const item of node.children) {
                const li = el('li', undefined, { dir: 'auto' });
                if (item.checked === true || item.checked === false) {
                    const box = el('input', undefined, { type: 'checkbox', disabled: '' });
                    box.checked = item.checked;
                    li.appendChild(box);
                }
                for (const child of item.children) {
                    if (child.type === 'paragraph' && !node.spread) appendPhrasing(li, child.children);
                    else {
                        const rendered = block(child);
                        if (rendered) li.appendChild(rendered);
                    }
                }
                list.appendChild(li);
            }
            return list;
        }
        case 'blockquote': {
            const quote = el('blockquote', CLASS.blockquote, { 'data-streamdown': 'blockquote', dir: 'auto' });
            for (const child of node.children) {
                const rendered = block(child);
                if (rendered) quote.appendChild(rendered);
            }
            return quote;
        }
        case 'thematicBreak':
            return el('hr', CLASS.hr, { 'data-streamdown': 'horizontal-rule' });
        case 'code':
            return codeBlock(node.lang ?? '', node.value);
        case 'table': {
            const wrapper = el('div', 'group flex flex-col', { dir: 'ltr', 'data-streamdown': 'table-wrapper', 'data-table-wrap': 'true', 'data-chat-table': 'true' });
            const scroll = el('div', CLASS.tableScroll);
            const table = el('table', 'border-collapse', { dir: 'ltr', 'data-streamdown': 'table' });
            const [head, ...rows] = node.children;
            const align = node.align ?? [];
            if (head) {
                const thead = el('thead', 'bg-muted/80', { 'data-streamdown': 'table-header' });
                thead.appendChild(tableRow(head, true, align));
                table.appendChild(thead);
            }
            const tbody = el('tbody', 'divide-y divide-border', { 'data-streamdown': 'table-body' });
            for (const row of rows) tbody.appendChild(tableRow(row, false, align));
            table.appendChild(tbody);
            scroll.appendChild(table);
            wrapper.appendChild(scroll);
            return wrapper;
        }
        case 'html':
            return document.createTextNode(node.value);
        default: {
            const text = textOf(node);
            return text ? document.createTextNode(text) : null;
        }
    }
};

const textOf = (node: Nodes): string => {
    if ('value' in node) return node.value;
    return 'children' in node ? node.children.map(textOf).join('') : '';
};

export type RenderedBlock = { node: Node; start: number; end: number };

export const renderBlocks = (source: string, base: number): RenderedBlock[] => {
    const root = parseMarkdown(source);
    const out: RenderedBlock[] = [];
    for (const child of root.children) {
        if (child.type === 'definition' || child.type === 'footnoteDefinition') continue;
        const node = block(child);
        if (!node) continue;
        out.push({
            node,
            start: base + (child.position?.start.offset ?? 0),
            end: base + (child.position?.end.offset ?? source.length),
        });
    }
    return out;
};
