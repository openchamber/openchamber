import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

describe('draft project picker request', () => {
  let dom: Window;

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
  });

  afterEach(() => {
    dom.close();
  });

  test('the heading name opens the owner picker once per tap and shows whether it is open', async () => {
    const { createRoot } = await import('react-dom/client');
    const { DraftProjectName } = await import('../../../DraftProjectName');
    const { requestDraftProjectPicker } = await import('../draftProjectPickerRequest');
    const { useDraftProjectPickerOwner } = await import('@/hooks/useDraftProjectPickerOwner');

    const opened: number[] = [];
    let closePicker = () => {};
    const Owner = ({ owner }: { owner: boolean }) => {
      const [open, setOpen] = React.useState(false);
      closePicker = () => setOpen(false);
      useDraftProjectPickerOwner(owner, open, () => {
        opened.push(opened.length + 1);
        setOpen(true);
      });
      return null;
    };
    const Screen = ({ owner, mounted = true }: { owner: boolean; mounted?: boolean }) => (
      <>
        {mounted ? <Owner owner={owner} /> : null}
        <DraftProjectName label="acme" trailingText="?" onOpenPicker={requestDraftProjectPicker} />
      </>
    );
    const container = document.createElement('div');
    const root = createRoot(container);
    const expanded = () => container.querySelector('button')?.getAttribute('aria-expanded');

    await act(async () => root.render(<Screen owner />));
    expect(opened).toEqual([]);
    expect(container.querySelector('button')?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(expanded()).toBe('false');

    await act(async () => container.querySelector('button')?.click());
    expect(opened).toEqual([1]);
    expect(expanded()).toBe('true');

    await act(async () => container.querySelector('button')?.click());
    expect(opened).toEqual([1, 2]);

    await act(async () => closePicker());
    expect(expanded()).toBe('false');

    await act(async () => root.render(<Screen owner={false} />));
    await act(async () => container.querySelector('button')?.click());
    expect(opened).toEqual([1, 2]);
    expect(expanded()).toBe('false');

    await act(async () => root.render(<Screen owner />));
    await act(async () => container.querySelector('button')?.click());
    expect(expanded()).toBe('true');
    await act(async () => root.render(<Screen owner mounted={false} />));
    expect(expanded()).toBe('false');
    await act(async () => container.querySelector('button')?.click());
    expect(opened).toEqual([1, 2, 3]);

    await act(async () => root.unmount());
  });

  test('the desktop heading opens the picker from the project name, not an earlier word that matches it', async () => {
    const { createRoot } = await import('react-dom/client');
    const { renderDraftTitle } = await import('../../input/ComposerDraftTitle');

    const container = document.createElement('div');
    const root = createRoot(container);

    await act(async () => root.render(<h1>{renderDraftTitle('What will this lead take on in {project}?', 'lead', () => {})}</h1>));
    expect(container.textContent).toBe('What will this lead take on in lead?');
    expect(container.querySelector('h1')?.firstChild?.textContent).toBe('What will this lead take on in ');
    expect(container.querySelector('button')?.textContent).toBe('lead');

    await act(async () => root.unmount());
  });

  test('the heading name stays plain text where there is no picker', async () => {
    const { createRoot } = await import('react-dom/client');
    const { DraftProjectName } = await import('../../../DraftProjectName');

    const container = document.createElement('div');
    const root = createRoot(container);

    await act(async () => root.render(<DraftProjectName label="acme" trailingText="?" />));
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toBe('acme?');

    await act(async () => root.unmount());
  });
});
