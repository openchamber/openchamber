import { afterAll, beforeAll, expect, test } from 'bun:test';
import { installDom, type TestDom } from '../testing/dom';

let dom: TestDom;
let partMotion: typeof import('./partMotion');
let domModule: typeof import('../dom');

beforeAll(async () => {
    dom = installDom();
    partMotion = await import('./partMotion');
    domModule = await import('../dom');
});

afterAll(async () => {
    await dom.restore();
});

test('a part that leaves goes at once, without holding its place', () => {
    const content = document.createElement('div');
    const [first, leaving, last] = ['a', 'l', 'b'].map((name) => {
        const node = document.createElement('div');
        node.dataset.part = name;
        return node;
    });
    const end = document.createComment('');
    content.append(first, leaving, last, end);
    let disposed = false;
    const motions = partMotion.createPartMotions<{ node: ChildNode; dispose(): void }>();
    motions.settle();
    motions.leave({ node: leaving, dispose: () => { disposed = true; } });
    const incoming = document.createElement('div');
    incoming.dataset.part = 'c';
    motions.enter(incoming);
    domModule.patchChildren(content, [first, last, incoming], end);
    motions.settle(true);
    expect([...content.children].map((node) => (node instanceof HTMLElement ? node.dataset.part : ''))).toEqual(['a', 'b', 'c']);
    expect(incoming.style.height).toBe('');
    expect(disposed).toBe(true);
});

test('a single arriving part wraps in a flow-root box and sequential arrivals join it', () => {
    const content = document.createElement('div');
    document.body.append(content);
    const first = document.createElement('div');
    first.dataset.part = 'thinking';
    const end = document.createComment('');
    content.append(first, end);

    const motions = partMotion.createPartMotions<{ node: ChildNode; dispose(): void }>();
    try {
        motions.settle();

        const read1 = document.createElement('div');
        read1.className = 'oc-static-tool-row flex items-center py-1';
        read1.dataset.part = 'read-1';
        motions.enter(read1);
        domModule.patchChildren(content, motions.arrange([first, read1]), end);
        motions.settle();

        const box = read1.parentElement;
        expect(box).not.toBeNull();
        expect(box?.hasAttribute('data-part-motion')).toBe(true);
        expect(box?.className).toBe('flow-root');
        expect(read1.style.height).toBe('');

        const read2 = document.createElement('div');
        read2.className = 'oc-static-tool-row flex items-center py-1';
        read2.dataset.part = 'read-2';
        motions.enter(read2);
        domModule.patchChildren(content, motions.arrange([first, read1, read2]), end);
        motions.settle();

        expect(read2.parentElement).toBe(box);
        expect([...(box?.children ?? [])]).toEqual([read1, read2]);
        expect(motions.arrange([first, read1, read2])).toEqual([first, box]);

        motions.dispose();
        expect([...content.children]).toEqual([first, read1, read2]);
    } finally {
        motions.dispose();
        content.remove();
    }
});

test('parts arriving inside an already-moving ancestor skip wrapping', () => {
    const ancestor = document.createElement('div');
    ancestor.setAttribute('data-height-motion', '');
    const content = document.createElement('div');
    const end = document.createComment('');
    content.append(end);
    ancestor.append(content);
    document.body.append(ancestor);

    const motions = partMotion.createPartMotions<{ node: ChildNode; dispose(): void }>();
    try {
        motions.settle();

        const read1 = document.createElement('div');
        motions.enter(read1);
        domModule.patchChildren(content, motions.arrange([read1]), end);
        motions.settle();

        expect(read1.parentElement).toBe(content);
        expect(read1.style.height).toBe('');
    } finally {
        motions.dispose();
        ancestor.remove();
    }
});

test('a part is moved into its box and back with moveBefore, so a frame in it keeps running', () => {
    const prototype = dom.window.HTMLElement.prototype as unknown as { moveBefore?: (node: Node, child: Node | null) => void };
    const moved: Node[] = [];
    prototype.moveBefore = function moveBefore(this: HTMLElement, node: Node, child: Node | null) {
        // The browser refuses a state-keeping move unless both ends are in the document.
        if (!this.isConnected || !node.isConnected) throw new Error('HierarchyRequestError');
        moved.push(node);
        this.insertBefore(node, child);
    };
    const content = document.createElement('div');
    document.body.append(content);
    const end = document.createComment('');
    content.append(end);
    const motions = partMotion.createPartMotions<{ node: ChildNode; dispose(): void }>();
    try {
        motions.settle();
        const [first, second] = [document.createElement('div'), document.createElement('div')];
        motions.enter(first);
        domModule.patchChildren(content, motions.arrange([first]), end);
        motions.settle();
        motions.enter(second);
        domModule.patchChildren(content, motions.arrange([first, second]), end);
        motions.settle();
        expect(moved).toEqual([first, second]);

        moved.length = 0;
        motions.dispose();
        expect(moved).toEqual([first, second]);
        expect([...content.children]).toEqual([first, second]);
    } finally {
        motions.dispose();
        content.remove();
        delete prototype.moveBefore;
    }
});
