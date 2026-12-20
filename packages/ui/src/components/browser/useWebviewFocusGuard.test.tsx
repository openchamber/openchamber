import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { useWebviewFocusGuard } from './useWebviewFocusGuard';

type GuardAgentAction = ReturnType<typeof useWebviewFocusGuard>;

describe('webview focus guard', () => {
  let dom: Window;
  let root: Root;
  let host: HTMLDivElement;
  let composer: HTMLTextAreaElement;
  let stage: HTMLDivElement;
  let webview: WebviewElement;
  let stageShown: boolean;
  let guardAgentAction: GuardAgentAction;
  let restoreGlobals: () => void;

  beforeEach(async () => {
    dom = new Window({ url: 'http://localhost/' });
    const globals = {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      Event: dom.Event,
      HTMLElement: dom.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const descriptors = Object.getOwnPropertyDescriptors(globalThis);
    Object.assign(globalThis, globals);
    restoreGlobals = () => {
      for (const key of Object.keys(globals)) {
        const descriptor = descriptors[key];
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    };

    host = document.createElement('div');
    document.body.appendChild(host);
    composer = document.createElement('textarea');
    document.body.appendChild(composer);

    stageShown = false;
    stage = Object.assign(document.createElement('div'), {
      getBoundingClientRect: () => new dom.DOMRect(0, 0, stageShown ? 400 : 0, 300),
      checkVisibility: () => stageShown,
    });
    document.body.appendChild(stage);
    webview = Object.assign(document.createElement('div'), {
      tabIndex: 0,
      getURL: () => '',
      getTitle: () => '',
      isLoading: () => false,
      isCrashed: () => false,
      canGoBack: () => false,
      canGoForward: () => false,
      loadURL: async () => {},
      clearHistory: () => {},
      goBack: () => {},
      goForward: () => {},
      reload: () => {},
      reloadIgnoringCache: () => {},
      getZoomLevel: () => 0,
      setZoomLevel: () => {},
      stop: () => {},
      getWebContentsId: () => 1,
      openDevTools: () => {},
      closeDevTools: () => {},
      isDevToolsOpened: () => false,
      executeJavaScript: async () => undefined,
      capturePage: async () => ({ toDataURL: () => '' }),
    });
    stage.appendChild(webview);

    const stageRef = { current: stage };
    const Harness = () => {
      guardAgentAction = useWebviewFocusGuard(webview, stageRef);
      return null;
    };
    composer.focus();
    root = createRoot(host);
    await act(async () => root.render(<Harness />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    restoreGlobals();
  });

  test('a hidden page that grabs focus hands it back to the composer', () => {
    webview.focus();
    expect(document.activeElement).toBe(composer);
  });

  test('a page the user can see takes focus when nothing drives it', () => {
    stageShown = true;
    webview.focus();
    expect(document.activeElement).toBe(webview);
  });

  test('a visible page cannot take focus while the agent opens or captures it', async () => {
    stageShown = true;
    await guardAgentAction(async () => {
      webview.focus();
      expect(document.activeElement).toBe(composer);
    });
    expect(document.activeElement).toBe(composer);
  });

  test('an action holding page focus keeps the page focused until the action ends', async () => {
    await guardAgentAction(async (holdPageFocus) => {
      holdPageFocus();
      webview.focus();
      expect(document.activeElement).toBe(webview);
    });
    expect(document.activeElement).toBe(composer);
  });

  test('releasing the hold returns focus while the action is still running', async () => {
    stageShown = true;
    await guardAgentAction(async (holdPageFocus) => {
      const release = holdPageFocus();
      webview.focus();
      release();
      expect(document.activeElement).toBe(composer);
      // A load the click started must not take focus back afterwards.
      webview.focus();
      expect(document.activeElement).toBe(composer);
    });
    expect(document.activeElement).toBe(composer);
  });

  test('a page the user was already in keeps focus after an agent click', async () => {
    stageShown = true;
    webview.focus();
    await guardAgentAction(async (holdPageFocus) => {
      holdPageFocus();
    });
    expect(document.activeElement).toBe(webview);
  });

  test('a user who leaves the page before the action takes focus gets their field back', async () => {
    stageShown = true;
    webview.focus();
    await guardAgentAction(async (holdPageFocus) => {
      composer.focus();
      const release = holdPageFocus();
      webview.focus();
      release();
    });
    expect(document.activeElement).toBe(composer);
  });

  test('a field the user picks while an action runs keeps focus when it ends', async () => {
    const other = document.createElement('input');
    document.body.appendChild(other);
    await guardAgentAction(async () => {
      other.focus();
    });
    expect(document.activeElement).toBe(other);
  });
});
