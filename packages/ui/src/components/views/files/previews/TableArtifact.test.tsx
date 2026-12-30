import { afterEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { compile } from 'tailwindcss';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement, Event: browser.Event, CustomEvent: browser.CustomEvent,
  KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent, PointerEvent: browser.PointerEvent,
  ClipboardEvent: browser.ClipboardEvent, DataTransfer: browser.DataTransfer,
  ResizeObserver: browser.ResizeObserver, MutationObserver: browser.MutationObserver, DOMRect: browser.DOMRect, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  getComputedStyle: browser.getComputedStyle.bind(browser),
});
// The row list draws only what fits its scroller; happy-dom lays out nothing.
Object.defineProperty(browser.HTMLElement.prototype, 'clientHeight', { get: () => 600 });
Object.defineProperty(browser.HTMLElement.prototype, 'clientWidth', { get: () => 800 });

// React DOM and the i18n store read the DOM when imported, so it goes in first.
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { TableArtifact } = await import('./TableArtifact');

const PRICES = 'item,price,stock\ntea,2.00,40\ncoffee,3.50,25\nwater,1.50,90\njuice,2.80,12\n';

let root: Root | null = null;
let container: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container = null;
  document.body.replaceChildren();
});

// The table as the Files view holds it: the draft is the text, an edit replaces
// it, and a change on disk arrives as new text for the same open table.
const openTable = async (initial: string, delimiter: ',' | ';' = ',') => {
  let text = initial;
  let setText: (next: string) => void = () => {};
  const Host = () => {
    const [content, setContent] = React.useState(initial);
    setText = setContent;
    text = content;
    return <TableArtifact path="/project/prices.csv" content={content} delimiter={delimiter} sizeBytes={null} onContentChange={setContent} />;
  };
  container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container!);
    root.render(<I18nProvider><Host /></I18nProvider>);
  });
  const grid = () => container!.querySelector('[role="grid"]')!;
  // Rows are found by their label, row + 2, because a scrolled list starts with a spacer row.
  const cell = (row: number, column: number) => Array.from(container!.querySelectorAll('tbody tr'))
    .find((line) => line.querySelector('td')?.textContent === String(row + 2))?.querySelectorAll('td')[column + 1];
  const key = async (target: Element, init: KeyboardEventInit) => {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    });
  };
  const press = async (row: number, column: number, shiftKey = false) => {
    const target = cell(row, column);
    if (!target) throw new Error(`no cell ${row}:${column}`);
    await act(async () => {
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, shiftKey }));
    });
  };
  return {
    text: () => text,
    select: async (from: [number, number], to: [number, number]) => {
      await press(...from);
      await press(...to, true);
      return container!.textContent ?? '';
    },
    writeOnDisk: async (next: string) => act(async () => setText(next)),
    scrollToEnd: async () => {
      const scroller = grid().querySelector('.overlay-scrollbar-target')!;
      await act(async () => {
        scroller.scrollTop = Number.MAX_SAFE_INTEGER;
        scroller.dispatchEvent(new Event('scroll'));
      });
    },
    type: async (row: number, column: number, value: string) => {
      await press(row, column);
      for (const char of value) {
        const field = container!.querySelector('textarea');
        if (!field) {
          await key(grid(), { key: char });
          continue;
        }
        await act(async () => {
          const setter = Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')?.set;
          setter?.call(field, `${field.value}${char}`);
          field.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
      const field = container!.querySelector('textarea');
      if (field) await key(field, { key: 'Enter' });
    },
    clear: async (from: [number, number], to: [number, number]) => {
      await press(...from);
      await press(...to, true);
      await key(grid(), { key: 'Delete' });
    },
    paste: async (row: number, column: number, text: string) => {
      await press(row, column);
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      const started = performance.now();
      await act(async () => {
        grid().dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      });
      return performance.now() - started;
    },
    undo: async () => key(grid(), { key: 'z', ctrlKey: true }),
    redo: async () => key(grid(), { key: 'z', ctrlKey: true, shiftKey: true }),
  };
};

describe('TableArtifact selection', () => {
  test('a cell outside the selection settles what the commas of its column mean', async () => {
    const table = await openTable('item;stock;price\ntea;1,234;1,234\ncoffee;2,000;2,000\nwater;5;0,95\n', ';');
    expect(await table.select([0, 2], [1, 2])).toContain('Sum 3.234');
    expect(await table.select([0, 1], [1, 1])).toContain('Sum 3234');
  });
});

describe('TableArtifact undo', () => {
  test('undo takes back only my edit and keeps a later change on disk', async () => {
    const table = await openTable(PRICES);
    await table.type(0, 1, '2.20');
    expect(table.text()).toBe(PRICES.replace('tea,2.00', 'tea,2.20'));

    const onDisk = table.text().replace('water,1.50,90', 'water,1.50,75');
    await table.writeOnDisk(onDisk);
    await table.undo();
    expect(table.text()).toBe(PRICES.replace('water,1.50,90', 'water,1.50,75'));

    await table.redo();
    expect(table.text()).toBe(onDisk);
  });

  test('a cell changed on disk after my edit keeps the newer value through undo and redo', async () => {
    const table = await openTable(PRICES);
    await table.type(0, 1, '2.20');
    const onDisk = table.text().replace('tea,2.20', 'tea,2.50').replace('water,1.50,90', 'water,1.50,75');
    await table.writeOnDisk(onDisk);

    await table.undo();
    expect(table.text()).toBe(onDisk);
    await table.redo();
    expect(table.text()).toBe(onDisk);
  });

  test('undo and redo without a change on disk restore the exact text, one edit at a time', async () => {
    const quoted = 'item,note\r\ntea,"green, loose"\r\ncoffee,beans\r\n';
    const table = await openTable(quoted);
    await table.type(0, 1, 'x');
    await table.type(1, 1, 'y');
    const edited = 'item,note\r\ntea,x\r\ncoffee,y\r\n';
    expect(table.text()).toBe(edited);

    await table.undo();
    expect(table.text()).toBe('item,note\r\ntea,x\r\ncoffee,beans\r\n');
    await table.undo();
    expect(table.text()).toBe(quoted);
    await table.undo();
    expect(table.text()).toBe(quoted);
    await table.redo();
    await table.redo();
    expect(table.text()).toBe(edited);
  });

  test('clearing many cells is one undo step, and a change on disk inside the block survives it', async () => {
    const table = await openTable(PRICES);
    await table.clear([0, 1], [3, 2]);
    expect(table.text()).toBe('item,price,stock\ntea,,\ncoffee,,\nwater,,\njuice,,\n');

    const onDisk = table.text().replace('water,,', 'water,,75');
    await table.writeOnDisk(onDisk);
    await table.undo();
    expect(table.text()).toBe(PRICES.replace('water,1.50,90', 'water,1.50,75'));

    await table.redo();
    expect(table.text()).toBe(onDisk);
  });
});

describe('TableArtifact bulk edits', () => {
  // The block covers the file's rows, widens them from 5 to 10 columns and adds as many rows again.
  const pasteTime = async (rows: number) => {
    const header = 'a,b,c,d,e';
    const lines = Array.from({ length: rows }, (_, row) => `r${row}a,r${row}b,r${row}c,r${row}d,r${row}e`);
    const block = Array.from({ length: 2 * rows }, (_, row) => Array.from({ length: 10 }, (_, column) => `p${row}x${column}`));
    const table = await openTable([header, ...lines, ''].join('\n'));
    const elapsed = await table.paste(0, 0, block.map((row) => row.join('\t')).join('\n'));
    expect(table.text()).toBe([header, ...block.map((row) => row.join(',')), ''].join('\n'));
    act(() => root?.unmount());
    root = null;
    return elapsed;
  };

  test('a paste into a table four times as long takes less than five times as long', async () => {
    // The first paste compiles the code it runs.
    await pasteTime(100);
    const short = Math.min(await pasteTime(250), await pasteTime(250));
    const long = Math.min(await pasteTime(1000), await pasteTime(1000));
    expect(long / short).toBeLessThan(5);
  }, 60_000);
});

describe('TableArtifact capped files', () => {
  test('a paste on the last shown row of a file past the 100,000-row cap leaves the rows it does not show', async () => {
    const lines = Array.from({ length: 100_003 }, (_, index) => `${index + 1},row${index + 1}`);
    const file = ['id,name', ...lines, ''].join('\n');
    const table = await openTable(file);
    await table.scrollToEnd();
    await table.paste(99_999, 1, 'pasted-a\npasted-b');
    expect(table.text()).toBe(file.replace('\n100000,row100000\n', '\n100000,pasted-a\n'));
  });
});

describe('TableArtifact column filter', () => {
  test('a long value list on a short screen ends above the bottom inset, also when the inset changes while it is open', async () => {
    const page = document.documentElement;
    Object.defineProperty(page, 'clientHeight', { configurable: true, value: 300 });
    page.style.setProperty('--oc-safe-area-bottom', '48px');
    const stylesheet = document.createElement('style');
    try {
      await openTable(['item', ...Array.from({ length: 40 }, (_, row) => `value ${row}`), ''].join('\n'));
      const heading = Array.from(container!.querySelectorAll('th')).find((cell) => cell.textContent?.includes('item'))!;
      await act(async () => {
        heading.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
        await browser.happyDOM.waitUntilComplete();
      });
      const trigger = document.querySelector<HTMLElement>('[role="menuitem"][aria-haspopup="menu"]')!;
      await act(async () => {
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        await browser.happyDOM.waitUntilComplete();
      });
      const submenu = document.querySelector<HTMLElement>('[data-slot="dropdown-menu-sub-content"]')!;
      stylesheet.textContent = (await compile('@tailwind utilities;')).build(Array.from(submenu.classList));
      document.head.append(stylesheet);
      // The computed cap is a length or a min() of lengths; the smallest one stops the list.
      const heightCap = () => Math.min(...Array.from(getComputedStyle(submenu).maxHeight.matchAll(/([\d.]+)(px|rem)/g),
        ([, value, unit]) => Number(value) * (unit === 'rem' ? 16 : 1)));

      const withInset = heightCap();
      expect(withInset).toBeLessThanOrEqual(300 - 48 - 5);
      await act(async () => {
        page.style.setProperty('--oc-safe-area-bottom', '0px');
        await browser.happyDOM.waitUntilComplete();
      });
      expect(heightCap() - withInset).toBe(48);
    } finally {
      stylesheet.remove();
      page.style.removeProperty('--oc-safe-area-bottom');
      Reflect.deleteProperty(page, 'clientHeight');
    }
  });
});
