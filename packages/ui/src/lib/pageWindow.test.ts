import { afterEach, describe, expect, test } from 'bun:test';

import { pageWindow } from './pageWindow';

const original = Object.getOwnPropertyDescriptor(globalThis, 'window');

const setWindow = (value: { location: { href: string }; parent?: { location: { href: string } } }) => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value });
};

afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'window', original);
  else Reflect.deleteProperty(globalThis, 'window');
});

describe('pageWindow', () => {
  test('an ordinary page is its own window, also when another page embeds it', () => {
    setWindow({ location: { href: 'https://chamber.test/?a=1' }, parent: { location: { href: 'https://outer.test/' } } });
    expect(pageWindow().location.href).toBe('https://chamber.test/?a=1');
  });

  test('a blank frame answers with the page around it', () => {
    setWindow({ location: { href: 'about:blank' }, parent: { location: { href: 'https://chamber.test/?a=1' } } });
    expect(pageWindow().location.href).toBe('https://chamber.test/?a=1');
  });
});
