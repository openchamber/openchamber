import { afterEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { strToU8, zipSync } from 'fflate';

import type { OfficePreview } from './officeDocument';
import { cellKey, type WorkbookDocument } from './workbook/model';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent, navigator: browser.navigator, localStorage: browser.localStorage,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement,
  KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent, ClipboardEvent: browser.ClipboardEvent, DataTransfer: browser.DataTransfer,
  ResizeObserver: browser.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  getComputedStyle: browser.getComputedStyle.bind(browser),
});
// The row list draws only what fits its scroller; happy-dom lays out nothing.
Object.defineProperty(browser.HTMLElement.prototype, 'clientHeight', { get: () => 600 });
Object.defineProperty(browser.HTMLElement.prototype, 'clientWidth', { get: () => 800 });

// React DOM and the i18n store read the DOM when imported, so it goes in first.
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { OfficeArtifact } = await import('./OfficeArtifact');
const { WorkbookBook } = await import('./documentClient');
const { openWorkbookDocument } = await import('./workbook/workbookSession');
const { handleDocumentCall } = await import('./documentHost');

const bytes = new Uint8Array([1, 2, 3]);
let root: Root | null = null;

const render = async (element: React.ReactElement) => {
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<I18nProvider>{element}</I18nProvider>);
  });
  return container;
};

// The rows given, each holding `row<number>` in column A.
const sheetWith = (rows: number[], extra = '') => new Uint8Array(zipSync({
  'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="Data" r:id="rId1"/></sheets></workbook>'),
  'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="x"/></Relationships>'),
  'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${rows.map((row) => `<row r="${row}"><c r="A${row}" t="inlineStr"><is><t>row${row}</t></is></c></row>`).join('')}</sheetData>${extra}</worksheet>`),
}));

const sheetOf = (rowCount: number, first = 1) => sheetWith(Array.from({ length: rowCount }, (_, index) => index + first));

const repeatedOds = (rows: number) => new Uint8Array(zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
  'content.xml': strToU8(`<office:document-content><table:table table:name="Data"><table:table-row table:number-rows-repeated="${rows}"><table:table-cell office:value-type="string"><text:p>kept</text:p></table:table-cell></table:table-row></table:table></office:document-content>`),
}));

// A workbook as the Files view holds it: each save replaces the bytes on disk.
const openBook = async (name: string, bytes: Uint8Array<ArrayBuffer>) => {
  let onDisk = bytes;
  let saves = 0;
  let waiting = { saves: 0, resolve: () => {} };
  let heldLayouts: Array<() => void> | null = null;
  const layouts: Array<Promise<unknown>> = [];
  const call: ConstructorParameters<typeof WorkbookBook>[0] = async (op, args, onChunk) => {
    if (op !== 'workbook.layout') return handleDocumentCall(op, args, (chunk) => onChunk?.(chunk));
    const layout = (async () => {
      if (heldLayouts) await new Promise<void>((resolve) => { heldLayouts?.push(resolve); });
      return handleDocumentCall(op, args, (chunk) => onChunk?.(chunk));
    })();
    layouts.push(layout);
    return layout;
  };
  const container = await render(
    <OfficeArtifact
      name={name}
      path={`/${name}`}
      sizeBytes={null}
      loadBytes={async () => onDisk}
      readPreview={async (_, path, loaded) => {
        const opened = await call('workbook.open', { book: path, path, name, bytes: loaded });
        return { kind: 'workbook', book: new WorkbookBook(call, path, opened!), bytes: loaded };
      }}
      onSave={async (_, next) => {
        onDisk = next;
        saves += 1;
        if (saves === waiting.saves) waiting.resolve();
        return true;
      }}
    />,
  );
  const grid = container.querySelector('[role="grid"]')!;
  return {
    holdLayouts: () => { heldLayouts = []; },
    releaseLayouts: async () => {
      const held = heldLayouts ?? [];
      heldLayouts = null;
      await act(async () => held.forEach((release) => release()));
    },
    settleLayouts: async () => act(async () => { await Promise.all(layouts); }),
    // A row that is not drawn is near the end of the sheet, where the tests work.
    select: async (row: number, column = 0) => {
      const cellAt = () => Array.from(grid.querySelectorAll('tbody tr')).find((line) => line.querySelector('td')?.textContent === String(row))?.querySelectorAll('td')[column + 1];
      if (!cellAt()) {
        const scroller = grid.querySelector('.overlay-scrollbar-target')!;
        await act(async () => {
          scroller.scrollTop = Number.MAX_SAFE_INTEGER;
          scroller.dispatchEvent(new Event('scroll'));
        });
      }
      const cell = cellAt()!;
      await act(async () => {
        cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      });
    },
    paste: (text: string) => () => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      grid.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    },
    undo: () => () => grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })),
    clear: () => () => grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })),
    // Every step runs before any of them is written, so all of them meet the same layout.
    queue: async (...steps: Array<() => void>) => {
      const written = new Promise<void>((resolve) => { waiting = { saves: saves + steps.length, resolve }; });
      await act(async () => {
        for (const step of steps) step();
        await written;
      });
    },
    cell: async (row: number, column = 0) => (await openWorkbookDocument(name, onDisk))?.sheets[0].cells.get(cellKey(row, column))?.display,
  };
};

const openSheet = (rowCount: number) => openBook('big.xlsx', sheetOf(rowCount));

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

describe('OfficeArtifact', () => {
  test('a page goes into a frame that cannot reach the app', async () => {
    const preview: OfficePreview = { kind: 'page', html: '<p>Deck</p>', slideCount: 3 };
    const container = await render(
      <OfficeArtifact name="deck.pptx" path="/deck.pptx" sizeBytes={2048} loadBytes={async () => bytes} readPreview={async () => preview} />,
    );
    const frame = container.querySelector('iframe');
    expect(frame?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame?.getAttribute('srcdoc')).toBe('<p>Deck</p>');
    expect(container.textContent).toContain('3 slides');
  });

  test('a workbook shows column letters, row numbers and its own column count', async () => {
    const document: WorkbookDocument = {
      sheets: [{
        name: 'Data',
        rowCount: 3,
        columnCount: 2,
        locked: new Set(),
        protected: false,
        cells: new Map([
          ['1:0', { row: 1, column: 0, kind: 'number', raw: '1', display: '1' }],
          ['3:1', { row: 3, column: 1, kind: 'text', raw: 'b', display: 'b' }],
        ]),
      }],
      definedNames: [],
      date1904: false,
      write: async () => bytes,
      canRestructure: () => false,
      restructure: async () => bytes,
    };
    const { adoptWorkbook } = await import('./documentHost');
    const opened = await adoptWorkbook('test-book', '/book.xlsx', 'book.xlsx', bytes, document);
    if (!opened) throw new Error('no book');
    const preview: OfficePreview = { kind: 'workbook', book: new WorkbookBook((op, args, onChunk) => handleDocumentCall(op, args, (chunk) => onChunk?.(chunk)), 'test-book', opened), bytes };
    const container = await render(
      <OfficeArtifact name="book.xlsx" path="/book.xlsx" sizeBytes={null} loadBytes={async () => bytes} readPreview={async () => preview} />,
    );
    expect(Array.from(container.querySelectorAll('th:not(:last-child)')).map((cell) => cell.textContent)).toEqual(['', 'A', 'B']);
    expect(container.textContent).toContain('3 rows · 2 columns');
  });

  test('a file that cannot be parsed says so and keeps its actions', async () => {
    const container = await render(
      <OfficeArtifact
        name="locked.docx"
        path="/locked.docx"
        sizeBytes={null}
        loadBytes={async () => bytes}
        readPreview={async () => { throw new Error('not a zip'); }}
        actions={<button type="button">Save file</button>}
      />,
    );
    expect(container.textContent).toContain('damaged or protected with a password');
    expect(container.textContent).toContain('Save file');
  });

  test('a failed read offers Retry and reads again', async () => {
    let reads = 0;
    const preview: OfficePreview = { kind: 'page', html: '<p>Doc</p>', slideCount: null };
    const container = await render(
      <OfficeArtifact
        name="doc.docx"
        path="/doc.docx"
        sizeBytes={null}
        loadBytes={async () => {
          reads += 1;
          if (reads === 1) throw new Error('offline');
          return bytes;
        }}
        readPreview={async () => preview}
      />,
    );
    expect(container.textContent).toContain('Couldn\'t read doc.docx');
    await act(async () => {
      container.querySelector('button')?.click();
    });
    expect(reads).toBe(2);
    expect(container.querySelector('iframe')).not.toBeNull();
  });

  test('a paste on the last shown row of a sheet past the 100,000-row cap leaves the rows it does not show', async () => {
    const sheet = await openSheet(100_004);
    await sheet.select(100_000);
    await sheet.queue(sheet.paste('pasted-a\npasted-b'));
    expect(await sheet.cell(100_000)).toBe('pasted-a');
    expect(await sheet.cell(100_001)).toBe('row100001');
  }, 60_000);

  test('a second paste on a full sheet keeps the row the first one added past the cap', async () => {
    const sheet = await openSheet(100_000);
    await sheet.select(100_000);
    await sheet.queue(sheet.paste('first-a\nfirst-b'), sheet.paste('second-a\nsecond-b'));
    expect(await sheet.cell(100_000)).toBe('second-a');
    expect(await sheet.cell(100_001)).toBe('first-b');
  }, 60_000);

  test('a paste under a small sheet adds every line while the layout after a change to its last column is still loading', async () => {
    const sheet = await openSheet(3);
    sheet.holdLayouts();
    await sheet.select(1, 1);
    await sheet.queue(sheet.paste('b1'));
    await sheet.select(4);
    await sheet.queue(sheet.paste('pasted-a\npasted-b\npasted-c'));
    await sheet.releaseLayouts();
    expect([await sheet.cell(4), await sheet.cell(5), await sheet.cell(6)]).toEqual(['pasted-a', 'pasted-b', 'pasted-c']);
  });

  test('a second paste under a small sheet replaces every line of the first while the layout is still loading', async () => {
    const sheet = await openSheet(3);
    sheet.holdLayouts();
    await sheet.select(4);
    await sheet.queue(sheet.paste('first-a\nfirst-b'));
    await sheet.select(4);
    await sheet.queue(sheet.paste('second-a\nsecond-b\nsecond-c'));
    await sheet.releaseLayouts();
    expect([await sheet.cell(4), await sheet.cell(5), await sheet.cell(6)]).toEqual(['second-a', 'second-b', 'second-c']);
  });

  test('a paste right after undo adds the row the undo freed below a full sheet', async () => {
    const sheet = await openSheet(100_000);
    await sheet.select(100_000);
    await sheet.queue(sheet.paste('first-a\nfirst-b'));
    await sheet.settleLayouts();
    await sheet.select(100_000);
    await sheet.queue(sheet.undo(), sheet.paste('second-a\nsecond-b'));
    expect(await sheet.cell(100_000)).toBe('second-a');
    expect(await sheet.cell(100_001)).toBe('second-b');
  }, 60_000);

  test('a paste right after undo leaves the row the undo brought back past the grid', async () => {
    const sheet = await openBook('big.xlsx', sheetOf(100_000, 2));
    await sheet.select(100_001);
    await sheet.queue(sheet.clear());
    await sheet.settleLayouts();
    await sheet.select(100_000);
    await sheet.queue(sheet.undo(), sheet.paste('pasted-a\npasted-b'));
    expect(await sheet.cell(100_000)).toBe('pasted-a');
    expect(await sheet.cell(100_001)).toBe('row100001');
  }, 60_000);

  test('a paste after undoing an earlier paste leaves the row an undo brings back', async () => {
    const sheet = await openBook('gap.xlsx', sheetWith([1, 2, 3, 5]));
    await sheet.select(5);
    await sheet.queue(sheet.clear());
    // A write to the spare column lays the grid out again, ending at A4.
    await sheet.select(1, 1);
    await sheet.queue(sheet.paste('b1'));
    await sheet.settleLayouts();
    sheet.holdLayouts();
    await sheet.select(4);
    await sheet.queue(sheet.paste('first-a\nfirst-b'));
    await sheet.queue(sheet.undo(), sheet.undo(), sheet.undo(), sheet.paste('second-a\nsecond-b'));
    await sheet.releaseLayouts();
    expect(await sheet.cell(4)).toBe('second-a');
    expect(await sheet.cell(5)).toBe('row5');
  });

  test('a paste after undoing the second of two pastes still adds the row the first one added', async () => {
    const sheet = await openSheet(3);
    sheet.holdLayouts();
    await sheet.select(4);
    await sheet.queue(sheet.paste('first-a\nfirst-b'), sheet.paste('second-a\nsecond-b'), sheet.undo(), sheet.paste('third-a\nthird-b'));
    await sheet.releaseLayouts();
    expect([await sheet.cell(4), await sheet.cell(5)]).toEqual(['third-a', 'third-b']);
  });

  test('a paste across merged cells under a small sheet still adds the line after them', async () => {
    const sheet = await openBook('merged.xlsx', sheetWith([1, 2, 3], '<mergeCells><mergeCell ref="A3:A5"/></mergeCells>'));
    await sheet.select(3);
    await sheet.queue(sheet.paste('line-a\nline-b\nline-c\nline-d'));
    expect(await sheet.cell(3)).toBe('line-a');
    expect(await sheet.cell(6)).toBe('line-d');
  });

  test('a paste after a change above a capped sheet leaves the rows its grid omitted', async () => {
    const sheet = await openSheet(100_001);
    await sheet.select(1);
    await sheet.queue(sheet.clear());
    await sheet.select(100_000);
    await sheet.queue(sheet.paste('pasted-a\npasted-b'));
    expect(await sheet.cell(100_000)).toBe('pasted-a');
    expect(await sheet.cell(100_001)).toBe('row100001');
  }, 60_000);

  test('a paste after a change in the empty row under a capped ODS repeat leaves the next hidden copy', async () => {
    const sheet = await openBook('repeat.ods', repeatedOds(1_003));
    sheet.holdLayouts();
    await sheet.select(1_001, 1);
    await sheet.queue(sheet.paste('b'));
    await sheet.select(1_001);
    await sheet.queue(sheet.paste('x\ny'));
    await sheet.releaseLayouts();
    expect(await sheet.cell(1_002)).toBe('kept');
  });
});
