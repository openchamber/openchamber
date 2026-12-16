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
