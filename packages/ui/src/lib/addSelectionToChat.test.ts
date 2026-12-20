import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';

const focusChatInputCalls: number[] = [];
const pendingInputCalls: Array<{ text: string | null; mode?: string }> = [];
const sessionSwitcherCalls: boolean[] = [];
const codeMirrorDispatches: Array<{ selection: { anchor: number } }> = [];

type MockCodeMirrorView = {
  state: {
    selection: { main: { from: number; to: number } };
    sliceDoc: (from: number, to: number) => string;
  };
  dispatch: (transaction: { selection: { anchor: number } }) => void;
};

let codeMirrorView: MockCodeMirrorView | null = null;

mock.module('@codemirror/view', () => ({
  EditorView: {
    findFromDOM: () => codeMirrorView,
  },
}));

mock.module('@/components/chat/composer/editor/dom', () => ({
  focusChatInput: () => {
    focusChatInputCalls.push(1);
  },
}));

mock.module('@/sync/input-store', () => ({
  useInputStore: {
    getState: () => ({
      setPendingInputText: (text: string | null, mode?: string) => {
        pendingInputCalls.push({ text, mode });
      },
    }),
  },
}));

mock.module('@/stores/useUIStore', () => ({
  useUIStore: {
    getState: () => ({
      setSessionSwitcherOpen: (open: boolean) => {
        sessionSwitcherCalls.push(open);
      },
    }),
  },
}));

const { addSelectionToChat, captureSelectionMarkdownForChat } = await import('./addSelectionToChat');

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;
const dom = new Window();

const installSelectionEnvironment = (options: {
  activeElement?: Element | null;
  focusedCodeMirror?: Element | null;
} = {}) => {
  const {
    activeElement = null,
    focusedCodeMirror = null,
  } = options;

  const documentLike = {
    activeElement,
    querySelector: (selector: string) => {
      if (selector === '.cm-editor.cm-focused') {
        return focusedCodeMirror;
      }
      return null;
    },
  };
  const windowLike = {
    getSelection: () => null,
  };
  Object.defineProperty(globalThis, 'document', { value: documentLike, configurable: true });
  Object.defineProperty(globalThis, 'window', { value: windowLike, configurable: true });
};

const clearCalls = () => {
  focusChatInputCalls.length = 0;
  pendingInputCalls.length = 0;
  sessionSwitcherCalls.length = 0;
  codeMirrorDispatches.length = 0;
  codeMirrorView = null;
};

afterEach(() => {
  dom.getSelection().removeAllRanges();
  dom.document.body.replaceChildren();
  Object.defineProperty(globalThis, 'document', { value: originalDocument, configurable: true });
  Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
});
afterAll(() => dom.happyDOM.close());

describe('captureSelectionMarkdownForChat', () => {
  beforeEach(() => {
    clearCalls();
  });

  test('returns null when nothing is selected', () => {
    installSelectionEnvironment();
    expect(captureSelectionMarkdownForChat()).toBeNull();
  });

  test('captures a textarea selection outside the composer and collapses it', () => {
    const textarea = {
      tagName: 'TEXTAREA',
      value: 'alpha beta gamma',
      selectionStart: 6,
      selectionEnd: 10,
      closest: () => null,
    } as unknown as HTMLTextAreaElement;

    installSelectionEnvironment({ activeElement: textarea });
    expect(captureSelectionMarkdownForChat()).toBe('```md\nbeta\n```');
    expect(textarea.selectionStart).toBe(10);
    expect(textarea.selectionEnd).toBe(10);
  });

  test('ignores selections inside the chat composer', () => {
    const textarea = {
      tagName: 'TEXTAREA',
      value: 'draft text',
      selectionStart: 0,
      selectionEnd: 5,
      closest: (selector: string) => (selector === '[data-chat-input="true"]' ? textarea : null),
    } as unknown as HTMLTextAreaElement;

    installSelectionEnvironment({ activeElement: textarea });
    expect(captureSelectionMarkdownForChat()).toBeNull();
  });

  test('captures a focused CodeMirror selection outside the composer and collapses it', () => {
    const focusedEditor = {
      closest: () => null,
    } as unknown as HTMLElement;

    codeMirrorView = {
      state: {
        selection: { main: { from: 4, to: 11 } },
        sliceDoc: (from: number, to: number) => 'const x'.slice(0, to - from),
      },
      dispatch: (transaction) => {
        codeMirrorDispatches.push(transaction);
        codeMirrorView!.state.selection.main = {
          from: transaction.selection.anchor,
          to: transaction.selection.anchor,
        };
      },
    };

    // sliceDoc should return the selected slice; use explicit text instead of slice math.
    codeMirrorView.state.sliceDoc = () => 'const x';

    installSelectionEnvironment({ focusedCodeMirror: focusedEditor });
    expect(captureSelectionMarkdownForChat()).toBe('```\nconst x\n```');
    expect(codeMirrorDispatches).toEqual([{ selection: { anchor: 11 } }]);
    expect(codeMirrorView.state.selection.main).toEqual({ from: 11, to: 11 });
  });

  test('ignores a focused CodeMirror editor inside the chat composer', () => {
    const focusedEditor = {
      closest: (selector: string) => (selector === '[data-chat-input="true"]' ? focusedEditor : null),
    } as unknown as HTMLElement;

    codeMirrorView = {
      state: {
        selection: { main: { from: 0, to: 5 } },
        sliceDoc: () => 'draft',
      },
      dispatch: (transaction) => {
        codeMirrorDispatches.push(transaction);
      },
    };

    installSelectionEnvironment({ focusedCodeMirror: focusedEditor });
    expect(captureSelectionMarkdownForChat()).toBeNull();
    expect(codeMirrorDispatches).toEqual([]);
  });

  test('captures a DOM selection from chat-message content and clears it', () => {
    Object.defineProperty(globalThis, 'document', { value: dom.document, configurable: true });
    Object.defineProperty(globalThis, 'window', { value: dom, configurable: true });
    const message = document.createElement('div');
    const text = document.createTextNode('Hello world');
    message.append(text);
    document.body.append(message);
    const range = document.createRange();
    range.selectNodeContents(text);
    const selection = window.getSelection();
    if (!selection) throw new Error('Missing selection');
    selection.addRange(range);
    expect(captureSelectionMarkdownForChat()).toBe('```md\nHello world\n```');
    expect(selection.rangeCount).toBe(0);
    expect(selection.isCollapsed).toBe(true);
  });

  test('quotes rendered diff text when the document range is collapsed and the shadow root has no selection', () => {
    Object.defineProperty(globalThis, 'document', { value: dom.document, configurable: true });
    Object.defineProperty(globalThis, 'window', { value: dom, configurable: true });
    const card = document.createElement('div');
    card.dataset.streamdown = 'code-block';
    card.innerHTML = '<div data-streamdown="code-block-body" data-language="diff"><diffs-container></diffs-container></div>';
    const body = card.firstElementChild!;
    const shadow = body.firstElementChild!.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<div>  selected line</div><div>next line</div>';
    document.body.append(card);
    const line = shadow.firstChild!.firstChild!;
    const selected = document.createRange();
    selected.selectNodeContents(line);
    const collapsed = document.createRange();
    collapsed.setStart(body, 0);
    collapsed.collapse(true);
    let cleared = 0;
    const selection = {
      rangeCount: 1,
      isCollapsed: true,
      toString: () => '  selected line',
      getRangeAt: () => collapsed,
      getComposedRanges: () => [selected],
      removeAllRanges: () => { cleared += 1; },
    };
    const original = dom.document.getSelection;
    const originalWindowSelection = dom.getSelection;
    Object.assign(dom.document, { getSelection: () => selection });
    Object.assign(dom, { getSelection: () => selection });
    try {
      expect(captureSelectionMarkdownForChat()).toBe('````md\n```diff\n  selected line\n```\n````');
      expect(cleared).toBe(1);
    } finally {
      Object.assign(dom.document, { getSelection: original });
      Object.assign(dom, { getSelection: originalWindowSelection });
    }
  });

  test('ignores a DOM selection inside the chat composer', () => {
    Object.defineProperty(globalThis, 'document', { value: dom.document, configurable: true });
    Object.defineProperty(globalThis, 'window', { value: dom, configurable: true });
    const composer = document.createElement('div');
    composer.setAttribute('data-chat-input', 'true');
    const text = document.createTextNode('draft');
    composer.append(text);
    document.body.append(composer);
    const range = document.createRange();
    range.selectNodeContents(text);
    const selection = window.getSelection();
    if (!selection) throw new Error('Missing selection');
    selection.addRange(range);
    expect(captureSelectionMarkdownForChat()).toBeNull();
    expect(selection.toString()).toBe('draft');
  });
});

describe('addSelectionToChat', () => {
  beforeEach(() => {
    clearCalls();
  });

  test('appends captured selection and focuses chat input', async () => {
    const textarea = {
      tagName: 'TEXTAREA',
      value: 'selected',
      selectionStart: 0,
      selectionEnd: 8,
      closest: () => null,
    } as unknown as HTMLTextAreaElement;
    installSelectionEnvironment({ activeElement: textarea });

    expect(addSelectionToChat()).toBe(true);
    expect(sessionSwitcherCalls).toEqual([false]);
    expect(pendingInputCalls).toEqual([{ text: '```md\nselected\n```', mode: 'append' }]);

    await Promise.resolve();
    expect(focusChatInputCalls.length).toBe(1);
  });

  test('second capture after textarea collapse does not append again', () => {
    const textarea = {
      tagName: 'TEXTAREA',
      value: 'selected',
      selectionStart: 0,
      selectionEnd: 8,
      closest: () => null,
    } as unknown as HTMLTextAreaElement;
    installSelectionEnvironment({ activeElement: textarea });

    expect(addSelectionToChat()).toBe(true);
    expect(addSelectionToChat()).toBe(false);
    expect(pendingInputCalls).toEqual([{ text: '```md\nselected\n```', mode: 'append' }]);
  });

  test('focuses chat input when nothing is selected', async () => {
    installSelectionEnvironment();

    expect(addSelectionToChat()).toBe(false);
    expect(pendingInputCalls).toEqual([]);

    await Promise.resolve();
    expect(focusChatInputCalls.length).toBe(1);
  });
});
