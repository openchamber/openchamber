import { expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { captureAgentWebview, GUEST_TRANSFORM, PREVIEW_TRANSFORM, revealStage } from './webviewCapture';
import { useCancelCaptureOnVisibilityChange } from '@/hooks/useBrowserCaptureLifecycle';

const jpeg = { mime: 'image/jpeg', base64: 'fixture', width: 2880, height: 1800 };

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};

const setup = async (initiallyVisible = true, userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)') => {
  const dom = new Window();
  const request = deferred<{ command: string; args: unknown }>();
  const reply = deferred<{ image: typeof jpeg } | { error: Error }>();
  const controller = new AbortController();
  const activeCapture = { current: { controller, fixedViewport: true } };
  const globals = {
    window: Object.assign(dom, {
      __OPENCHAMBER_DESKTOP__: {
        invoke: async (command: string, args: unknown) => {
          request.resolve({ command, args });
          const result = await reply.promise;
          if ('error' in result) throw result.error;
          return result.image;
        },
      },
    }),
    document: dom.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent } });
  const imagePrototype = dom.HTMLImageElement.prototype;
  const originalDecode = Object.getOwnPropertyDescriptor(imagePrototype, 'decode');
  Object.defineProperty(imagePrototype, 'decode', { configurable: true, value: async () => {} });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  // Use one ref callback for resize commits, as the browser pane does.
  const onView = (node: WebviewElement | null) => {
    if (!node) controller.abort(new Error('Tab closed'));
  };
  function Preview({ scale, open, visible }: { scale: number; open: boolean; visible: boolean }) {
    useCancelCaptureOnVisibilityChange(visible, activeCapture);
    const style: React.CSSProperties & { '--browser-preview-transform': string } = {
      '--browser-preview-transform': `scale(${scale})`,
    };
    return <div data-stage="" style={style}>{open ? <webview ref={onView} style={{ transform: GUEST_TRANSFORM }} /> : null}</div>;
  }
  const setPreview = async (scale: number, open = true, visible = initiallyVisible) => {
    await act(async () => root.render(
      <Preview scale={scale} open={open} visible={visible} />,
    ));
  };
  const dispose = async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      if (originalDecode) Object.defineProperty(imagePrototype, 'decode', originalDecode);
      else Reflect.deleteProperty(imagePrototype, 'decode');
      for (const key of [...Object.keys(globals), 'navigator']) {
        const original = originals[key];
        if (original) Object.defineProperty(globalThis, key, original);
        else Reflect.deleteProperty(globalThis, key);
      }
      await dom.happyDOM.close();
    }
  };
  try {
    await setPreview(0.25);
    const webview = host.querySelector<WebviewElement>('webview');
    const stage = host.querySelector<HTMLElement>('[data-stage]');
    if (!webview || !stage) throw new Error('Preview did not mount');
    webview.getWebContentsId = () => 7;
    webview.capturePage = async () => ({ toDataURL: () => 'data:image/png;base64,AA==' });
    return {
      webview, stage, setPreview, request, reply, dispose,
      capture: (waitForFrames: () => Promise<boolean> = async () => true, waitForQuiet: () => Promise<void> = async () => {}) => captureAgentWebview({
        webview,
        fixedViewport: true,
        showPreview: initiallyVisible,
        signal: controller.signal,
        prepareStage: () => {
          stage.style.position = 'fixed';
          return () => { stage.style.removeProperty('position'); };
        },
        waitForFrames,
        waitForQuiet,
      }),
    };
  } catch (error) {
    await dispose();
    throw error;
  }
};

for (const initiallyVisible of [false, true]) {
  test(`switching ${initiallyVisible ? 'away from' : 'to'} the capturing tab cancels the stale stage before paint`, async () => {
    const fixture = await setup(initiallyVisible);
    const settling = deferred<void>();
    const quiet = deferred<void>();
    try {
      const result = fixture.capture(async () => true, () => {
        settling.resolve();
        return quiet.promise;
      });
      await settling.promise;
      expect(fixture.stage.style.position).toBe('fixed');
      await fixture.setPreview(0.25, true, !initiallyVisible);
      expect(fixture.stage.style.position).toBe('');
      expect(fixture.webview.isConnected).toBe(true);
      quiet.resolve();
      await expect(result).rejects.toThrow('visibility changed during capture');
    } finally {
      quiet.resolve();
      await fixture.dispose();
    }
  });
}

test('a React resize before capture IPC updates the preview while the guest stays unscaled', async () => {
  const fixture = await setup();
  const prepared = deferred<void>();
  const captureFrame = deferred<boolean>();
  let waits = 0;
  try {
    const result = fixture.capture(async () => {
      if (++waits !== 2) return true;
      prepared.resolve();
      return captureFrame.promise;
    });
    await prepared.promise;
    await fixture.setPreview(0.5);
    const cover = fixture.stage.querySelector('img');
    expect(cover?.style.transform).toBe(PREVIEW_TRANSFORM);
    expect(fixture.stage.style.getPropertyValue('--browser-preview-transform')).toBe('scale(0.5)');
    expect(fixture.webview.style.getPropertyValue('--browser-capture-transform')).toBe('none');
    captureFrame.resolve(true);
    expect(await fixture.request.promise).toEqual({
      command: 'desktop_browser_capture_page',
      args: { webContentsId: 7, fullViewport: true },
    });
    fixture.reply.resolve({ image: jpeg });
    expect(await result).toEqual(jpeg);
    expect(fixture.stage.style.getPropertyValue('--browser-preview-transform')).toBe('scale(0.5)');
    expect(fixture.webview.style.getPropertyValue('--browser-capture-transform')).toBe('');
    expect(fixture.stage.querySelector('img')).toBeNull();
  } finally {
    await fixture.dispose();
  }
});

for (const userAgent of ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Mozilla/5.0 (X11; Linux x86_64)']) {
  test(`a fitted capture stays live and rejects a late JPEG after switching tabs on ${userAgent}`, async () => {
    const fixture = await setup(true, userAgent);
    try {
      const originalStyle = fixture.webview.style.cssText;
      fixture.webview.capturePage = async () => { throw new Error('A fitted capture should not take a temporary frame'); };
      const result = fixture.capture();
      expect(await fixture.request.promise).toEqual({
        command: 'desktop_browser_capture_page',
        args: { webContentsId: 7 },
      });
      await fixture.setPreview(0.5);
      expect(fixture.webview.style.cssText).toBe(originalStyle);
      expect(fixture.stage.querySelector('img')).toBeNull();
      expect(fixture.stage.style.getPropertyValue('--browser-preview-transform')).toBe('scale(0.5)');
      await fixture.setPreview(0.5, true, false);
      expect(fixture.stage.style.position).toBe('');
      fixture.reply.resolve({ image: jpeg });
      await expect(result).rejects.toThrow('visibility changed during capture');
    } finally {
      await fixture.dispose();
    }
  });
}

test('an IPC failure releases the held preview frame and temporary styles', async () => {
  const fixture = await setup();
  try {
    const originalStyle = fixture.webview.style.cssText;
    const result = fixture.capture();
    await fixture.request.promise;
    const cover = fixture.stage.querySelector('img');
    expect(cover).not.toBeNull();
    fixture.reply.resolve({ error: new Error('Capture failed') });
    await expect(result).rejects.toThrow('Capture failed');
    expect(cover?.isConnected).toBe(false);
    expect(cover?.hasAttribute('src')).toBe(false);
    expect(fixture.webview.style.cssText).toBe(originalStyle);
    expect(fixture.stage.style.position).toBe('');
  } finally {
    await fixture.dispose();
  }
});

test('closing the tab releases the frame immediately and refuses a late JPEG', async () => {
  const fixture = await setup();
  try {
    const originalStyle = fixture.webview.style.cssText;
    const result = fixture.capture();
    await fixture.request.promise;
    const cover = fixture.stage.querySelector('img');
    expect(cover).not.toBeNull();
    await fixture.setPreview(0.25, false);
    expect(cover?.isConnected).toBe(false);
    expect(cover?.hasAttribute('src')).toBe(false);
    expect(fixture.webview.style.cssText).toBe(originalStyle);
    expect(fixture.stage.style.position).toBe('');
    fixture.reply.resolve({ image: jpeg });
    await expect(result).rejects.toThrow('Tab closed');
  } finally {
    await fixture.dispose();
  }
});

test('a stage below the window is drawn inside it, or a closed bottom zone is never captured', async () => {
  const dom = new Window({ width: 1280, height: 800 });
  const originals = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, { window: dom, document: dom.document });
  try {
    const stage = document.createElement('div');
    Object.defineProperty(stage, 'getBoundingClientRect', { value: () => ({ top: 881, left: 300, right: 1254, width: 954, height: 223 }) });
    Object.defineProperty(stage, 'checkVisibility', { value: () => false });
    const restore = revealStage(stage, 'capture');
    expect(stage.style.top).toBe('577px');
    restore();
    expect(stage.style.top).toBe('');
  } finally {
    for (const key of ['window', 'document']) {
      const original = originals[key];
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    }
    await dom.happyDOM.close();
  }
});
