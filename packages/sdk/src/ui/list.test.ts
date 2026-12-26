import { afterAll, expect, test } from 'bun:test';
import { Window } from '../../../ui/node_modules/happy-dom/lib/index.js';

import { mountTextField } from './field.ts';
import { mountList } from './list.ts';

// The kit reads the DOM from globals, as it does inside a guest page.
const window = new Window();
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, HTMLStyleElement: window.HTMLStyleElement, HTMLInputElement: window.HTMLInputElement, HTMLTextAreaElement: window.HTMLTextAreaElement });
afterAll(() => window.happyDOM.close());

const mountRoot = () => {
  const root = document.createElement('div');
  document.body.append(root);
  return root;
};

test('Enter picks only a selected item the list shows and allows', () => {
  const root = mountRoot();
  const picked: string[] = [];
  const list = mountList(root, { items: [{ id: 'a', title: 'A' }], selectedId: 'filtered-out', onSelect: (id) => picked.push(id) });
  const press = () => {
    const event = new window.KeyboardEvent('keydown', { key: 'Enter' });
    root.querySelector('[role="listbox"]')?.dispatchEvent(event);
  };
  press();
  list.update({ items: [{ id: 'a', title: 'A', disabled: true }], selectedId: 'a' });
  press();
  expect(picked).toEqual([]);
  list.update({ items: [{ id: 'a', title: 'A' }], selectedId: 'a' });
  press();
  expect(picked).toEqual(['a']);
});

test('a cleared error gives the helper text back', () => {
  const root = mountRoot();
  const field = mountTextField(root, { value: '', onChange: () => {}, helper: 'At least 8 characters', error: 'Too short' });
  expect(root.textContent).toContain('Too short');
  field.update({ error: '' });
  expect(root.textContent).toContain('At least 8 characters');
});
