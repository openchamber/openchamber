import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, mock, test } from 'node:test';

const require = createRequire(import.meta.url);
// The UI package owns the DOM used by tests.
const { Window } = createRequire(new URL('../ui/package.json', import.meta.url))('happy-dom');
const PRELOAD = require.resolve('./preload.cjs');
const ELECTRON = require.resolve('electron');

const restores = [];
const define = (target, name, value) => {
  const original = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, writable: true, value });
  restores.push(() => (original ? Object.defineProperty(target, name, original) : Reflect.deleteProperty(target, name)));
};

afterEach(() => {
  mock.timers.reset();
  for (const restore of restores.splice(0).reverse()) restore();
});

const openWorkspace = async () => {
  const page = new Window({ url: 'http://localhost:3000/', width: 1200, height: 800 });
  const { document } = page;
  document.documentElement.className = 'desktop-runtime dark oc-glass-workspace';
  document.body.innerHTML = `<div class="oc-workspace">
    <div id="center"><div class="oc-chat-frame"></div></div>
    <div data-context-zone="right" data-context-panel-open="true"><div data-zone-card></div></div>
  </div>`;
  const boxes = new Map([
    [document.querySelector('.oc-chat-frame'), { left: 280, top: 40, right: 800, bottom: 792 }],
    [document.querySelector('[data-zone-card]'), { left: 808, top: 40, right: 1154, bottom: 792 }],
  ]);
  for (const card of boxes.keys()) {
    card.parentElement.style.opacity = '1';
    card.style.cssText = 'opacity: 1; visibility: visible; background-color: rgb(20, 20, 20); border-radius: 12px';
    card.getBoundingClientRect = () => {
      const box = boxes.get(card);
      return { ...box, width: box.right - box.left, height: box.bottom - box.top };
    };
  }
  // happy-dom has no layout, so this follows the browser's rule: a newly observed element reports once, then on each resize.
  const observers = new Set();
  class ResizeObserver {
    targets = new Set();
    constructor(callback) { this.callback = callback; observers.add(this); }
    observe(target) { this.targets.add(target); queueMicrotask(() => { if (this.targets.has(target)) this.callback(); }); }
    disconnect() { this.targets.clear(); }
  }
  const sent = [];
  const ipcRenderer = {
    on: () => {}, invoke: async () => true, sendSync: () => null,
    send: (channel, layout) => { if (channel === 'openchamber:backdrop-layout') sent.push(layout); },
  };
  define(require.cache, ELECTRON, { exports: { contextBridge: { exposeInMainWorld: () => {} }, ipcRenderer, webUtils: {} }, loaded: true });
  define(process, 'platform', 'darwin');
  define(process, 'isMainFrame', true);
  define(process, 'argv', ['--openchamber-local-origin=http://localhost:3000', '--openchamber-window-transparency=1']);
  for (const [name, value] of Object.entries({
    window: page, document, location: page.location, innerWidth: 1200, innerHeight: 800, ResizeObserver,
    MutationObserver: page.MutationObserver, getComputedStyle: page.getComputedStyle.bind(page), Event: page.Event,
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
  })) define(globalThis, name, value);
  mock.timers.enable({ apis: ['setTimeout'] });
  const settle = async () => {
    await page.happyDOM.waitUntilComplete();
    mock.timers.tick(100);
  };
  delete require.cache[PRELOAD];
  require(PRELOAD);
  page.dispatchEvent(new page.Event('DOMContentLoaded'));
  await settle();
  const resize = (card, box) => {
    boxes.set(card, box);
    for (const observer of observers) if (observer.targets.has(card)) observer.callback();
    mock.timers.tick(16);
  };
  return { document, sent, resize, settle, close: () => page.happyDOM.close() };
};

test('opening and closing a menu or a dialog leaves the macOS backdrop alone', async () => {
  const { document, sent, settle, close } = await openWorkspace();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].length, 12);
  for (const name of ['oc-menu-open', 'oc-dialog-open']) {
    document.documentElement.classList.add(name);
    await settle();
    document.documentElement.classList.remove(name);
    await settle();
  }
  assert.equal(sent.length, 1);
  await close();
});

test('a workspace element added around unmoved panels leaves the macOS backdrop alone', async () => {
  const { document, sent, settle, close } = await openWorkspace();
  document.querySelector('.oc-workspace').append(document.createElement('div'));
  await settle();
  assert.equal(sent.length, 1);
  await close();
});

test('a moving panel drops the old backdrop once and reports the new one after it settles', async () => {
  const { document, sent, resize, settle, close } = await openWorkspace();
  const card = document.querySelector('[data-zone-card]');
  for (const left of [860, 940, 1000]) {
    resize(card, { left, top: 40, right: 1154, bottom: 792 });
  }
  await settle();
  assert.equal(sent.length, 3);
  assert.equal(sent[1], null);
  assert.equal(sent[2][7], 1000);
  await close();
});

test('a panel still fading in is left out of the macOS backdrop', async () => {
  const { document, sent, resize, settle, close } = await openWorkspace();
  const card = document.querySelector('[data-zone-card]');
  card.parentElement.style.opacity = '0.4';
  resize(card, { left: 1100, top: 40, right: 1154, bottom: 792 });
  await settle();
  assert.equal(sent.at(-1).length, 7);
  await close();
});

test('turning transparency off drops the backdrop', async () => {
  const { document, sent, settle, close } = await openWorkspace();
  document.documentElement.classList.remove('oc-glass-workspace');
  await settle();
  assert.deepEqual(sent.slice(1), [null]);
  await close();
});
