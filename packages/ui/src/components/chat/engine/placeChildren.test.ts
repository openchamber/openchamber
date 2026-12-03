import { afterAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { placeChildren } from './placeChildren';

const dom = new Window();
const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: dom.document });
afterAll(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
    dom.happyDOM.close();
});

const stand = (names: string[]) => {
    const parent = document.createElement('div');
    const nodes = new Map(names.map((name) => {
        const node = document.createElement('div');
        node.id = name;
        return [name, node] as const;
    }));
    for (const node of nodes.values()) parent.append(node);
    const moved: string[] = [];
    const insertBefore = parent.insertBefore.bind(parent);
    const nameOf = new Map<Node, string>();
    for (const [name, node] of nodes) nameOf.set(node, name);
    Object.defineProperty(parent, 'insertBefore', {
        value: (node: Node, child: Node | null) => {
            moved.push(nameOf.get(node) ?? 'new');
            return insertBefore(node, child);
        },
    });
    const order = () => [...parent.children].map((child) => child.id);
    const get = (name: string) => nodes.get(name) ?? Object.assign(document.createElement('div'), { id: name });
    return { parent, moved, order, get };
};

test('a node leaving the front is removed where it stands and no kept node moves', () => {
    const { parent, moved, order, get } = stand(['gone', 'a', 'b', 'c']);
    placeChildren(parent, ['a', 'b', 'c'].map(get));
    expect(order()).toEqual(['a', 'b', 'c']);
    expect(moved).toEqual([]);
});

test('a new node goes in its place and only it is inserted', () => {
    const { parent, moved, order, get } = stand(['a', 'b', 'c']);
    const added = get('new');
    placeChildren(parent, [get('a'), added, get('b'), get('c')]);
    expect(order()).toEqual(['a', 'new', 'b', 'c']);
    expect(moved).toEqual(['new']);
});

test('reordered and stale nodes end in the planned order', () => {
    const { parent, order, get } = stand(['a', 'x', 'b', 'y', 'c']);
    placeChildren(parent, ['c', 'a', 'b', 'z'].map(get));
    expect(order()).toEqual(['c', 'a', 'b', 'z']);
});
