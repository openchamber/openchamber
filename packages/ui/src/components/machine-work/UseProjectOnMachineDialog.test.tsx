import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import '@/stores/useDirectoryStore';

const machineId = '0123456789ab';
const directory = '/projects/test';
const identity = 'example.invalid/owner/test';
const remote = '/home/me/test';

for (const mode of ['copy', 'existing', 'keep', 'insecure'] as const) {
  test(`uses the reviewed files for ${mode} on a machine`, async () => {
    const existing = mode === 'existing' || mode === 'keep';
    const selected = new Window({ url: 'http://localhost/' });
    const writes: Array<{ method: string; path: string; body: unknown }> = [];
    const globals = {
      window: selected,
      document: selected.document,
      navigator: selected.navigator,
      HTMLElement: selected.HTMLElement,
      Element: selected.Element,
      Node: selected.Node,
      Event: selected.Event,
      CustomEvent: selected.CustomEvent,
      MutationObserver: selected.MutationObserver,
      ResizeObserver: selected.ResizeObserver,
      getComputedStyle: selected.getComputedStyle.bind(selected),
      requestAnimationFrame: selected.requestAnimationFrame.bind(selected),
      cancelAnimationFrame: selected.cancelAnimationFrame.bind(selected),
      localStorage: selected.localStorage,
      IS_REACT_ACT_ENVIRONMENT: true,
      fetch: async (input: string, init?: RequestInit) => {
        const { pathname } = new URL(input, selected.location.href);
        if (pathname.endsWith('/match')) return Response.json({ identity, checkouts: existing ? [{ directory: remote, name: 'test' }] : [], routeIsSecure: mode !== 'insecure', kept: false });
        if (pathname.endsWith('/carry-candidates')) return Response.json({ files: [{ path: '.env', size: 4, suggested: true }], truncated: false });
        if (init?.method === 'PUT' || init?.method === 'POST') {
          writes.push({ method: init.method, path: pathname, body: JSON.parse(String(init.body)) });
          if (pathname.endsWith('/satellite')) return Response.json({ satellite: [{ identity, files: ['.env'], keptFiles: ['.env'], state: 'ready', directory: remote, fetchedAt: new Date().toISOString(), error: null }] });
          if (pathname.endsWith('/send')) return Response.json({ identity, key: `/nodes/${machineId}${remote}`, directory: remote, cloned: !existing, written: mode === 'copy' ? 1 : 0, kept: existing ? ['.env'] : [] });
        }
        return Response.json({}, { status: 404 });
      },
    };
    const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, globals);
    const { createRoot } = await import('react-dom/client');
    const { I18nProvider } = await import('@/lib/i18n');
    const { useEnterprisePolicyStore } = await import('@/stores/useEnterprisePolicyStore');
    const { parseNodeMarks, useNodesStore } = await import('@/lib/locations/nodes-store');
    const { UseProjectOnMachineDialog } = await import('./UseProjectOnMachineDialog');
    const nodes = useNodesStore.getState();
    const policy = useEnterprisePolicyStore.getState();
    useNodesStore.getState().applyMarks(parseNodeMarks([{ id: machineId, name: 'Workshop', state: 'complete', reach: 'online' }]) ?? []);
    useEnterprisePolicyStore.setState({ remoteMachineFiles: true });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const button = (name: string) => [...document.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === name);
    try {
      await act(async () => root.render(<I18nProvider><UseProjectOnMachineDialog directory={directory} label="test" onClose={() => undefined} /></I18nProvider>));
      await act(async () => button('Workshop')?.click());
      const toggle = document.querySelector<HTMLButtonElement>('[role="switch"]');
      const files = document.querySelector('[role="checkbox"][aria-label=".env"]');
      expect(toggle?.getAttribute('aria-checked')).toBe('false');
      expect(files?.getAttribute('aria-checked')).toBe(mode === 'copy' ? 'true' : 'false');
      if (existing) {
        expect(document.body.textContent).toContain('Workshop already has this project.');
        const control = document.querySelector<HTMLInputElement>('[role="checkbox"][aria-label=".env"] + input');
        await act(async () => control?.click());
        expect(files?.getAttribute('aria-checked')).toBe('true');
      }
      if (mode === 'keep') {
        const control = document.querySelector<HTMLInputElement>('[role="switch"] + input');
        await act(async () => control?.click());
        expect(toggle?.getAttribute('aria-checked')).toBe('true');
      }
      if (mode === 'insecure') {
        expect(document.body.textContent).toContain('Files go only over HTTPS, SSH or the relay. Workshop is reached over plain HTTP right now.');
      }
      await act(async () => button('Use on Workshop')?.click());
      expect(writes).toEqual(mode === 'keep'
        ? [{ method: 'PUT', path: `/api/openchamber/nodes/${machineId}/satellite`, body: { directory, files: ['.env'] } }]
        : [{ method: 'POST', path: `/api/openchamber/nodes/${machineId}/projects/send`, body: { directory, files: mode === 'insecure' ? [] : ['.env'], target: existing ? { kind: 'existing', directory: remote } : { kind: 'clone' } } }]);
      expect(document.body.textContent).toContain('Ready on Workshop');
      if (existing) expect(document.body.textContent).toContain('Kept the file already on Workshop: .env');
    } finally {
      await act(async () => root.unmount());
      useNodesStore.setState(nodes);
      useEnterprisePolicyStore.setState(policy);
      await selected.happyDOM.close();
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });
}
