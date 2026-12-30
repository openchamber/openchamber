import { EditorView } from '@codemirror/view';
import { focusChatInput } from '@/components/chat/composer/editor/dom';
import { sendToOwnerComposer } from '@/lib/contextWindow/ownerComposer';
import {
  formatCodeSelectionMarkdown,
  rangeToMarkdown,
  trimSelectionValue,
  wrapMarkdownSelectionForChat,
} from '@/components/chat/message/selectionMarkdown';
import { resolveShadowSelectionRange } from '@/components/chat/message/shadowSelection';
import { useInputStore } from '@/sync/input-store';
import { useUIStore } from '@/stores/useUIStore';
import { shortcutRegistry } from '@/lib/shortcuts';

const CHAT_INPUT_HOST_SELECTOR = '[data-chat-input="true"]';

interface ActiveSelectionToolbarActions {
  addToChat: () => void;
  dismiss: () => void;
}

interface ActiveSelectionToolbarRegistration extends ActiveSelectionToolbarActions {
  resumeGlobalShortcuts: () => void;
}

const activeSelectionToolbarRegistrations: ActiveSelectionToolbarRegistration[] = [];
let activeSelectionToolbarVersion = 0;

const releaseSelectionToolbar = (registration: ActiveSelectionToolbarRegistration): void => {
  const index = activeSelectionToolbarRegistrations.indexOf(registration);
  if (index === -1) return;

  activeSelectionToolbarRegistrations.splice(index, 1);
  registration.resumeGlobalShortcuts();
  activeSelectionToolbarVersion += 1;
};

export const registerActiveSelectionToolbar = (
  actions: ActiveSelectionToolbarActions,
): (() => void) => {
  const registration: ActiveSelectionToolbarRegistration = {
    ...actions,
    resumeGlobalShortcuts: shortcutRegistry.suspend(),
  };
  activeSelectionToolbarRegistrations.push(registration);
  activeSelectionToolbarVersion += 1;

  return () => releaseSelectionToolbar(registration);
};

export const hasActiveSelectionToolbar = (): boolean => activeSelectionToolbarRegistrations.length > 0;

export const getActiveSelectionToolbarVersion = (): number => activeSelectionToolbarVersion;

export const invokeActiveSelectionAddToChat = (): boolean => {
  const registration = activeSelectionToolbarRegistrations.at(-1);
  if (!registration) return false;

  releaseSelectionToolbar(registration);
  registration.addToChat();
  return true;
};

export const dismissActiveSelectionToolbar = (): boolean => {
  const registration = activeSelectionToolbarRegistrations.at(-1);
  if (!registration) return false;

  releaseSelectionToolbar(registration);
  registration.dismiss();
  return true;
};

type TerminalSelectionForChat = (target: EventTarget | null) => (() => void) | null;

const terminalSelectionsForChat = new Set<TerminalSelectionForChat>();

export const registerTerminalSelectionForChat = (readAttachment: TerminalSelectionForChat): (() => void) => {
  terminalSelectionsForChat.add(readAttachment);
  return () => { terminalSelectionsForChat.delete(readAttachment); };
};

export const readTerminalSelectionAttachment: TerminalSelectionForChat = (target) => {
  for (const readAttachment of terminalSelectionsForChat) {
    const attach = readAttachment(target);
    if (attach) return attach;
  }
  return null;
};

const isInsideChatComposer = (node: Node | null): boolean => {
  if (!node) {
    return false;
  }
  const asElement = node as Element;
  const element = typeof asElement.closest === 'function'
    ? asElement
    : (node as Node).parentElement;
  return Boolean(element?.closest(CHAT_INPUT_HOST_SELECTOR));
};

const readTextControlSelection = (element: Element): string | null => {
  if (isInsideChatComposer(element)) {
    return null;
  }

  const tag = element.tagName?.toLowerCase();
  if (tag === 'textarea') {
    const control = element as HTMLTextAreaElement;
    const start = control.selectionStart ?? 0;
    const end = control.selectionEnd ?? 0;
    const text = trimSelectionValue(control.value.slice(start, end));
    if (!text) {
      return null;
    }
    control.selectionStart = end;
    control.selectionEnd = end;
    return text;
  }

  if (tag === 'input') {
    const control = element as HTMLInputElement;
    const type = control.type?.toLowerCase() ?? 'text';
    if (!['text', 'search', 'url', 'tel', 'password'].includes(type)) {
      return null;
    }
    const start = control.selectionStart ?? 0;
    const end = control.selectionEnd ?? 0;
    const text = trimSelectionValue(control.value.slice(start, end));
    if (!text) {
      return null;
    }
    control.selectionStart = end;
    control.selectionEnd = end;
    return text;
  }

  return null;
};

const captureActiveElementSelection = (): string | null => {
  if (typeof document === 'undefined') {
    return null;
  }

  const activeElement = document.activeElement;
  if (!activeElement || typeof (activeElement as Element).tagName !== 'string') {
    return null;
  }

  const text = readTextControlSelection(activeElement as Element);
  return text ? wrapMarkdownSelectionForChat(text) : null;
};

const captureCodeMirrorSelection = (): string | null => {
  if (typeof document === 'undefined') {
    return null;
  }

  const focusedEditor = document.querySelector<HTMLElement>('.cm-editor.cm-focused');
  if (!focusedEditor || isInsideChatComposer(focusedEditor)) {
    return null;
  }

  const view = EditorView.findFromDOM(focusedEditor);
  if (!view) {
    return null;
  }

  const { from, to } = view.state.selection.main;
  if (from === to) {
    return null;
  }

  const text = trimSelectionValue(view.state.sliceDoc(from, to));
  if (!text) {
    return null;
  }

  view.dispatch({
    selection: { anchor: to },
  });

  return formatCodeSelectionMarkdown(text);
};

const captureDomSelection = (): string | null => {
  if (typeof window === 'undefined') {
    return null;
  }

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) {
    return null;
  }

  const range = selection.getRangeAt(0);
  if (isInsideChatComposer(range.commonAncestorContainer)) {
    return null;
  }
  const kept = document.querySelector('[data-selection-kept-from-chat]');
  if (kept && range.intersectsNode(kept)) {
    return null;
  }

  const selectionText = selection.toString();
  const plainText = trimSelectionValue(selectionText);
  if (!plainText) {
    return null;
  }

  const selectionRange = resolveShadowSelectionRange(range, plainText) ?? range;
  const markdown = rangeToMarkdown(range, selectionText, selectionRange);
  selection.removeAllRanges();
  return wrapMarkdownSelectionForChat(markdown);
};

export const captureSelectionMarkdownForChat = (): string | null => {
  return captureCodeMirrorSelection()
    ?? captureActiveElementSelection()
    ?? captureDomSelection();
};

export const addSelectionToChat = (options?: { focusWhenEmpty?: boolean }): boolean => {
  const markdown = captureSelectionMarkdownForChat();
  if (!markdown && options?.focusWhenEmpty === false) return false;

  useUIStore.getState().setSessionSwitcherOpen(false);

  if (markdown && !sendToOwnerComposer({ kind: 'text', text: markdown })) {
    useInputStore.getState().setPendingInputText(markdown, 'append');
  }

  queueMicrotask(() => {
    focusChatInput();
  });

  return markdown !== null;
};
