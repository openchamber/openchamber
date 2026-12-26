import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import '@/stores/useDirectoryStore';
import type { DesktopHost } from '@/lib/desktopHosts';

test('shows machine status and enrollment errors, and only requests SSH installation when selected', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const node = {
    id: 'node-test',
    name: 'Workshop',
    serverId: 'server-test',
    source: 'pairing',
    routes: [{ kind: 'direct', label: '192.168.1.20:3002', url: 'http://192.168.1.20:3002' }],
    auto: false,
    addedAt: '2026-01-01T00:00:00Z',
    lastSeenAt: null,
    last: { version: '2.0.0', platform: 'linux', capabilities: [] },
    reach: 'online',
    route: 'direct',
    error: null,
    slots: { total: 4, busy: 1, free: 3 },
    projects: [{ directory: '/test', name: 'Tools', identity: 'example.com/team/tools', defaultBranch: 'main', worktrees: [] }],
    checkedAt: null,
  };
  const offlineNode = { ...node, id: 'node-offline', name: 'Lab', reach: 'refused', error: 'The hub token expired', errorCode: 'node_refused' };
  let additions = 0;
  let canLoadMachines = true;
  let autoIncludesLocal = false;
  let nodeIcon = 'server';
  let remoteIcon = 'server';
  let markSettingSaved = () => {};
  const settingSaved = { promise: new Promise<void>((resolve) => { markSettingSaved = resolve; }) };
  const sshRequests: unknown[] = [];
  const fetchSettings = async (input: string, init?: RequestInit) => {
    const path = new URL(input, browser.location.href).pathname;
    if (path === '/api/config/settings') {
      if (init?.method === 'PUT' && typeof init.body === 'string') {
        autoIncludesLocal = JSON.parse(init.body).autoIncludesLocal ?? autoIncludesLocal;
        nodeIcon = JSON.parse(init.body).nodeIcon ?? nodeIcon;
        markSettingSaved();
      }
      return Response.json({ autoIncludesLocal, nodeIcon });
    }
    if (path === '/api/openchamber/nodes/node-test' && init?.method === 'PATCH' && typeof init.body === 'string') {
      remoteIcon = JSON.parse(init.body).icon;
      return Response.json({ ok: true });
    }
    if (path === '/api/openchamber/node/status') return Response.json({ slots: { total: 4, busy: 1, free: 3 } });
    if (path === '/api/openchamber/nodes' && init?.method === 'POST') {
      if (additions >= 3 && typeof init.body === 'string') {
        sshRequests.push(JSON.parse(init.body));
        if (sshRequests.length === 1) return Response.json({ error: 'sh: custom-openchamber: not found', code: 'openchamber_missing' }, { status: 502 });
        return Response.json({ error: 'ssh: Permission denied', code: 'ssh_failed' }, { status: 502 });
      }
      expect(init.body).toBe(JSON.stringify({ method: 'pairing', link: 'workshop-link' }));
      additions += 1;
      if (additions === 3) return Response.json({ node, updated: false }, { status: 201 });
      if (additions === 2) return Response.json({ error: 'The server sent a new error', code: 'future_code' }, { status: 400 });
      return Response.json({ error: 'The other computer did not answer', code: 'node_unreachable' }, { status: 503 });
    }
    if (path === '/api/openchamber/nodes/node-offline/retry') {
      return Response.json({ error: 'There is no such machine', code: 'node_not_found' }, { status: 404 });
    }
    if (path === '/api/openchamber/nodes') {
      return canLoadMachines
        ? Response.json({ nodes: additions >= 3 ? [{ ...node, icon: remoteIcon }, offlineNode] : [] })
        : Response.json({ error: 'Unexpected server failure', code: 'nodes_failed' }, { status: 500 });
    }
    return Response.json({}, { status: 404 });
  };
  const globals = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Element: browser.Element,
    Node: browser.Node,
    Event: browser.Event,
    CustomEvent: browser.CustomEvent,
    FormData: browser.FormData,
    localStorage: browser.localStorage,
    MutationObserver: browser.MutationObserver,
    ResizeObserver: browser.ResizeObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: fetchSettings,
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { toast } = await import('@/components/ui');
  const { I18nProvider } = await import('@/lib/i18n');
  const React = await import('react');
  const { MachinesSection, ThisComputerSection } = await import('./MachinesSection');
  (await import('@/stores/useEnterprisePolicyStore')).useEnterprisePolicyStore.setState({ status: 'known', remoteMachines: true });
  const MachinesPage = () => {
    const [adding, setAdding] = React.useState(false);
    return <><MachinesSection onAdd={() => setAdding(true)} canAdd webAdding={adding} onWebAddingDone={() => setAdding(false)} /><ThisComputerSection /></>;
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const click = async (label: string) => {
    const button = [...document.querySelectorAll<HTMLElement>('button, [role="button"][aria-pressed] .typography-settings-field-label')].find((item) => item.textContent?.trim() === label);
    if (!button) throw new Error(`Missing button: ${label}`);
    await act(async () => button.click());
  };
  const dialog = () => document.querySelector('[role="dialog"]');
  const dialogStatus = () => dialog()?.querySelector('[role="status"]');
  try {
    await act(async () => root.render(<I18nProvider><MachinesPage /></I18nProvider>));
    expect(host.textContent).toContain('No machines yet.');
    const localLimit = () => host.querySelector<HTMLInputElement>('input[aria-label="Agents at once"]');
    const localOptIn = host.querySelector<HTMLElement>('[role="checkbox"][aria-label="Send work here when it has room"]');
    if (!localOptIn) throw new Error('Missing auto machine selection checkbox');
    // The opt-in shows checked and disabled until its settings read answers.
    const deadline = performance.now() + 2_000;
    while (localOptIn.hasAttribute('aria-disabled') && performance.now() < deadline) {
      await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)); });
    }
    expect(localOptIn.getAttribute('aria-checked')).toBe('false');
    expect(localLimit()?.value).toBe('4');
    await act(async () => {
      localOptIn.click();
      await settingSaved.promise;
    });
    expect(localLimit()?.value).toBe('4');

    await click('Add machine');
    const link = document.querySelector<HTMLTextAreaElement>('textarea[name="link"]');
    if (!link) throw new Error('Missing pairing link field');
    link.value = 'workshop-link';
    await click('Add');
    expect(dialogStatus()?.textContent).toContain("Couldn't reach the machine.");
    expect(dialogStatus()?.textContent).not.toContain('The other computer did not answer');
    await click('Add');
    expect(dialogStatus()?.textContent).toBe('The server sent a new error');
    await click('Add');
    expect(host.textContent).toContain('Workshop');
    expect(host.textContent).toContain('On your network · 2.0.0');
    expect(host.textContent).toContain('Lab revoked this connection');
    expect(host.querySelector('[title="example.com/team/tools"]')).not.toBeNull();

    await click('Add machine');
    const fields = () => [...(dialog()?.querySelectorAll<HTMLInputElement>('input[name], textarea[name]') ?? [])]
      .filter((field) => !field.closest('[hidden], [inert]')).map((field) => field.name);
    expect(fields()).toEqual(['link']);
    await click('Address');
    expect(fields()).toEqual(['url', 'password']);
    const password = dialog()!.querySelector<HTMLInputElement>('input[name="password"]')!;
    password.value = 'draft';
    await act(async () => dialog()!.querySelector<HTMLButtonElement>('[aria-label="Show password"]')!.click());
    expect(password.type).toBe('text');
    await click('SSH');
    await click('Address');
    expect(password.type).toBe('password');
    expect(password.value).toBe('draft');
    await click('SSH');
    expect(fields().slice(0, 2)).toEqual(['destination', 'port']);
    expect(fields()).not.toContain('url');
    expect(fields()).not.toContain('link');
    const destination = dialog()?.querySelector<HTMLInputElement>('input[name="destination"]');
    const install = dialog()?.querySelector<HTMLElement>('[role="checkbox"][aria-label="Install OpenChamber there if needed"]');
    const installHint = browser.document.querySelector('[role="dialog"] button[aria-label="More information"]');
    if (!destination || !install || !installHint) throw new Error('Missing SSH options');
    await act(async () => installHint.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    expect(install.getAttribute('aria-checked')).toBe('false');
    destination.value = 'user@workshop';
    const command = dialog()?.querySelector<HTMLInputElement>('input[name="command"]');
    if (!command) throw new Error('Missing SSH command field');
    command.value = 'custom-openchamber';
    await click('Add');
    expect(sshRequests).toEqual([{ method: 'ssh', destination: 'user@workshop', port: 3000, command: 'custom-openchamber' }]);
    expect(dialogStatus()?.textContent).toContain("Couldn't find the OpenChamber command");
    expect(dialogStatus()?.querySelector('.text-muted-foreground')?.textContent).toBe('sh: custom-openchamber: not found');

    await act(async () => install.click());
    await click('SSH');
    expect(install.getAttribute('aria-checked')).toBe('true');
    expect(command.disabled).toBe(true);
    await click('Add');
    expect(sshRequests[1]).toEqual({ method: 'ssh', destination: 'user@workshop', port: 3000, install: true });
    expect(dialogStatus()?.textContent).toContain('The SSH command failed.');
    expect(dialogStatus()?.querySelector('.text-muted-foreground')?.textContent).toBe('ssh: Permission denied');

    await click('Cancel');
    const changeIcon = async (selector: string, name: string) => {
      const trigger = host.querySelector<HTMLButtonElement>(selector);
      if (!trigger) throw new Error(`Missing picker for ${name}`);
      await act(async () => trigger.click());
      expect(document.querySelectorAll('[role="dialog"] button[aria-pressed]')).toHaveLength(15);
      const choice = document.querySelector<HTMLButtonElement>(`[role="dialog"] button[aria-label="${name}"]`);
      if (!choice) throw new Error(`Missing icon: ${name}`);
      await act(async () => choice.click());
      const until = performance.now() + 2000;
      while (trigger.disabled && performance.now() < until) {
        await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)); });
      }
      expect(trigger.getAttribute('aria-label')).toBe(`Machine icon: ${name}`);
    };
    await changeIcon('[data-settings-item="machines.icon"]', 'Laptop');
    await changeIcon('button[aria-label="Machine icon: Server"]', 'Globe');
    expect([nodeIcon, remoteIcon]).toEqual(['laptop', 'globe']);
    const actions = host.querySelector<HTMLButtonElement>('button[aria-label="Actions for Lab"]');
    if (!actions) throw new Error('Missing machine actions');
    await act(async () => actions.click());
    const retry = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === 'Retry');
    if (!retry) throw new Error('Missing retry action');
    await act(async () => retry.click());
    const retryToast = toast.getToasts().at(-1);
    if (!retryToast || !('title' in retryToast)) throw new Error('Missing retry error toast');
    toast.dismiss(retryToast.id);
    expect(retryToast.title).toBe('This machine is no longer listed. Add it again if you still need it.');

    canLoadMachines = false;
    await act(async () => root.render(<I18nProvider><div key="load-failure"><MachinesPage /></div></I18nProvider>));
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Couldn't complete the machine request. Try again.");
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

test('shows a saved window and its hub half as one row and removes both without reopening Settings', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const linked = {
    id: 'node-linked', linked: true, name: 'Workshop', serverId: 'server-a', source: 'desktop',
    routes: [{ kind: 'direct', label: 'workshop.example', url: 'https://workshop.example' }], auto: true,
    addedAt: '2026-01-01T00:00:00Z', lastSeenAt: null, last: null, reach: 'online', route: 'direct', error: null,
    slots: { total: 4, busy: 1, free: 3 }, projects: null, checkedAt: null,
  };
  const old = { ...linked, id: 'node-old', linked: false, name: 'Old box', routes: [], reach: 'needs_update', route: null };
  const build = { ...linked, id: 'node-build', name: 'Build', routes: [{ kind: 'ssh', label: 'SSH', url: null }], reach: 'unreachable', route: null, error: 'Connect this machine over SSH', errorCode: 'ssh_not_connected' };
  let hubOff = false;
  let machines = [linked, old, build];
  let storedHosts = [
    { id: 'host-workshop', label: 'Workshop', url: 'https://workshop.example/', nodeId: 'node-linked' },
    { id: 'host-old', label: 'Old box', url: 'http://192.168.1.9:3000/', nodeId: 'node-old' },
  ];
  Object.assign(browser, {
    __OPENCHAMBER_DESKTOP__: { invoke: async () => ({ hosts: storedHosts, defaultHostId: 'local' }) },
  });
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator, HTMLElement: browser.HTMLElement, Element: browser.Element,
    Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent, localStorage: browser.localStorage,
    MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string, init?: RequestInit) => {
      const pathname = new URL(input, browser.location.href).pathname;
      if (pathname === '/api/openchamber/nodes/node-linked' && init?.method === 'DELETE') {
        machines = machines.filter(({ id }) => id !== linked.id);
        storedHosts = storedHosts.filter(({ nodeId }) => nodeId !== linked.id);
        return Response.json({ removed: true, revoked: true });
      }
      if (pathname === '/api/openchamber/nodes/node-linked' && init?.method === 'PATCH') {
        machines = machines.map((machine) => machine.id === linked.id ? { ...machine, auto: false } : machine);
        return Response.json({ ok: true });
      }
      if (pathname === '/api/openchamber/enterprise-policy' && hubOff) return Response.json({ enterpriseMode: true, source: 'environment', organization: null, policyError: null, remoteMachines: false });
      if (pathname !== '/api/openchamber/nodes') return Response.json({}, { status: 404 });
      if (hubOff) return Response.json({ error: 'Other machines are turned off', code: 'enterprise_mode' }, { status: 403 });
      return Response.json({ nodes: machines });
    },
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { useEnterprisePolicyStore } = await import('@/stores/useEnterprisePolicyStore');
  useEnterprisePolicyStore.setState({ status: 'known', remoteMachines: true });
  const { MachinesSection } = await import('./MachinesSection');
  const { desktopHostsGet } = await import('@/lib/desktopHosts');
  const React = await import('react');
  const switched: string[] = [];
  const Settings = () => {
    const [hosts, setHosts] = React.useState<DesktopHost[]>([]);
    const refresh = React.useCallback(async () => setHosts((await desktopHostsGet()).hosts), []);
    React.useEffect(() => { void refresh(); }, [refresh]);
    const windows = {
      hosts,
      loading: false,
      refresh,
      connectAccountMachine: async () => 'unreachable' as const,
      controlsFor: (host: DesktopHost) => ({
        label: host.label, address: host.url, status: { reach: 'online' as const, text: 'Connected' }, isDefault: false, isCurrent: false,
        switchTo: () => switched.push(host.id), openWindow: () => undefined, setDefault: () => undefined, edit: () => undefined, remove: refresh,
      }),
    };
    return <MachinesSection windows={windows} onAdd={() => undefined} canAdd webAdding={false} onWebAddingDone={() => undefined} />;
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const rowTitles = () => [...host.querySelectorAll('span.typography-ui-label')].map((item) => item.textContent);
  const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]')];
  const openActions = async (name: string) => {
    const actions = host.querySelector<HTMLButtonElement>(`button[aria-label="Actions for ${name}"]`);
    if (!actions) throw new Error(`Missing actions for ${name}`);
    await act(async () => actions.click());
    return menuItems();
  };
  try {
    await act(async () => root.render(<I18nProvider><Settings /></I18nProvider>));
    expect(rowTitles()).toEqual(['Workshop', 'Old box', 'Build']);
    expect(host.textContent).toContain('Update Old box to see its sessions here.');
    expect(host.textContent).toContain('Connect it over SSH to see its sessions here.');
    expect(host.textContent).not.toContain("Couldn't reach the machine");
    const items = await openActions('Workshop');
    const inclusion = items.find((item) => item.textContent?.startsWith('Send work here when it has room'));
    if (!inclusion) throw new Error('Missing auto machine selection control');
    expect(items.some((item) => item.textContent === 'Agents at once…')).toBe(true);
    await act(async () => inclusion.click());
    const updatedItems = menuItems();
    expect(updatedItems.find((item) => item.textContent?.startsWith('Send work here when it has room'))?.getAttribute('aria-checked')).toBe('false');
    expect(updatedItems.some((item) => item.textContent === 'Agents at once…')).toBe(true);
    const switchItem = updatedItems.find((item) => item.textContent === 'Switch this window to it');
    if (!switchItem) throw new Error('Missing switch action');
    await act(async () => switchItem.click());
    expect(switched).toEqual(['host-workshop']);

    const slotsItem = (await openActions('Workshop')).find((item) => item.textContent === 'Agents at once…');
    if (!slotsItem) throw new Error('Missing session limit action');
    await act(async () => slotsItem.click());
    const slotsDialog = document.querySelector('[role="dialog"]');
    expect(slotsDialog?.textContent).toContain('How many sessions can work on Workshop at the same time');
    expect(slotsDialog?.querySelector<HTMLInputElement>('input[aria-label="Agents at once"]')?.value).toBe('4');
    const cancelSlots = [...(slotsDialog?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Cancel');
    if (!cancelSlots) throw new Error('Missing cancel action');
    await act(async () => cancelSlots.click());

    const removeItem = (await openActions('Workshop')).find((item) => item.textContent === 'Remove');
    if (!removeItem) throw new Error('Missing remove action');
    await act(async () => removeItem.click());
    const confirm = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');
    if (!confirm) throw new Error('Missing remove confirmation');
    await act(async () => confirm.click());
    expect(rowTitles()).toEqual(['Old box', 'Build']);

    await act(async () => root.render(<I18nProvider><span /></I18nProvider>));
    // The policy turning other machines off covers this computer's own windows
    // on them too: the section names the policy instead of listing saved windows.
    hubOff = true;
    useEnterprisePolicyStore.setState({ status: 'known', remoteMachines: false });
    await act(async () => root.render(<I18nProvider><Settings /></I18nProvider>));
    expect(rowTitles()).toEqual([]);
    expect(host.textContent).toContain("Your organization's policy turns off other machines on this computer.");
    expect(host.querySelector('button[aria-label="Actions for Old box"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

test('opens an account machine in this window and reconnects its saved window from the same row', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const studio = {
    id: 'node-a', linked: true, name: 'Studio', serverId: 'srv-a', source: 'account',
    routes: [{ kind: 'relay', label: 'relay', url: null }], auto: true,
    addedAt: '2026-01-01T00:00:00Z', lastSeenAt: null, last: null, reach: 'online', route: 'relay', error: null,
    slots: null, projects: null, checkedAt: null,
  };
  const accountMachine = (id: string, serverId: string, name: string) => ({
    source: 'account', id, instanceId: `instance-${id}`, serverId, name, surface: 'desktop', platform: null, version: null,
    online: true, lastSeenAt: null, relay: 'connected', current: false, routeCheck: 'verified',
    routes: [{ kind: 'relay', relayUrl: 'wss://relay.example/ws', serverId, hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' }, sig: null }],
  });
  const account = {
    id: 'acc-1', email: 'me@example.com', firstName: null, lastName: null, hasAvatar: false, managedBy: null,
    siteUrl: 'https://openchamber.example', signedInAt: 1, checkedAt: 1, owner: true,
  };
  const grants: unknown[] = [];
  const linkedHere: string[] = [];
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator, HTMLElement: browser.HTMLElement, Element: browser.Element,
    Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent, localStorage: browser.localStorage,
    MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string, init?: RequestInit) => {
      const path = new URL(input, browser.location.href).pathname;
      if (path === '/api/openchamber/nodes') return Response.json({ nodes: [studio] });
      if (path === '/api/openchamber/nodes/account-machines') {
        return Response.json({ machines: [{ deviceId: 'dev-b', instanceId: 'instance-dev-b', serverId: 'srv-b', name: 'Lab', surface: 'desktop', online: true, nodeId: null, state: 'offline', error: null }] });
      }
      if (path === '/api/openchamber/nodes/account-machines/srv-b/connect') linkedHere.push('srv-b');
      if (path === '/api/openchamber-account/accounts/acc-1/machines') {
        return Response.json({ machines: [accountMachine('dev-a', 'srv-a', 'Studio'), accountMachine('dev-b', 'srv-b', 'Lab')] });
      }
      if (path === '/api/openchamber-account/accounts/acc-1/connect-grant' && typeof init?.body === 'string') {
        grants.push(JSON.parse(init.body));
        return Response.json({ status: 'ok', grant: `oc_grant_test_${grants.length}`, expiresIn: 60, proof: { deviceId: 'this-device', nonce: 'A'.repeat(22), at: 1, sig: 'A'.repeat(86) } });
      }
      return Response.json({}, { status: 404 });
    },
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { useEnterprisePolicyStore } = await import('@/stores/useEnterprisePolicyStore');
  useEnterprisePolicyStore.setState({ status: 'known', remoteMachines: true });
  const { useOpenChamberAccountStore } = await import('@/stores/useOpenChamberAccountStore');
  useOpenChamberAccountStore.setState({ status: { available: true, apiHost: 'api.example', production: true, accounts: [account], signIn: null, reachable: true, machine: null } });
  const { MachinesSection } = await import('./MachinesSection');
  const connected: string[] = [];
  const redeemedGrants: string[] = [];
  const switched: string[] = [];
  const windowsWith = (hosts: DesktopHost[]) => ({
    hosts,
    loading: false,
    refresh: async () => undefined,
    connectAccountMachine: async (machine: { id: string }, { grant }: { grant: string }) => {
      connected.push(machine.id);
      redeemedGrants.push(grant);
      return machine.id === 'dev-a' ? 'connected' as const : 'machine_not_enrolled' as const;
    },
    controlsFor: (host: DesktopHost) => ({
      label: host.label, address: host.url, status: { reach: 'refused' as const, text: 'Authentication failed' }, isDefault: false, isCurrent: false,
      switchTo: () => switched.push(host.id), openWindow: () => undefined, setDefault: () => undefined, edit: () => undefined, remove: async () => undefined,
    }),
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const rowTitles = () => [...host.querySelectorAll('span.typography-ui-label')].map((item) => item.textContent);
  const menuItems = async (name: string) => {
    const actions = host.querySelector<HTMLButtonElement>(`button[aria-label="Actions for ${name}"]`);
    if (!actions) throw new Error(`Missing actions for ${name}`);
    await act(async () => actions.click());
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  };
  const switchHere = async (name: string) => {
    const item = (await menuItems(name)).find((entry) => entry.textContent === 'Switch this window to it');
    if (!item) throw new Error(`Missing switch action for ${name}`);
    await act(async () => item.click());
  };
  const render = (hosts: DesktopHost[] | null) => act(async () => root.render(
    <I18nProvider><MachinesSection windows={hosts ? windowsWith(hosts) : undefined} onAdd={() => undefined} canAdd webAdding={false} onWebAddingDone={() => undefined} /></I18nProvider>,
  ));
  try {
    await render([]);
    expect(rowTitles()).toEqual(['Studio', 'Lab']);

    await switchHere('Studio');
    expect(grants[0]).toEqual({ instanceId: 'instance-dev-a', machineDeviceId: 'dev-a' });
    expect(connected).toEqual(['dev-a']);

    await switchHere('Lab');
    expect(connected).toEqual(['dev-a', 'dev-b']);
    expect(host.textContent).toContain("Lab hasn't set up sync for your account yet.");

    await render([{ id: 'host-studio', label: 'Studio', url: 'relay://srv-a', nodeId: 'node-a' }]);
    expect(rowTitles()).toEqual(['Studio', 'Lab']);
    const studioItems = (await menuItems('Studio')).filter((entry) => entry.textContent === 'Switch this window to it');
    expect(studioItems).toHaveLength(1);
    await act(async () => studioItems[0]!.click());
    expect(switched).toEqual(['host-studio']);
    expect(connected).toEqual(['dev-a', 'dev-b']);

    const reconnect = (await menuItems('Studio')).find((entry) => entry.textContent === 'Reconnect through your account');
    expect(reconnect).toBeDefined();
    await act(async () => reconnect?.click());
    expect(grants).toHaveLength(3);
    expect(grants[2]).toEqual({ instanceId: 'instance-dev-a', machineDeviceId: 'dev-a' });
    expect(connected).toEqual(['dev-a', 'dev-b', 'dev-a']);
    expect(redeemedGrants).toEqual(['oc_grant_test_1', 'oc_grant_test_2', 'oc_grant_test_3']);
    expect(switched).toEqual(['host-studio']);

    // Saved in this app while its window is on another computer's server: one row, and that server can still connect to it.
    await render([{ id: 'host-lab', label: 'Lab', url: 'https://lab.example/', nodeId: 'node-elsewhere', serverId: 'srv-b' }]);
    expect(rowTitles()).toEqual(['Studio', 'Lab']);
    const connect = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Connect');
    await act(async () => connect?.click());
    expect(linkedHere).toEqual(['srv-b']);

    await render(null);
    const webItems = (await menuItems('Studio')).map((entry) => entry.textContent);
    expect(webItems).not.toContain('Switch this window to it');
    expect(webItems).not.toContain('Reconnect through your account');
    const labItems = (await menuItems('Lab')).map((entry) => entry.textContent);
    expect(labItems).toContain('Remove from your account…');
    expect(labItems.filter((text) => text === 'Switch this window to it')).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
