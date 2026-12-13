import React, { act } from 'react';
import { Window } from 'happy-dom';
import { expect, spyOn, test } from 'bun:test';
import type { FileManager } from '@/lib/api/files-api';

const REVEAL_LABEL = /Finder|Explorer|file manager/i;
const COPY_PATH_LABEL = /^Copy path$/;
const SOURCE_BOARD_LABEL = /^Issues and PRs$/;

type ProjectMenuOptions = { onOpenFolder?: () => void; fileManager?: FileManager; isRepo?: boolean; onOpenSourceBoard?: () => void; sortDisabled?: boolean };

const ProjectItem = ({ onOpenFolder, fileManager, isRepo = false, onOpenSourceBoard, sortDisabled, SortableProjectItem }: ProjectMenuOptions & { SortableProjectItem: typeof import('./sortableItems').SortableProjectItem }) => {
  const [openMenuKey, setOpenMenuKey] = React.useState<string | null>(null);
  return (
    <SortableProjectItem
      id="project-1"
      disabled={sortDisabled}
      projectLabel="repo"
      projectDescription="/repo"
      projectDirectory="/repo"
      isCollapsed={false}
      isRepo={isRepo}
      hideDirectoryControls={false}
      mobileVariant={false}
      alwaysShowActions
      onToggle={() => undefined}
      onNewSession={() => undefined}
      onOpenSourceBoard={onOpenSourceBoard}
      onOpenFolder={onOpenFolder}
      fileManager={fileManager}
      onRenameStart={() => undefined}
      onClose={() => undefined}
      openSidebarMenuKey={openMenuKey}
      setOpenSidebarMenuKey={setOpenMenuKey}
    />
  );
};

const renderOpenProjectMenu = async (options: ProjectMenuOptions = {}) => {
  const win = new Window({ url: 'http://localhost' });
  const values = { window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, requestAnimationFrame: win.requestAnimationFrame.bind(win), cancelAnimationFrame: win.cancelAnimationFrame.bind(win), ResizeObserver: win.ResizeObserver, MutationObserver: win.MutationObserver, Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement, Event: win.Event, CustomEvent: win.CustomEvent, MouseEvent: win.MouseEvent, PointerEvent: win.PointerEvent, KeyboardEvent: win.KeyboardEvent, getComputedStyle: win.getComputedStyle.bind(win), IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, value });
  const fetchStub = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input), win.location.href);
    if (url.pathname === '/api/fs/home') return Response.json({ home: '/home/test', chatsRoot: '/home/test/chats' });
    if (url.pathname === '/api/config/settings') return Response.json({});
    return new Response(null, { status: 404 });
  });
  const copied: string[] = [];
  Object.defineProperty(win.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => { copied.push(text); } },
  });
  // These modules read the DOM when they load, so they come after the globals.
  const { createRoot } = await import('react-dom/client');
  const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
  const { I18nProvider } = await import('@/lib/i18n');
  const { SortableProjectItem } = await import('./sortableItems');
  const { SortableSidebarSection } = await import('./SortableSidebarSection');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(
    <ThemeSystemProvider>
      <I18nProvider>
        <ProjectItem {...options} SortableProjectItem={SortableProjectItem} />
        {options.sortDisabled !== undefined ? (
          <SortableSidebarSection sectionId="pinned" rowKey="pinned" disabled={options.sortDisabled} label="Pinned section">
            <span data-sort-section="">Pinned</span>
          </SortableSidebarSection>
        ) : null}
      </I18nProvider>
    </ThemeSystemProvider>,
  ));
  const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Project menu"]');
  await act(async () => { trigger?.click(); });
  const menuItem = (label: RegExp) => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find((item) => label.test(item.textContent?.trim() ?? '')) ?? null;
  const revealItem = () => menuItem(REVEAL_LABEL);
  const copyPathItem = () => menuItem(COPY_PATH_LABEL);
  const sourceBoardItem = () => menuItem(SOURCE_BOARD_LABEL);
  const newSessionButton = () => container.querySelector('[aria-label="New draft session"]');
  const cleanup = async () => {
    await act(async () => root.unmount());
    fetchStub.mockRestore();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    await win.happyDOM.close();
  };
  return { container, revealItem, copyPathItem, sourceBoardItem, newSessionButton, copied, cleanup };
};

for (const sortDisabled of [true, false]) {
  test(`project and section sort handles only expose a button when enabled (disabled: ${sortDisabled})`, async () => {
    const { container, cleanup } = await renderOpenProjectMenu({ sortDisabled });
    try {
      const project = container.querySelector('[data-row-drag]')?.parentElement;
      const section = container.querySelector('[data-sort-section]')?.parentElement;
      if (!project || !section) throw new Error('Missing project or section sort handle');
      for (const handle of [project, section]) {
        expect(handle.tabIndex).toBe(sortDisabled ? -1 : 0);
        expect(handle.getAttribute('role')).toBe(sortDisabled ? null : 'button');
        expect(handle.getAttribute('aria-roledescription')).toBe(sortDisabled ? null : 'sortable');
      }
    } finally {
      await cleanup();
    }
  });
}

const fileManagers = [
  ['finder', 'Reveal in Finder'],
  ['explorer', 'Show in Explorer'],
  ['other', 'Show in file manager'],
] as const;

for (const [fileManager, label] of fileManagers) {
  test(`the project menu names the runtime file manager: ${fileManager}`, async () => {
    let opened = 0;
    const menu = await renderOpenProjectMenu({ fileManager, onOpenFolder: () => { opened += 1; } });
    try {
      const item = menu.revealItem();
      expect(item?.textContent?.trim()).toBe(label);
      await act(async () => item?.click());
      expect(opened).toBe(1);
    } finally {
      await menu.cleanup();
    }
  });
}

test('a project that cannot be dragged still offers its buttons', async () => {
  const menu = await renderOpenProjectMenu({ isRepo: true, sortDisabled: true });
  try {
    expect(menu.newSessionButton()?.matches('[aria-disabled="true"] *')).toBe(false);
  } finally {
    await menu.cleanup();
  }
});

test('the project menu has no reveal entry without a reveal action', async () => {
  const menu = await renderOpenProjectMenu();
  try {
    expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0);
    expect(menu.revealItem()).toBeNull();
  } finally {
    await menu.cleanup();
  }
});

test('the project menu copies the project path', async () => {
  const menu = await renderOpenProjectMenu();
  try {
    const item = menu.copyPathItem();
    expect(item).not.toBeNull();
    await act(async () => {
      item?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(menu.copied).toEqual(['/repo']);
  } finally {
    await menu.cleanup();
  }
});

test('a git project menu opens the issues and PRs board', async () => {
  let opened = 0;
  const menu = await renderOpenProjectMenu({ isRepo: true, onOpenSourceBoard: () => { opened += 1; } });
  try {
    const item = menu.sourceBoardItem();
    expect(item).not.toBeNull();
    await act(async () => item?.click());
    expect(opened).toBe(1);
  } finally {
    await menu.cleanup();
  }
});

test('the project menu has no issues and PRs entry without the board or a repository', async () => {
  for (const options of [{ isRepo: true }, { isRepo: false, onOpenSourceBoard: () => undefined }]) {
    const menu = await renderOpenProjectMenu(options);
    try {
      expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0);
      expect(menu.sourceBoardItem()).toBeNull();
    } finally {
      await menu.cleanup();
    }
  }
});
