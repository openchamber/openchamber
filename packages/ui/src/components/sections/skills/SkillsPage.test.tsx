import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { skillDeletionTarget } from './skillLocations';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  customElements: browser.customElements, localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  HTMLTextAreaElement: browser.HTMLTextAreaElement, Text: browser.Text, NodeList: browser.NodeList,
  Event: browser.Event, FocusEvent: browser.FocusEvent, KeyboardEvent: browser.KeyboardEvent,
  MouseEvent: browser.MouseEvent, PointerEvent: browser.PointerEvent, DOMRect: browser.DOMRect,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});
const baseFetch = async (input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
  if (url.pathname === '/api/config/settings') return Response.json({});
  if (url.pathname === '/api/fs/home') return Response.json({ home: '/test' });
  if (url.pathname === '/api/location') return Response.json({ data: { directory: '/test' } });
  if (url.pathname === '/api/session') return Response.json({ data: [], cursor: {} });
  throw new Error(`Unexpected request: ${url.pathname}`);
};
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(baseFetch);
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { useSkillsStore } = await import('@/stores/useSkillsStore');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { EditorView } = await import('@codemirror/view');
const { SkillsPage } = await import('./SkillsPage');
const { SkillsSidebar } = await import('./SkillsSidebar');
const theme = getDefaultTheme(false);
const noThemeChange = (): never => { throw new Error('Unexpected theme change'); };
const themeContext = {
  currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
  setTheme: noThemeChange, reloadCustomThemes: noThemeChange, importTheme: noThemeChange, deleteImportedTheme: noThemeChange,
  isSystemPreference: false, setSystemPreference: noThemeChange, themeMode: 'light', setThemeMode: noThemeChange,
  lightThemeId: theme.metadata.id, darkThemeId: getDefaultTheme(true).metadata.id,
  setLightThemePreference: noThemeChange, setDarkThemePreference: noThemeChange,
} satisfies import('@/contexts/theme-system-context').ThemeContextValue;
const container = document.createElement('div');
document.body.appendChild(container);
let root = createRoot(container);
afterEach(async () => {
  await act(async () => root.unmount());
  root = createRoot(container);
});
afterAll(() => {
  fetchSpy.mockRestore();
  browser.close();
});

test('skill deletion addresses only the selected installation and rejects stale project rows', () => {
  const skill = { id: 'one', name: 'one', path: '/repo/.agents/skills/one/SKILL.md', scope: 'project', source: 'agents' } as const;
  expect(skillDeletionTarget(skill, '/repo')).toEqual({
    name: 'one', directory: '/repo', location: { scope: 'project', source: 'agents' },
  });
  expect(skillDeletionTarget(skill, '/other')).toBeNull();
  expect(skillDeletionTarget({ ...skill, name: 'other' }, '/repo')).toBeNull();
  expect(skillDeletionTarget({ ...skill, scope: 'user', path: '/home/me/.agents/skills/one/SKILL.md' }, '/repo')?.location)
    .toEqual({ scope: 'user', source: 'agents' });
});

test('skill refresh preserves newer editor text while a save is pending and switches entities', async () => {
  const skill = { id: 'one', name: 'one', path: '/test/one/SKILL.md', scope: 'user', source: 'opencode' } satisfies import('@/stores/useSkillsStore').DiscoveredSkill;
  let persisted = 'initial';
  const writes: Array<{ instructions: string; finish: () => void }> = [];
  useSkillsStore.setState({ selectedSkillName: 'one', skills: [skill],
    getSkillByName: (name) => useSkillsStore.getState().skills.find((entry) => entry.name === name),
    getSkillDetail: async (name) => ({ name, sources: { md: { exists: true, path: skill.path, dir: '/test/one', fields: [], supportingFiles: [], description: name, instructions: persisted } } }),
    updateSkill: async (_name, input) => new Promise((resolve) => {
      const instructions = input.instructions ?? '';
      writes.push({ instructions, finish: () => {
        persisted = instructions + '\n';
        useSkillsStore.setState({ skills: [{ ...skill }] });
        resolve(true);
      } });
    }),
  });
  await act(async () => root.render(<I18nProvider><ThemeSystemContext.Provider value={themeContext}><SkillsPage /></ThemeSystemContext.Provider></I18nProvider>));
  const currentView = () => {
    const editorNode = container.querySelector<HTMLElement>('.cm-editor');
    if (!editorNode) throw new Error('Skill editor missing');
    const editor = EditorView.findFromDOM(editorNode);
    if (!editor) throw new Error('Skill editor view missing');
    return editor;
  };
  const edit = async (instructions: string) => {
    const editor = currentView();
    await act(async () => editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: `---\ndescription: one\n---\n\n${instructions}` } }));
    await act(async () => { editor.contentDOM.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
  };
  await edit('older');
  await edit('newer');
  await act(async () => useSkillsStore.setState({ skills: [{ ...skill }] }));
  expect(currentView().state.doc.toString()).toContain('newer');
  expect(writes.map((write) => write.instructions)).toEqual(['older']);
  await act(async () => { writes[0].finish(); });
  expect(currentView().state.doc.toString()).toContain('newer');
  expect(writes.map((write) => write.instructions)).toEqual(['older', 'newer']);
  await act(async () => { writes[1].finish(); });
  await act(async () => useSkillsStore.setState({ selectedSkillName: 'two', skills: [{ ...skill, name: 'two' }] }));
  expect(currentView().state.doc.toString()).toContain('description: two');
  let finishPending = () => {};
  await act(async () => useSkillsStore.setState({
    selectedSkillName: 'loading', skills: [{ ...skill, name: 'loading' }],
    getSkillDetail: async () => new Promise<null>((resolve) => { finishPending = () => resolve(null); }),
  }));
  await act(async () => useSkillsStore.setState({
    selectedSkillName: 'draft',
    skillDraft: { name: 'draft', scope: 'user', description: 'new draft', instructions: 'draft body' },
  }));
  expect(currentView().state.doc.toString()).toContain('description: new draft');
  await act(async () => { finishPending(); });
  expect(currentView().state.doc.toString()).toContain('draft body');
});

test('a skill list refresh keeps the name typed into a new skill', async () => {
  const builtIn = { id: 'opencode', name: 'OpenCode', path: '<built-in>', scope: 'user', source: 'opencode' } satisfies import('@/stores/useSkillsStore').DiscoveredSkill;
  useSkillsStore.setState({ selectedSkillName: 'new-skill', skills: [builtIn], skillsByDirectory: { __default__: [builtIn], '/test': [builtIn] },
    skillDraft: { name: 'new-skill', scope: 'user', source: 'opencode', description: '', instructions: '' },
    getSkillByName: (name) => useSkillsStore.getState().skills.find((entry) => entry.name === name),
  });
  await act(async () => root.render(<I18nProvider><ThemeSystemContext.Provider value={themeContext}><SkillsPage /></ThemeSystemContext.Provider></I18nProvider>));
  const nameInput = () => {
    const input = container.querySelector<HTMLInputElement>('input[placeholder="skill-name"]');
    if (!input) throw new Error('Skill name field missing');
    return input;
  };
  expect(nameInput().value).toBe('new-skill');
  await act(async () => {
    const input = nameInput();
    Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set?.call(input, 'net helper');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(nameInput().value).toBe('net-helper');
  // A catalog event or a slow first read replaces the list while the user is still filling the form.
  await act(async () => useSkillsStore.setState({ skills: [{ ...builtIn }], skillsByDirectory: { __default__: [{ ...builtIn }], '/test': [{ ...builtIn }] } }));
  expect(nameInput().value).toBe('net-helper');

  // Another skill takes the editor; coming back shows the draft again, not that skill's text.
  await act(async () => useSkillsStore.setState({ selectedSkillName: 'OpenCode',
    getSkillDetail: async (name) => ({ name, sources: { md: { exists: true, path: null, dir: null, fields: [], supportingFiles: [], description: 'built-in text', instructions: 'built-in body' } } }),
  }));
  await act(async () => useSkillsStore.setState({ selectedSkillName: 'new-skill' }));
  expect(nameInput().value).toBe('new-skill');
  const editorNode = container.querySelector<HTMLElement>('.cm-editor');
  if (!editorNode) throw new Error('Skill editor missing');
  expect(EditorView.findFromDOM(editorNode)?.state.doc.toString()).not.toContain('built-in');
});

test('a skill selected before the list is read stays selected until the list says it is gone', async () => {
  const builtIn = { id: 'opencode', name: 'OpenCode', path: '<built-in>', scope: 'user', source: 'opencode' } satisfies import('@/stores/useSkillsStore').DiscoveredSkill;
  // Settings in a VS Code tab receives the selection before it has read any skills.
  useSkillsStore.setState({ selectedSkillName: 'OpenCode', skillDraft: null, skills: [], skillsByDirectory: {},
    getSkillByName: (name) => useSkillsStore.getState().skills.find((entry) => entry.name === name),
    getSkillDetail: async (name) => ({ name, sources: { md: { exists: true, path: null, dir: null, fields: [], supportingFiles: [], description: name, instructions: 'text' } } }),
  });
  await act(async () => root.render(<I18nProvider><ThemeSystemContext.Provider value={themeContext}><SkillsPage /></ThemeSystemContext.Provider></I18nProvider>));
  expect(useSkillsStore.getState().selectedSkillName).toBe('OpenCode');

  await act(async () => useSkillsStore.setState({ skills: [builtIn], skillsByDirectory: { __default__: [builtIn], '/test': [builtIn] } }));
  expect(useSkillsStore.getState().selectedSkillName).toBe('OpenCode');

  await act(async () => useSkillsStore.setState({ skills: [], skillsByDirectory: { __default__: [], '/test': [] } }));
  expect(useSkillsStore.getState().selectedSkillName).toBeNull();
});

type SupportingFileBody = { path: string; content?: string | number | null };

test('Close writes a supporting file only after it loaded and was edited', async () => {
  const skill = { id: 'files', name: 'files', path: '/test/files/SKILL.md', scope: 'user', source: 'opencode' } satisfies import('@/stores/useSkillsStore').DiscoveredSkill;
  const supportingFiles = [{ name: 'reference.txt', path: 'reference.txt', fullPath: '/test/files/reference.txt' }];
  let readable = false;
  let stalled = false;
  let fileBody: SupportingFileBody = { path: 'reference.txt', content: 'two lines\r\nof text\r\n' };
  const writes: string[] = [];
  fetchSpy.mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(String(input), window.location.href), init);
    if (!new URL(request.url).pathname.startsWith('/api/config/skills/files/files/')) {
      return baseFetch(input);
    }
    if (request.method === 'PUT') {
      writes.push(await request.text());
      return Response.json({ success: true });
    }
    if (!readable) throw new TypeError('Failed to fetch');
    if (stalled) return new Promise<Response>(() => {});
    return Response.json(fileBody);
  });
  useSkillsStore.setState({ selectedSkillName: 'files', skillDraft: null, skills: [skill],
    getSkillByName: (name) => useSkillsStore.getState().skills.find((entry) => entry.name === name),
    getSkillDetail: async (name) => ({ name, sources: { md: { exists: true, path: skill.path, dir: '/test/files', fields: [], supportingFiles, description: name, instructions: 'text' } } }),
  });
  await act(async () => root.render(<I18nProvider><ThemeSystemContext.Provider value={themeContext}><SkillsPage /></ThemeSystemContext.Provider></I18nProvider>));

  const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
  const open = async () => {
    const row = [...container.querySelectorAll('span')].find((node) => node.textContent === 'reference.txt');
    if (!row) throw new Error('Supporting file row missing');
    await act(async () => { row.click(); });
  };
  const close = async () => {
    const button = [...(dialog()?.querySelectorAll('button') ?? [])].find((node) => node.textContent === 'Close' && !node.querySelector('svg'));
    if (!button) throw new Error('Close button missing');
    await act(async () => { button.click(); });
  };

  await open();
  expect(dialog() === null).toBe(true);
  expect(writes).toEqual([]);

  readable = true;
  await open();
  await close();
  expect(writes).toEqual([]);
  expect(dialog() === null).toBe(true);

  await open();
  const editorNode = dialog()?.querySelector<HTMLElement>('.cm-editor');
  const editor = editorNode ? EditorView.findFromDOM(editorNode) : null;
  if (!editor) throw new Error('Supporting file editor missing');
  await act(async () => editor.dispatch({ changes: { from: 0, insert: 'new ' } }));
  await close();
  expect(writes).toEqual([JSON.stringify({ content: 'new two lines\r\nof text\r\n' })]);

  const editAndClose = async () => {
    await open();
    const node = dialog()?.querySelector<HTMLElement>('.cm-editor');
    const view = node ? EditorView.findFromDOM(node) : null;
    if (!view) throw new Error('Supporting file editor missing');
    await act(async () => view.dispatch({ changes: { from: 0, insert: 'new ' } }));
    await close();
  };

  // A file with mixed line endings is saved with LF; only a uniformly CRLF file keeps CRLF.
  fileBody = { path: 'reference.txt', content: 'one\r\ntwo\nthree\r\n' };
  await editAndClose();
  expect(writes.slice(1)).toEqual([JSON.stringify({ content: 'new one\ntwo\nthree\n' })]);

  // A response without string content is a failed read: no editor, nothing written.
  for (const body of [{ path: 'reference.txt' }, { path: 'reference.txt', content: null }, { path: 'reference.txt', content: 42 }]) {
    fileBody = body;
    await open();
    expect(dialog() === null).toBe(true);
  }
  expect(writes.length).toBe(2);

  // An empty file still opens.
  fileBody = { path: 'reference.txt', content: '' };
  await editAndClose();
  expect(writes.slice(2)).toEqual([JSON.stringify({ content: 'new ' })]);

  // Leaving while the next read is still pending must not save the text edited above.
  stalled = true;
  await open();
  await act(async () => { dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(dialog() === null).toBe(true);
  expect(writes.length).toBe(3);
  fetchSpy.mockImplementation(baseFetch);
});

test('duplicating a skill opens a draft with its description and instructions', async () => {
  const skill = { id: 'one', name: 'one', path: '/test/one/SKILL.md', scope: 'user', source: 'opencode' } satisfies import('@/stores/useSkillsStore').DiscoveredSkill;
  let opened = 0;
  useSkillsStore.setState({ selectedSkillName: null, skillDraft: null, skills: [skill], skillsByDirectory: { __default__: [skill], '/test': [skill] },
    loadSkills: async () => true,
    getSkillDetail: async (name) => ({ name, sources: { md: { exists: true, path: skill.path, dir: '/test/one', fields: ['description', 'instructions'], supportingFiles: [], description: 'Original description', instructions: 'Original body' } } }),
  });
  await act(async () => root.render(<I18nProvider><ThemeSystemContext.Provider value={themeContext}><SkillsSidebar onItemSelect={() => { opened += 1; }} /></ThemeSystemContext.Provider></I18nProvider>));
  const row = [...container.querySelectorAll<HTMLElement>('.group')].find((node) => node.textContent?.includes('one'));
  if (!row) throw new Error('Skill row missing');
  await act(async () => { row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((node) => node.textContent?.includes('Duplicate'));
  if (!item) throw new Error('Duplicate action missing');
  await act(async () => { item.click(); });
  expect(useSkillsStore.getState().skillDraft).toMatchObject({ name: 'one-copy', description: 'Original description', instructions: 'Original body' });
  expect(useSkillsStore.getState().selectedSkillName).toBe('one-copy');
  expect(opened).toBe(1);
});
