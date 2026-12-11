import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

test('a session has a drag control only while it can be dragged into a folder', async () => {
  const win = new Window({ url: 'http://localhost' });
  const globals = {
    window: win,
    document: win.document,
    Node: win.Node,
    Element: win.Element,
    HTMLElement: win.HTMLElement,
    DOMRect: win.DOMRect,
    MouseEvent: win.MouseEvent,
    MutationObserver: win.MutationObserver,
    ResizeObserver: win.ResizeObserver,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const drops: Array<{ sessionId: string; folderId: string }> = [];

  try {
    const { DraggableSessionRow, DroppableFolderWrapper, SessionFolderDndScope, SessionFolderOwnersProvider } = await import('./sessionFolderDnd');
    const render = (hasFolders: boolean, archivedBucket = false) => act(async () => root.render(
      <SessionFolderOwnersProvider ownerKeys={hasFolders ? ['project-a'] : []}>
        <SessionFolderDndScope
          scopeKey="/workspace"
          ownerKey="project-a"
          hasFolders={hasFolders}
          onSessionDroppedOnFolder={(sessionId, target) => drops.push({ sessionId, folderId: target.folderId })}
        >
          <DraggableSessionRow sessionId="session-a" ownerKey="project-a" sessionDirectory="/workspace" sessionTitle="Session A" archivedBucket={archivedBucket}>
            <button type="button" data-row-drag="">Session A</button>
          </DraggableSessionRow>
          {hasFolders ? <DroppableFolderWrapper folderId="folder-a" scopeKey="/workspace" ownerKey="project-a">
            {(ref, over) => <div id="folder-a" ref={ref} data-over={over}>Folder A</div>}
          </DroppableFolderWrapper> : null}
        </SessionFolderDndScope>
      </SessionFolderOwnersProvider>,
    ));
    await render(false);
    const button = container.querySelector('button');
    const wrapper = button?.parentElement;
    if (!button || !wrapper) throw new Error('Missing session row');
    const expectInactiveWrapper = () => {
      expect(wrapper.tabIndex).toBe(-1);
      expect(wrapper.getAttribute('role')).toBeNull();
      expect(wrapper.getAttribute('aria-describedby')).toBeNull();
    };
    expectInactiveWrapper();
    expect(button.tabIndex).toBe(0);

    await render(true, true);
    expectInactiveWrapper();
    await render(true);
    expect(wrapper.tabIndex).toBe(0);
    expect(wrapper.getAttribute('role')).toBe('button');

    const folder = container.querySelector('#folder-a');
    if (!folder) throw new Error('Missing folder');
    // happy-dom does not lay out elements. Give the real drag sensors a row and
    // a folder to measure before sending the mouse through both positions.
    wrapper.getBoundingClientRect = () => new DOMRect(0, 0, 150, 25);
    folder.getBoundingClientRect = () => new DOMRect(0, 60, 150, 25);
    const mouse = (target: EventTarget, type: string, clientY: number) =>
      act(async () => {
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 50, clientY }));
      });
    await mouse(button, 'mousedown', 12);
    await mouse(document, 'mousemove', 22);
    await mouse(document, 'mousemove', 72);
    expect(folder.getAttribute('data-over')).toBe('true');
    await mouse(document, 'mouseup', 72);
    expect(drops).toEqual([{ sessionId: 'session-a', folderId: 'folder-a' }]);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    await win.happyDOM.close();
  }
});
