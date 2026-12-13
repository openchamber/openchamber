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

test('a part that leaves stays where it was while it collapses', () => {
    const content = document.createElement('div');
    const [first, leaving, last] = ['a', 'l', 'b'].map((name) => {
        const node = document.createElement('div');
        node.dataset.part = name;
        return node;
    });
    const end = document.createComment('');
    content.append(first, leaving, last, end);
    const motions = partMotion.createPartMotions<{ node: ChildNode; dispose(): void }>();
    motions.settle([first, leaving, last]);
    motions.leave('l', { node: leaving, dispose: () => {} });
    domModule.patchChildren(content, motions.keepPlace(content, [first, last]), end);
    expect([...content.children].map((node) => (node instanceof HTMLElement ? node.dataset.part : ''))).toEqual(['a', 'l', 'b']);
});
