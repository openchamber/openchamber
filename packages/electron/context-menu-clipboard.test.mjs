import assert from 'node:assert/strict';
import test from 'node:test';
import { contextMenuItems, createCopyLinkMenuHook } from './context-menu-clipboard.mjs';
import { CONTEXT_MENU_LABEL_DICTIONARIES } from './menu-locales.mjs';

class TestClipboardItem {
  constructor(data) {
    this.data = data;
  }
}

test('each menu copies its own destination and bookmark in one awaited write', async () => {
  const writes = [];
  const pending = Promise.withResolvers();
  const hook = createCopyLinkMenuHook({
    clipboard: { write: (items) => { writes.push(items); return pending.promise; } },
    ClipboardItem: TestClipboardItem,
    onError: () => assert.fail('unexpected copy failure'),
  });
  const first = {};
  const second = {};
  const properties = { linkURL: 'https://example.com/a%20b?q=one&x=two#section', linkText: 'Read this' };
  assert.deepEqual(hook({ copyLink: () => first }, properties), []);
  hook({ copyLink: () => second }, { linkURL: 'https://example.org/', linkText: 'Another link' });

  let settled = false;
  const copy = first.click().then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  assert.deepEqual(writes, [[new TestClipboardItem({
    'text/plain': properties.linkURL,
    'electron application/bookmark': { title: 'Read this', url: properties.linkURL },
  })]]);
  pending.resolve();
  await copy;
  await second.click();
  assert.equal(writes.length, 2);
  assert.equal(writes[1][0].data['text/plain'], 'https://example.org/');
});

for (const failure of ['construct', 'write', 'reject']) {
  test(`handles ${failure} failure once without exposing clipboard data`, async () => {
    const error = new Error('private clipboard URL');
    const reports = [];
    const item = {};
    const hook = createCopyLinkMenuHook({
      clipboard: {
        write: () => {
          if (failure === 'write') throw error;
          return Promise.reject(error);
        },
      },
      ClipboardItem: failure === 'construct' ? class {
        constructor() { throw error; }
      } : TestClipboardItem,
      onError: (...args) => reports.push(args),
    });
    hook({ copyLink: () => item }, { linkURL: 'https://example.com/private', linkText: 'Private' });
    await item.click();
    assert.deepEqual(reports, [[]]);
  });
}

test('the context menu offers Paste and Match Style, the plain-text paste for formatted clipboards', () => {
  assert.equal(contextMenuItems.showPasteAndMatchStyle, true);
});

test('every other locale labels it in its own words, not in English and not as plain Paste', () => {
  const english = 'Paste and Match Style';
  assert.equal(CONTEXT_MENU_LABEL_DICTIONARIES.en.pasteAndMatchStyle, 'Paste and &Match Style');
  for (const locale of Object.keys(CONTEXT_MENU_LABEL_DICTIONARIES).filter((entry) => entry !== 'en')) {
    const { paste, pasteAndMatchStyle } = CONTEXT_MENU_LABEL_DICTIONARIES[locale];
    assert.ok(pasteAndMatchStyle, `${locale} has a label`);
    assert.notEqual(pasteAndMatchStyle, english, `${locale} still has the English label`);
    assert.notEqual(pasteAndMatchStyle, paste, `${locale} label equals plain Paste`);
  }
});

test('Paste and Match Style uses the wording of the platform and browser menus', () => {
  const expected = {
    de: 'Einsetzen und Stil anpassen',
    es: 'Pegar con el mismo estilo',
    fr: 'Coller et appliquer le style',
    ko: '붙여넣고 스타일 일치',
    pl: 'Wklej i dostosuj styl',
    'pt-BR': 'Colar com o mesmo estilo',
    uk: 'Вставити та допасувати стиль',
    gl: 'Pegar co mesmo estilo',
  };
  for (const [locale, label] of Object.entries(expected)) {
    assert.equal(CONTEXT_MENU_LABEL_DICTIONARIES[locale].pasteAndMatchStyle, label, locale);
  }
});
