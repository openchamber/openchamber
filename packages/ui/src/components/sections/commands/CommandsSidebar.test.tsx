import { afterAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  sessionStorage: browser.sessionStorage,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement,
  Event: browser.Event,
  MouseEvent: browser.MouseEvent,
  FocusEvent: browser.FocusEvent,
  CustomEvent: browser.CustomEvent,
  DOMRect: browser.DOMRect,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({}));

// React's input-event support is detected when react-dom loads.
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { testThemeContext } = await import('@/contexts/testing/appContexts');
const { I18nProvider } = await import('@/lib/i18n');
const { useI18nStore } = await import('@/lib/i18n/store');
const { toast } = await import('@/components/ui');
const { useCommandsStore } = await import('@/stores/useCommandsStore');
const { useSkillsStore } = await import('@/stores/useSkillsStore');
const { CommandsSidebar } = await import('./CommandsSidebar');

const container = document.createElement('div');
document.body.appendChild(container);
const root = createRoot(container);

afterAll(async () => {
  await act(async () => root.unmount());
  fetchSpy.mockRestore();
  browser.close();
});

test('the toast after renaming a command speaks the interface language', async () => {
  const success = spyOn(toast, 'success').mockImplementation(() => '');
  const command = { name: 'example', template: 'do it' };
  useCommandsStore.setState({
    commands: [command],
    commandsByDirectory: { __default__: [command] },
    loadCommands: async () => true,
    createCommand: async () => true,
    deleteCommand: async () => true,
  });
  useSkillsStore.setState({ loadSkills: async () => true });
  await useI18nStore.getState().setLocale('uk');
  await act(async () => { root.render(<ThemeSystemContext.Provider value={testThemeContext}><I18nProvider><CommandsSidebar /></I18nProvider></ThemeSystemContext.Provider>); });

  const row = [...container.querySelectorAll('button')].find((node) => node.textContent?.includes('/example'));
  await act(async () => { row?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
  const rename = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((node) => node.textContent === 'Перейменувати');
  if (!rename) throw new Error('Missing the rename item');
  await act(async () => { rename.click(); });
  const field = document.querySelector<HTMLInputElement>('[role="dialog"] input');
  if (!field) throw new Error('Missing the name field');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, 'renamed');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const confirm = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((node) => node.textContent === 'Перейменувати');
  await act(async () => { confirm?.click(); });

  expect(success.mock.calls.map(([message]) => message)).toEqual(['Команду перейменовано на «renamed»']);
});
