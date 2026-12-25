import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const DOM_GLOBAL_NAMES = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'DOMRect', 'getComputedStyle', 'ResizeObserver', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const installDom = () => {
  const win = new Window({ url: 'http://localhost' });
  const previous = DOM_GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const values = { window: win, document: win.document, navigator: win.navigator, Node: win.Node, Element: win.Element,
    Event: win.Event, MouseEvent: win.MouseEvent, KeyboardEvent: win.KeyboardEvent, DOMRect: win.DOMRect,
    HTMLElement: win.HTMLElement, getComputedStyle: win.getComputedStyle.bind(win), ResizeObserver: win.ResizeObserver, MutationObserver: win.MutationObserver,
    requestAnimationFrame: win.requestAnimationFrame.bind(win), cancelAnimationFrame: win.cancelAnimationFrame.bind(win), IS_REACT_ACT_ENVIRONMENT: true };
  for (const name of DOM_GLOBAL_NAMES) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  const container = document.createElement('div');
  document.body.appendChild(container);
  return { container, restore: () => {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    void win.happyDOM.close();
  } };
};

// Base UI reads the DOM globals when it loads, so the menus are imported after the DOM is installed.
const loadMenus = async () => ({
  ...(await import('@/components/ui/context-menu')),
  ...(await import('@/components/ui/dropdown-menu')),
  ...(await import('@/components/session/sidebar/sessions/useSessionRowMenuState')),
  ...(await import('@/apps/mobileSidebar/MobileRowMenu')),
});
type Menus = Awaited<ReturnType<typeof loadMenus>>;
let menus: Menus;

const ControlledContextMenu = ({ onOpenChange }: { onOpenChange: (open: boolean) => void }) => {
  const { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } = menus;
  const [open, setOpen] = React.useState(true);
  return (
    <ContextMenu open={open} onOpenChange={(next) => { setOpen(next); onOpenChange(next); }}>
      <ContextMenuTrigger><div>file row</div></ContextMenuTrigger>
      <ContextMenuContent><ContextMenuItem>Rename</ContextMenuItem></ContextMenuContent>
    </ContextMenu>
  );
};

const SessionRowContextMenu = ({ pendingRename, completed }: { pendingRename: { current: boolean }; completed: string[] }) => {
  const { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger, useSessionRowMenuState } = menus;
  const [openKey, setOpenKey] = React.useState<string | null>('session-context:a');
  const menu = useSessionRowMenuState({
    menuInstanceKey: 'session-menu:a',
    contextMenuInstanceKey: 'session-context:a',
    openSidebarMenuKey: openKey,
    setOpenSidebarMenuKey: setOpenKey,
    hasDeferredCloseWork: () => pendingRename.current,
    onCloseComplete: () => {
      if (!pendingRename.current) return;
      pendingRename.current = false;
      completed.push('rename');
    },
  });
  return (
    <ContextMenu open={menu.isContextMenuOpen} onOpenChange={menu.handleContextMenuOpenChange} onOpenChangeComplete={menu.handleMenuOpenChangeComplete}>
      <ContextMenuTrigger><div data-open-key={openKey ?? ''}>session row</div></ContextMenuTrigger>
      <ContextMenuContent><ContextMenuItem>Rename</ContextMenuItem></ContextMenuContent>
    </ContextMenu>
  );
};

describe('menu dismissal', () => {
  let root: Root;
  let dom: ReturnType<typeof installDom>;

  beforeEach(async () => {
    dom = installDom();
    menus = await loadMenus();
    root = createRoot(dom.container);
    jest.useFakeTimers();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    jest.useRealTimers();
    dom.restore();
  });

  const menuOpen = () => document.querySelector('[role="menu"]') !== null;
  const blurWindow = async () => {
    await act(async () => {
      window.dispatchEvent(new window.Event('blur'));
      jest.advanceTimersByTime(50);
    });
  };

  test('a controlled context menu reports the close and disappears', async () => {
    const changes: boolean[] = [];
    await act(async () => root.render(<ControlledContextMenu onOpenChange={(open) => changes.push(open)} />));
    expect(menuOpen()).toBe(true);
    expect(document.documentElement.classList.contains('oc-menu-open')).toBe(true);

    await blurWindow();
    expect(changes).toEqual([false]);
    expect(menuOpen()).toBe(false);
    expect(document.documentElement.classList.contains('oc-menu-open')).toBe(false);
  });

  test('a row menu replaces the previous one and survives row changes', async () => {
    const { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuTrigger } = menus;
    const renderRows = (showSession: boolean, showWorktree: boolean) => act(async () => root.render(
      <React.StrictMode>
        <ContextMenuGroup>
          {showSession && (
            <ContextMenu>
              <ContextMenuTrigger data-row="session">Session</ContextMenuTrigger>
              <ContextMenuContent><ContextMenuItem>Rename session</ContextMenuItem></ContextMenuContent>
            </ContextMenu>
          )}
          {showWorktree && (
            <ContextMenu>
              <ContextMenuTrigger data-row="worktree">Worktree</ContextMenuTrigger>
              <ContextMenuContent><ContextMenuItem>Archive worktree</ContextMenuItem></ContextMenuContent>
            </ContextMenu>
          )}
        </ContextMenuGroup>
      </React.StrictMode>,
    ));
    const openMenu = async (row: string) => {
      await act(async () => {
        dom.container.querySelector(`[data-row="${row}"]`)?.dispatchEvent(
          new window.MouseEvent('contextmenu', { bubbles: true, button: 2, clientX: 20, clientY: 20 }),
        );
      });
    };
    const visibleActions = () => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);

    await renderRows(true, true);
    await openMenu('session');
    expect(visibleActions()).toEqual(['Rename session']);
    await openMenu('worktree');
    expect(visibleActions()).toEqual(['Archive worktree']);
    await renderRows(false, true);
    expect(visibleActions()).toEqual(['Archive worktree']);
    await renderRows(true, false);
    expect(visibleActions()).toEqual([]);
    await openMenu('session');
    expect(visibleActions()).toEqual(['Rename session']);
    await blurWindow();
    expect(visibleActions()).toEqual([]);
    await openMenu('session');
    expect(visibleActions()).toEqual(['Rename session']);
  });

  test('a long press on a phone row keeps its menu open after release until the next row or an outside tap', async () => {
    const { ContextMenuGroup, ContextMenuItem, MobileRowMenu } = menus;
    const activated: string[] = [];
    const activate = (name: string) => () => { activated.push(name); };
    await act(async () => root.render(
      <ContextMenuGroup>
        <MobileRowMenu menu={<ContextMenuItem onClick={activate('archive')}>Archive worktree</ContextMenuItem>}>
          <button type="button" data-row="worktree" onClick={activate('worktree')}>Worktree</button>
        </MobileRowMenu>
        <MobileRowMenu menu={<ContextMenuItem onClick={activate('rename')}>Rename session</ContextMenuItem>}>
          <button type="button" data-row="session" onClick={activate('session')}>Session</button>
        </MobileRowMenu>
      </ContextMenuGroup>,
    ));
    const find = (selector: string): Element => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`${selector} is not rendered`);
      return element;
    };
    const init = { bubbles: true, cancelable: true, clientX: 20, clientY: 20 };
    const pointer = (target: Element, type: string) =>
      target.dispatchEvent(new window.PointerEvent(type, { ...init, pointerId: 1, pointerType: 'touch', button: type === 'contextmenu' ? 2 : 0 }));
    const touch = (target: Element, type: 'touchstart' | 'touchend') => target.dispatchEvent(Object.assign(
      new window.Event(type, { bubbles: true, cancelable: true }),
      { touches: type === 'touchstart' ? [{ clientX: 20, clientY: 20 }] : [] },
    ));
    // In small steps, so that state a timer sets renders before the next timer runs.
    const hold = async (ms: number) => {
      for (let passed = 0; passed < ms; passed += 10) await act(async () => { jest.advanceTimersByTime(10); });
    };
    const pressDown = async (target: Element) => {
      await act(async () => {
        pointer(target, 'pointerdown');
        touch(target, 'touchstart');
      });
      await hold(1);
    };
    // Touch events stay on the pressed element; the mouse events land on whatever is under the finger by then.
    const release = async (pressed: Element, under: Element) => {
      await act(async () => {
        pointer(pressed, 'pointerup');
        touch(pressed, 'touchend');
        for (const type of ['mousedown', 'mouseup', 'click']) under.dispatchEvent(new window.MouseEvent(type, { ...init, detail: 1 }));
      });
      await hold(50);
    };
    const visibleActions = () => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);
    const backdrop = '[role="presentation"][data-base-ui-inert]';

    // Chromium adds its own contextmenu to a long press.
    const session = find('[data-row="session"]');
    await pressDown(session);
    await hold(520);
    await act(async () => { pointer(session, 'contextmenu'); });
    await hold(600);
    expect(visibleActions()).toEqual(['Rename session']);
    await release(session, find(backdrop));
    expect(visibleActions()).toEqual(['Rename session']);

    // WebKit sends none, and the finger can lift over the menu itself.
    const worktree = find('[data-row="worktree"]');
    await pressDown(worktree);
    await hold(1120);
    expect(visibleActions()).toEqual(['Archive worktree']);
    await release(worktree, find('[role="menuitem"]'));
    expect(visibleActions()).toEqual(['Archive worktree']);
    expect(activated).toEqual([]);

    const outside = find(backdrop);
    await pressDown(outside);
    await release(outside, outside);
    expect(visibleActions()).toEqual([]);
    expect(activated).toEqual([]);
  });

  test('a session row menu with a pending rename closes and still runs the rename', async () => {
    const pendingRename = { current: true };
    const completed: string[] = [];
    await act(async () => root.render(<SessionRowContextMenu pendingRename={pendingRename} completed={completed} />));
    expect(menuOpen()).toBe(true);

    await blurWindow();
    await act(async () => { jest.advanceTimersByTime(200); });
    expect(menuOpen()).toBe(false);
    expect(completed).toEqual(['rename']);
    expect(document.querySelector('[data-open-key]')?.getAttribute('data-open-key')).toBe('');
  });

  test('an uncontrolled dropdown menu closes', async () => {
    const { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } = menus;
    await act(async () => root.render(
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger asChild><button type="button">More</button></DropdownMenuTrigger>
        <DropdownMenuContent><DropdownMenuItem>Rename</DropdownMenuItem></DropdownMenuContent>
      </DropdownMenu>,
    ));
    expect(menuOpen()).toBe(true);

    await blurWindow();
    expect(menuOpen()).toBe(false);
    expect(document.documentElement.classList.contains('oc-menu-open')).toBe(false);
  });

  test('the title bar stays undraggable until the last open menu closes', async () => {
    const { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } = menus;
    await act(async () => root.render(
      <>
        <DropdownMenu defaultOpen>
          <DropdownMenuTrigger asChild><button type="button">First</button></DropdownMenuTrigger>
          <DropdownMenuContent><DropdownMenuItem>One</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu open>
          <DropdownMenuTrigger asChild><button type="button">Second</button></DropdownMenuTrigger>
          <DropdownMenuContent><DropdownMenuItem>Two</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
      </>,
    ));
    expect(document.documentElement.classList.contains('oc-menu-open')).toBe(true);

    // The second menu is pinned open by its owner, so the class stays.
    await blurWindow();
    expect(document.querySelectorAll('[role="menu"]').length).toBe(1);
    expect(document.documentElement.classList.contains('oc-menu-open')).toBe(true);
  });
});
