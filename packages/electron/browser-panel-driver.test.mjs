import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { createBrowserPanelDriver, keyEventsFor } from './browser-panel-driver.mjs';

test('keyEventsFor types the text of a named key that has one', () => {
  const [down, up] = keyEventsFor('Enter', 'linux');
  assert.equal(down.type, 'keyDown');
  assert.equal(down.text, '\r');
  assert.equal(down.windowsVirtualKeyCode, 13);
  assert.equal(up.type, 'keyUp');
});

test('keyEventsFor presses the plus key alone and with a modifier', () => {
  const [typed] = keyEventsFor('+', 'linux');
  assert.equal(typed.key, '+');
  assert.equal(typed.text, '+');
  const [zoom] = keyEventsFor('Control++', 'linux');
  assert.equal(zoom.key, '+');
  assert.equal(zoom.modifiers, 2);
  assert.throws(() => keyEventsFor('Shift+', 'linux'), /Unknown key \(empty\)/);
});

test('keyEventsFor sends a raw key down for keys that type nothing', () => {
  const [down] = keyEventsFor('Shift+Tab', 'linux');
  assert.equal(down.type, 'rawKeyDown');
  assert.equal(down.modifiers, 8);
  assert.equal(down.text, undefined);
});

test('keyEventsFor maps a letter to its code and types it, upper case with Shift', () => {
  const [down] = keyEventsFor('Shift+a', 'linux');
  assert.equal(down.key, 'A');
  assert.equal(down.code, 'KeyA');
  assert.equal(down.text, 'A');
});

test('keyEventsFor maps shifted US digits and punctuation while retaining unmodified text', () => {
  for (const [base, shifted] of Object.entries({
    '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
    '`': '~', '-': '_', '=': '+', '[': '{', ']': '}', '\\': '|', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?',
  })) {
    const [down, up] = keyEventsFor(`Shift+${base}`, 'linux');
    assert.equal(down.key, shifted);
    assert.equal(down.text, shifted);
    assert.equal(down.unmodifiedText, base);
    assert.equal(up.key, shifted);
  }
  const [letter] = keyEventsFor('Shift+a', 'linux');
  assert.equal(letter.unmodifiedText, 'a');
  const [chord] = keyEventsFor('Control+Shift+7', 'linux');
  assert.equal(chord.key, '&');
  assert.equal(chord.text, undefined);
});

test('keyEventsFor turns the platform shortcut into an editing command and types nothing', () => {
  const [mac] = keyEventsFor('Meta+a', 'darwin');
  assert.deepEqual(mac.commands, ['selectAll']);
  assert.equal(mac.text, undefined);
  const [other] = keyEventsFor('Control+a', 'linux');
  assert.deepEqual(other.commands, ['selectAll']);
  const [redo] = keyEventsFor('Meta+Shift+z', 'darwin');
  assert.deepEqual(redo.commands, ['redo']);
  const [plain] = keyEventsFor('Control+a', 'darwin');
  assert.equal(plain.commands, undefined);
});

test('keyEventsFor names what it accepts when the key or modifier is unknown', () => {
  assert.throws(() => keyEventsFor('Hyper+a'), /Unknown modifier Hyper/);
  assert.throws(() => keyEventsFor('F13'), /Unknown key F13/);
  assert.throws(() => keyEventsFor(''), /Unknown key/);
});

test('keyboard input stops when the browser page loses focus', async () => {
  const commands = [];
  let focused = false;
  const frame = { url: 'https://example.com/' };
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    if (method === 'Input.dispatchKeyEvent' && params.type === 'rawKeyDown') focused = false;
    return {};
  };
  const contents = { debugger: debuggerSession, get focusedFrame() { return focused ? frame : null; } };
  const driver = createBrowserPanelDriver();

  await assert.rejects(driver.run(contents, 'insertText', { text: 'private' }), /lost keyboard focus/);
  await assert.rejects(driver.run(contents, 'press', { key: 'Enter' }), /lost keyboard focus/);
  assert.equal(commands.filter(({ method }) => method.startsWith('Input.')).length, 0);

  focused = true;
  await assert.rejects(driver.run(contents, 'insertText', { text: 'late', expiresAt: 0 }), /expired/);
  await assert.rejects(driver.run(contents, 'press', { key: 'Enter', expiresAt: 0 }), /expired/);
  assert.equal(commands.filter(({ method }) => method.startsWith('Input.')).length, 0);
  await driver.run(contents, 'press', { key: 'Tab' });
  const events = commands.filter(({ method }) => method === 'Input.dispatchKeyEvent');
  assert.deepEqual(events.map(({ params }) => params.type), ['rawKeyDown']);
});

test('keyboard input follows the window focus, whether or not the app window is the active one', async () => {
  const commands = [];
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    return {};
  };
  const sent = () => commands.filter(({ method }) => method.startsWith('Input.')).length;
  const driver = createBrowserPanelDriver();

  // A background window never reports a focused page, while focus inside it is still in this page's frame.
  const inBackground = { debugger: debuggerSession, isFocused: () => false, focusedFrame: { url: 'https://example.com/form' } };
  await driver.run(inBackground, 'insertText', { text: 'typed' });
  await driver.run(inBackground, 'press', { key: 'Enter' });
  const sentWhileFocused = sent();
  assert.ok(sentWhileFocused > 0);

  // An active window still reports the page focused right after focus moved to the chat composer.
  const focusJustLeft = { debugger: debuggerSession, isFocused: () => true, focusedFrame: null };
  await assert.rejects(driver.run(focusJustLeft, 'insertText', { text: 'private' }), /lost keyboard focus/);
  await assert.rejects(driver.run(focusJustLeft, 'press', { key: 'Enter' }), /lost keyboard focus/);
  assert.equal(sent(), sentWhileFocused);
});

test('a key press that outlives its deadline sends no key release', async (t) => {
  const commands = [];
  let now = 1_000;
  t.mock.method(Date, 'now', () => now);
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    // The key-down returns after the action expired; a later action has focused the page again.
    if (method === 'Input.dispatchKeyEvent' && params.type === 'keyDown') now = 2_000;
    return {};
  };
  const contents = { debugger: debuggerSession, focusedFrame: { url: 'https://example.com/' } };
  const driver = createBrowserPanelDriver();

  await assert.rejects(driver.run(contents, 'press', { key: 'Enter', expiresAt: 1_500 }), /expired/);
  const events = commands.filter(({ method }) => method === 'Input.dispatchKeyEvent');
  assert.deepEqual(events.map(({ params }) => params.type), ['keyDown']);
});

const typingTarget = { frameId: 'fixture', expression: 'document.querySelector("input")' };
const typingTargetReply = (method) => {
  if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'fixture' } } };
  if (method === 'Page.createIsolatedWorld') return { executionContextId: 1 };
  if (method === 'Runtime.evaluate') return { result: { objectId: 'input' } };
  if (method === 'Runtime.callFunctionOn') return { result: { value: true } };
  return {};
};

test('typing uses keyboard events for printable text and direct insertion for other text', async () => {
  const commands = [];
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => { commands.push({ method, params }); return typingTargetReply(method); };
  const contents = { debugger: debuggerSession, focusedFrame: { url: 'https://example.com/' } };
  const driver = createBrowserPanelDriver();

  await driver.run(contents, 'insertText', { ...typingTarget, text: 'A+Привіт', expiresAt: Date.now() + 10_000 });
  const input = commands.filter(({ method }) => method.startsWith('Input.'));
  assert.deepEqual(input.map(({ method, params }) => [method, params.type, params.key, params.text]), [
    ['Input.dispatchKeyEvent', 'rawKeyDown', 'Shift', undefined],
    ['Input.dispatchKeyEvent', 'keyDown', 'A', 'A'],
    ['Input.dispatchKeyEvent', 'keyUp', 'A', undefined],
    ['Input.dispatchKeyEvent', 'keyUp', 'Shift', undefined],
    ['Input.dispatchKeyEvent', 'rawKeyDown', 'Shift', undefined],
    ['Input.dispatchKeyEvent', 'keyDown', '+', '+'],
    ['Input.dispatchKeyEvent', 'keyUp', '+', undefined],
    ['Input.dispatchKeyEvent', 'keyUp', 'Shift', undefined],
    ['Input.insertText', undefined, undefined, 'Привіт'],
  ]);
  assert.equal(input[5].params.code, 'Equal');
});

test('typing stops when a page moves focus into another frame', async () => {
  const commands = [];
  let focusedFrame = { frameToken: 'first', processId: 1 };
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    if (method === 'Input.dispatchKeyEvent' && params.type === 'keyDown') {
      focusedFrame = { frameToken: 'second', processId: 1 };
    }
    return typingTargetReply(method);
  };
  const contents = { debugger: debuggerSession, get focusedFrame() { return focusedFrame; } };
  const driver = createBrowserPanelDriver();
  await assert.rejects(driver.run(contents, 'insertText', { ...typingTarget, text: 'abc', expiresAt: Date.now() + 10_000 }), /lost keyboard focus/);
  assert.deepEqual(commands.filter(({ method }) => method === 'Input.dispatchKeyEvent').map(({ params }) => params.key), ['a']);
});

test('typing stops when another field in the same frame takes focus', async () => {
  const commands = [];
  let fieldFocused = true;
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    if (method === 'Input.dispatchKeyEvent' && params.type === 'keyDown') fieldFocused = false;
    if (method === 'Runtime.callFunctionOn') return { result: { value: fieldFocused } };
    return typingTargetReply(method);
  };
  const contents = { debugger: debuggerSession, focusedFrame: { frameToken: 'first', processId: 1 } };
  const driver = createBrowserPanelDriver();
  await assert.rejects(driver.run(contents, 'insertText', { ...typingTarget, text: 'abc', expiresAt: Date.now() + 10_000 }), /text field lost keyboard focus/);
  assert.deepEqual(commands.filter(({ method }) => method === 'Input.dispatchKeyEvent').map(({ params }) => params.key), ['a']);
});

test('a field-bound key does not go to another field', async () => {
  const commands = [];
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    if (method === 'Runtime.callFunctionOn') return { result: { value: false } };
    return typingTargetReply(method);
  };
  const contents = { debugger: debuggerSession, focusedFrame: { frameToken: 'first', processId: 1 } };
  const driver = createBrowserPanelDriver();
  await assert.rejects(driver.run(contents, 'press', { ...typingTarget, key: 'Delete', expiresAt: Date.now() + 10_000 }), /text field lost keyboard focus/);
  assert.equal(commands.filter(({ method }) => method === 'Input.dispatchKeyEvent').length, 0);
});

test('a field-bound Enter can finish after its keydown changes focus', async () => {
  const commands = [];
  let fieldFocused = true;
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    if (method === 'Input.dispatchKeyEvent' && params.type === 'keyDown') fieldFocused = false;
    if (method === 'Runtime.callFunctionOn') return { result: { value: fieldFocused } };
    return typingTargetReply(method);
  };
  const contents = { debugger: debuggerSession, focusedFrame: { frameToken: 'first', processId: 1 } };
  const driver = createBrowserPanelDriver();
  await driver.run(contents, 'press', { ...typingTarget, key: 'Enter', expiresAt: Date.now() + 10_000 });
  assert.deepEqual(commands.filter(({ method }) => method === 'Input.dispatchKeyEvent').map(({ params }) => params.type), ['keyDown']);
});

test('a field-bound key does not hide a debugger failure on release', async () => {
  let checks = 0;
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method) => {
    if (method === 'Runtime.callFunctionOn' && ++checks === 2) throw new Error('debugger disconnected');
    return typingTargetReply(method);
  };
  const contents = { debugger: debuggerSession, focusedFrame: { frameToken: 'first', processId: 1 } };
  const driver = createBrowserPanelDriver();
  await assert.rejects(driver.run(contents, 'press', { ...typingTarget, key: 'Enter', expiresAt: Date.now() + 10_000 }), /debugger disconnected/);
});

test('typing inserts long text at once', async () => {
  const commands = [];
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => { commands.push({ method, params }); return typingTargetReply(method); };
  const contents = { debugger: debuggerSession, focusedFrame: { url: 'https://example.com/' } };
  const driver = createBrowserPanelDriver();
  const text = 'a'.repeat(513);
  await driver.run(contents, 'insertText', { ...typingTarget, text, expiresAt: Date.now() + 10_000 });
  assert.deepEqual(commands.filter(({ method }) => method.startsWith('Input.')), [{ method: 'Input.insertText', params: { text } }]);
});

test('an older renderer without a field target keeps single insertion', async () => {
  const commands = [];
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => { commands.push({ method, params }); return {}; };
  const contents = { debugger: debuggerSession, focusedFrame: { url: 'https://example.com/' } };
  const driver = createBrowserPanelDriver();
  await driver.run(contents, 'insertText', { text: 'abc', expiresAt: Date.now() + 10_000 });
  assert.deepEqual(commands.filter(({ method }) => method.startsWith('Input.')), [{ method: 'Input.insertText', params: { text: 'abc' } }]);
});

test('typing stops after a dialog opens even if the key event returns later', async () => {
  const commands = [];
  const keyReturned = Promise.withResolvers();
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    if (method === 'Input.dispatchKeyEvent' && params.type === 'keyDown') {
      debuggerSession.emit('message', {}, 'Page.javascriptDialogOpening', { type: 'alert', message: 'stop', url: 'https://example.com/' });
      await keyReturned.promise;
    }
    return typingTargetReply(method);
  };
  const contents = { debugger: debuggerSession, focusedFrame: { url: 'https://example.com/' } };
  const driver = createBrowserPanelDriver();
  const result = await driver.run(contents, 'insertText', { ...typingTarget, text: 'abc', expiresAt: Date.now() + 10_000 });
  assert.equal(result.dialog.message, 'stop');
  keyReturned.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(commands.filter(({ method }) => method === 'Input.dispatchKeyEvent').map(({ params }) => params.key), ['a']);
});

test('typing continues after an agent tab automatically answers a dialog', async () => {
  const commands = [];
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    if (method === 'Input.dispatchKeyEvent' && params.type === 'keyDown' && params.key === 'a') {
      debuggerSession.emit('message', {}, 'Page.javascriptDialogOpening', { type: 'alert', message: 'stop', url: 'https://example.com/' });
    }
    return typingTargetReply(method);
  };
  const contents = { debugger: debuggerSession, focusedFrame: { url: 'https://example.com/' } };
  const driver = createBrowserPanelDriver();
  await driver.run(contents, 'dialogPolicy', { auto: true });
  await driver.run(contents, 'insertText', { ...typingTarget, text: 'abc', expiresAt: Date.now() + 10_000 });
  assert.deepEqual(commands.filter(({ method, params }) => method === 'Input.dispatchKeyEvent' && params.type === 'keyDown').map(({ params }) => params.key), ['a', 'b', 'c']);
  assert.equal((await driver.run(contents, 'takeAnsweredDialogs', {}))[0].answer, 'dismissed');
});

test('annotation messages cross CDP as data in the overlay context', async () => {
  const overlayContextId = 41;
  const overlayStarted = Promise.withResolvers();
  const overlayClosed = Promise.withResolvers();
  const declarationFor = [];
  const received = [];
  let worldCreated = false;
  let bindingContextId = null;
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    assert.notEqual(method, 'Runtime.enable');
    switch (method) {
      case 'Page.getFrameTree':
        return { frameTree: { frame: { id: 'fixture' } } };
      case 'Page.createIsolatedWorld':
        worldCreated = true;
        return { executionContextId: overlayContextId };
      case 'Runtime.addBinding':
        // Without Runtime.enable only a binding bound to an existing context id reaches the overlay world.
        assert.equal(worldCreated, true);
        assert.equal(params.executionContextName, undefined);
        bindingContextId = params.executionContextId;
        return {};
      case 'Runtime.evaluate':
        assert.equal(bindingContextId, overlayContextId);
        if (!params.awaitPromise) return { exceptionDetails: {} };
        overlayStarted.resolve();
        return overlayClosed.promise;
      case 'Runtime.callFunctionOn':
        assert.equal(params.executionContextId, overlayContextId);
        declarationFor.push(params.functionDeclaration);
        received.push(params.arguments[0].value);
        return { result: { value: { 'too late': false, queued: 'submitting' }[params.arguments[0].value.text] } };
      default:
        return {};
    }
  };
  const contents = { debugger: debuggerSession };
  const driver = createBrowserPanelDriver();
  const overlay = driver.run(contents, 'annotate', { expression: 'null', sessionId: 1 });

  await Promise.race([overlay, overlayStarted.promise]);
  const messages = [
    { type: 'insert', text: 'Review the "Daisy" button.' },
    { type: 'voice', phase: 'idle', note: 'Ready.' },
  ];
  try {
    for (const message of messages) {
      assert.deepEqual(await driver.run(contents, 'annotationSend', { message }), { delivered: true, submitting: false });
    }
    assert.deepEqual(received, messages);
    assert.deepEqual(await driver.run(contents, 'annotationSend', { message: { type: 'insert', text: 'too late' } }), { delivered: false, submitting: false });
    assert.deepEqual(await driver.run(contents, 'annotationSend', { message: { type: 'insert', text: 'queued', ends: true } }), { delivered: true, submitting: true });
    assert.equal(declarationFor[0], declarationFor[1]);
  } finally {
    overlayClosed.resolve({ result: { value: null } });
    await overlay;
  }
  assert.deepEqual(await driver.run(contents, 'annotationSend', { message: messages[0] }), { delivered: false, submitting: false });
});

test('a panel page gets Chrome client-hint metadata before it runs', async () => {
  const commands = [];
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    return {};
  };
  const contents = {
    debugger: debuggerSession,
    getUserAgent: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.75 Safari/537.36',
  };
  await createBrowserPanelDriver().run(contents, 'emulate', { pageBackground: true });
  const override = commands.find(({ method }) => method === 'Emulation.setUserAgentOverride');
  assert.equal(override.params.userAgent.includes('Chrome/156.0.0.0'), true);
  assert.equal(override.params.userAgentMetadata.brands.some((brand) => brand.brand === 'Google Chrome'), true);
  assert.equal(override.params.userAgentMetadata.brands.find((brand) => brand.brand === 'Google Chrome').version, '156');
});

test('a click approaches the target then holds the press', async () => {
  const commands = [];
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push({ method, params });
    if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'top' } } };
    return {};
  };
  await createBrowserPanelDriver().run({ debugger: debuggerSession }, 'click', { x: 40, y: 20, frameId: 'top' });
  const mouse = commands.filter(({ method }) => method === 'Input.dispatchMouseEvent');
  const moved = mouse.filter(({ params }) => params.type === 'mouseMoved');
  assert.ok(moved.length >= 4);
  assert.ok(moved[0].params.x < moved.at(-1).params.x);
  assert.equal(moved.at(-1).params.x, 40);
  assert.equal(moved.at(-1).params.y, 20);
  assert.equal(mouse.at(-2).params.type, 'mousePressed');
  assert.equal(mouse.at(-2).params.force, 0.5);
  assert.equal(mouse.at(-1).params.type, 'mouseReleased');
  assert.equal(mouse.at(-1).params.force, 0);
});

for (const lands of [true, false]) {
  test(`a click ${lands ? 'presses a target still under the mouse' : 'presses nothing once the target moved from under the mouse'}`, async () => {
    const commands = [];
    const debuggerSession = new EventEmitter();
    debuggerSession.isAttached = () => true;
    debuggerSession.sendCommand = async (method, params) => {
      commands.push(method === 'Input.dispatchMouseEvent' ? params.type : method);
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'top' } } };
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 1 };
      if (method === 'Runtime.evaluate') return { result: { value: { ok: true, lands } } };
      return {};
    };
    const outcome = await createBrowserPanelDriver().run({ debugger: debuggerSession }, 'click', { x: 40, y: 20, frameId: 'top', landing: 'check' });
    assert.ok(commands.indexOf('Runtime.evaluate') > commands.lastIndexOf('mouseMoved'));
    assert.equal(commands.includes('mousePressed'), lands);
    assert.deepEqual(outcome, { value: lands ? undefined : { missed: true } });
  });
}

test('a click presses nothing once the frame of its target moved', async () => {
  const commands = [];
  let frameTop = 100;
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    commands.push(method === 'Input.dispatchMouseEvent' ? params.type : method);
    if (method === 'Input.dispatchMouseEvent') frameTop = 60;
    if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'top' }, childFrames: [{ frame: { id: 'inner' } }] } };
    if (method === 'DOM.getFrameOwner') return { backendNodeId: 1 };
    if (method === 'DOM.resolveNode') return { object: { objectId: 'frame' } };
    if (method === 'Runtime.callFunctionOn') return { result: { value: { x: 0, y: frameTop } } };
    if (method === 'Page.createIsolatedWorld') return { executionContextId: 1 };
    if (method === 'Runtime.evaluate') return { result: { value: { ok: true, lands: true } } };
    return {};
  };
  const outcome = await createBrowserPanelDriver().run({ debugger: debuggerSession }, 'click', { x: 40, y: 20, frameId: 'inner', landing: 'check' });
  assert.ok(commands.includes('mouseMoved'));
  assert.equal(commands.includes('mousePressed'), false);
  assert.deepEqual(outcome, { value: { missed: true } });
});

test('full viewport capture selects CDP and returns the measured JPEG dimensions', async () => {
  const fullImage = Buffer.from('full-viewport').toString('base64');
  const debuggerSession = new EventEmitter();
  debuggerSession.isAttached = () => true;
  debuggerSession.sendCommand = async (method, params) => {
    if (method === 'Page.getLayoutMetrics') {
      return { cssVisualViewport: { pageX: 0, pageY: 0, clientWidth: 1440, clientHeight: 900 } };
    }
    if (method === 'Page.captureScreenshot') {
      assert.equal(params.captureBeyondViewport, true);
      assert.deepEqual(params.clip, { x: 0, y: 0, width: 1440, height: 900, scale: 1 });
      return { data: fullImage };
    }
    return {};
  };
  const contents = {
    debugger: debuggerSession,
    capturePage: async () => ({
      isEmpty: () => false,
      toJPEG: () => Buffer.from('clipped-viewport'),
      getSize: () => ({ width: 820, height: 900 }),
    }),
  };
  const driver = createBrowserPanelDriver({ measureCapture: (data) => {
    assert.equal(data, fullImage);
    return { width: 2880, height: 1800 };
  } });
  assert.deepEqual(await driver.captureViewport(contents, true), {
    mime: 'image/jpeg', base64: fullImage, width: 2880, height: 1800,
  });
  assert.deepEqual(await driver.captureViewport(contents), {
    mime: 'image/jpeg', base64: Buffer.from('clipped-viewport').toString('base64'), width: 820, height: 900,
  });
});
