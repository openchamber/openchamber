import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, test } from 'bun:test';
import type { GitAPI, GitManagedSshIntent, GitManagedSshResult, RuntimeAPIs } from '@/lib/api/types';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { I18nProvider } from '@/lib/i18n';
import { ManagedSshCredentials } from './ManagedSshCredentials';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SettingsCheckboxRow } from '@/components/sections/shared/SettingsSection';

const inventory: GitManagedSshResult = { status: 'available',
  credentials: [{ credentialId: 'ocgit:v1:ssh:a2V5X29uZQ', label: 'SSH', fingerprint: `SHA256:${'a'.repeat(43)}`, capability: { status: 'ready' } }],
};
const candidate = { candidateId: 'ssh_candidate_one', label: 'id_ed25519', fingerprint: `SHA256:${'b'.repeat(43)}`,
  capability: { status: 'ready' as const } };
const discovery: GitManagedSshResult = { status: 'discovered', candidates: [candidate], truncated: false };
const importedCredential = { credentialId: 'ocgit:v1:ssh:aW1wb3J0ZWQ', label: 'SSH', fingerprint: candidate.fingerprint,
  capability: { status: 'ready' as const } };
const cleanups: Array<() => void> = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });

const descendants = (node: React.ReactNode): React.ReactElement<{ children?: React.ReactNode }>[] => {
  if (Array.isArray(node)) return node.flatMap(descendants);
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return [];
  return [node, ...descendants(node.props.children)];
};

const isButtonLabelled = (label: string) => (node: React.ReactElement<{ children?: React.ReactNode }>) =>
  node.type === Button && descendants(node).some((part) => part.props.children === label);

const mount = async (initialSelection = '') => {
  class TestWindow extends EventTarget {
    HTMLIFrameElement = class {};
    __OPENCHAMBER_API_BASE_URL__ = 'https://runtime-a.example.com';
  }
  const runtimeWindow = new TestWindow();
  const document = Object.assign(new EventTarget(), { nodeType: 9, defaultView: runtimeWindow, activeElement: null, documentElement: { lang: '' } });
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', nodeName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
  Object.defineProperty(container, 'ownerDocument', { value: document });
  const globals: Array<[string, PropertyDescriptor]> = [
    ['window', { value: runtimeWindow, configurable: true }], ['document', { value: document, configurable: true }],
    ['IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true }],
  ];
  const previous = globals.map(([key]) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  for (const [key, descriptor] of globals) Object.defineProperty(globalThis, key, descriptor);
  // SAFETY: The probe renders null; the container implements React root setup and event members.
  const root = createRoot(container as Element);
  const calls: GitManagedSshIntent[] = [];
  let pending: { resolve: (result: GitManagedSshResult) => void; reject: (error: Error) => void } | undefined;
  const managedSshCredentials: NonNullable<GitAPI['managedSshCredentials']> = async (intent) => {
    calls.push(intent);
    return new Promise((resolve, reject) => { pending = { resolve, reject }; });
  };
  const unused = (): never => { throw new Error('Unexpected API access'); };
  // Only the inventory API is reachable in this probe. Any provider access fails the test.
  const git = new Proxy({ managedSshCredentials }, { get: (target, key) => key === 'managedSshCredentials' ? target.managedSshCredentials : unused });
  // SAFETY: Every other Git method is a throwing function supplied by the proxy above.
  const gitApi = git as GitAPI;
  const apis: RuntimeAPIs = {
    runtime: { platform: 'web', isVSCode: false, isDesktop: false }, git: gitApi,
    get sourceControl() { return unused(); }, get terminal() { return unused(); }, get files() { return unused(); },
    get settings() { return unused(); }, get notifications() { return unused(); },
  };
  let view: React.ReactNode;
  let selected = '';
  // Run the real component hooks, retaining its element tree without mounting platform UI controls.
  const Probe = () => {
    const [value, onChange] = React.useState(initialSelection);
    selected = value;
    view = ManagedSshCredentials({ selection: { value, onChange } });
    return null;
  };
  await act(async () => { root.render(<RuntimeAPIContext.Provider value={apis}><I18nProvider><Probe /></I18nProvider></RuntimeAPIContext.Provider>); });
  let mounted = true;
  const unmount = () => { if (mounted) { act(() => root.unmount()); mounted = false; } };
  cleanups.push(() => {
    unmount();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  return {
    calls, unmount,
    get selected() { return selected; },
    get passphrase() {
      const field = descendants(view).find((node) => node.type === Input);
      if (!React.isValidElement<{ type: string; value: string; onChange: (event: { target: { value: string } }) => void }>(field)) throw new Error('Missing passphrase');
      return field.props;
    },
    get picker() {
      const picker = descendants(view).find((node) => node.type === Select);
      if (!React.isValidElement<{ disabled?: boolean; onValueChange: (value: string) => void }>(picker)) throw new Error('Missing picker');
      return picker.props;
    },
    get confirmation() {
      const checkbox = descendants(view).find((node) => node.type === SettingsCheckboxRow);
      if (!React.isValidElement<{ checked: boolean; onChange: (checked: boolean) => void }>(checkbox)) throw new Error('Missing confirmation');
      return checkbox.props;
    },
    button: (label: string) => {
      const button = descendants(view).find(isButtonLabelled(label));
      if (!React.isValidElement<{ disabled?: boolean; 'aria-busy'?: boolean; onClick: () => void }>(button)) throw new Error('Missing button');
      return button.props;
    },
    click: async (label: string) => {
      const button = descendants(view).find(isButtonLabelled(label));
      if (!React.isValidElement<{ disabled?: boolean; onClick: () => void }>(button) || button.props.disabled) throw new Error('Button unavailable');
      await act(async () => { button.props.onClick(); });
    },
    resolve: async (result: GitManagedSshResult = inventory) => {
      if (!pending) throw new Error('No pending inventory request');
      await act(async () => { pending?.resolve(result); });
    },
    reject: async () => {
      if (!pending) throw new Error('No pending inventory request');
      await act(async () => { pending?.reject(new Error('offline')); });
    },
    switchRuntime: () => act(() => {
      runtimeWindow.dispatchEvent(new Event('openchamber:runtime-endpoint-will-change'));
      runtimeWindow.__OPENCHAMBER_API_BASE_URL__ = 'https://runtime-b.example.com';
    }),
  };
};

describe('managed SSH inventory UI lifecycle', () => {
  test('sends the transient passphrase for discovery and import, and clears it on success or runtime switch', async () => {
    const fixture = await mount();
    await fixture.resolve();
    expect(fixture.passphrase.type).toBe('password');
    act(() => fixture.passphrase.onChange({ target: { value: 'first secret' } }));
    await fixture.click('Find keys in ~/.ssh');
    expect(fixture.calls.at(-1)).toEqual({ operation: 'discover', passphrase: 'first secret' });
    expect(fixture.button('Find keys in ~/.ssh')['aria-busy']).toBe(true);
    await fixture.resolve(discovery);
    act(() => fixture.confirmation.onChange(true));
    act(() => fixture.passphrase.onChange({ target: { value: 'correct secret' } }));
    expect(() => fixture.button('Add key')).toThrow();
    await fixture.click('Find keys in ~/.ssh');
    await fixture.resolve(discovery);
    expect(fixture.confirmation.checked).toBe(false);
    act(() => fixture.confirmation.onChange(true));
    await fixture.click('Add key');
    expect(fixture.calls.at(-1)).toEqual({ operation: 'import', candidateId: candidate.candidateId,
      expectedFingerprint: candidate.fingerprint, confirmed: true, passphrase: 'correct secret' });
    await fixture.resolve({ status: 'imported', credentials: [importedCredential], selectedCredential: importedCredential });
    expect(fixture.passphrase.value).toBe('');
    expect(() => fixture.button('Add key')).toThrow();
    act(() => fixture.passphrase.onChange({ target: { value: 'another secret' } }));
    await fixture.click('Find keys in ~/.ssh');
    fixture.switchRuntime();
    expect(fixture.button('Find keys in ~/.ssh')['aria-busy']).toBe(false);
    expect(fixture.passphrase.value).toBe('');
  });

  test('mount reads the saved keys and import requires explicit confirmation of the discovered fingerprint', async () => {
    const fixture = await mount();
    // The saved keys are read as the editor opens; the host's ~/.ssh is not.
    expect(fixture.calls).toEqual([{ operation: 'inventory' }]);
    expect(fixture.picker.disabled).toBe(true);
    await fixture.resolve();
    expect(fixture.picker.disabled).toBe(false);
    expect(fixture.selected).toBe('');
    act(() => fixture.picker.onValueChange?.('ocgit:v1:ssh:a2V5X29uZQ'));
    expect(fixture.selected).toBe('ocgit:v1:ssh:a2V5X29uZQ');
    await fixture.click('Find keys in ~/.ssh');
    await fixture.resolve(discovery);
    expect(fixture.calls).toEqual([{ operation: 'inventory' }, { operation: 'discover' }]);
    expect(fixture.button('Add key').disabled).toBe(true);
    expect(fixture.confirmation.checked).toBe(false);
    act(() => fixture.confirmation.onChange(true));
    expect(fixture.button('Add key').disabled).toBe(false);
    await fixture.click('Add key');
    expect(fixture.calls[2]).toEqual({ operation: 'import', candidateId: candidate.candidateId,
      expectedFingerprint: candidate.fingerprint, confirmed: true });
    await fixture.resolve({ status: 'imported', credentials: [...inventory.credentials, importedCredential],
      selectedCredential: importedCredential });
    expect(fixture.selected).toBe(importedCredential.credentialId);
  });

  test('mount keeps an identity\'s saved key until the runtime switches', async () => {
    const fixture = await mount('ocgit:v1:ssh:a2V5X29uZQ');
    expect(fixture.selected).toBe('ocgit:v1:ssh:a2V5X29uZQ');
    await fixture.resolve();
    expect(fixture.selected).toBe('ocgit:v1:ssh:a2V5X29uZQ');
    fixture.switchRuntime();
    expect(fixture.selected).toBe('');
  });

  test('runtime switching clears selection and rejects a late response without automatic reload', async () => {
    const fixture = await mount();
    await fixture.resolve();
    act(() => fixture.picker.onValueChange?.('ocgit:v1:ssh:a2V5X29uZQ'));
    fixture.switchRuntime();
    expect(fixture.selected).toBe('');
    expect(fixture.picker.disabled).toBe(true);
    expect(fixture.calls).toHaveLength(1);
    await fixture.click('Show keys');
    fixture.switchRuntime();
    await fixture.resolve();
    expect(fixture.picker.disabled).toBe(true);
    expect(fixture.calls).toHaveLength(2);
  });

  test('read failure disables retained data and can be retried; unmount discards late reads', async () => {
    const fixture = await mount();
    await fixture.reject();
    expect(fixture.picker.disabled).toBe(true);
    await fixture.click('Show keys');
    await fixture.resolve();
    expect(fixture.picker.disabled).toBe(false);
    expect(() => fixture.button('Show keys')).toThrow();
    fixture.switchRuntime();
    await fixture.click('Show keys');
    fixture.unmount();
    await fixture.resolve();
    expect(fixture.calls).toHaveLength(3);
  });

  test('a rejected import keeps discovery explicit and allows a fresh discovery retry', async () => {
    const fixture = await mount();
    await fixture.resolve();
    await fixture.click('Find keys in ~/.ssh');
    await fixture.resolve(discovery);
    act(() => fixture.confirmation.onChange(true));
    await fixture.click('Add key');
    await fixture.resolve({ status: 'rejected', reason: 'candidate-changed' });
    expect(fixture.selected).toBe('');
    await fixture.click('Find keys in ~/.ssh');
    expect(fixture.calls).toEqual([
      { operation: 'inventory' },
      { operation: 'discover' },
      { operation: 'import', candidateId: candidate.candidateId, expectedFingerprint: candidate.fingerprint, confirmed: true },
      { operation: 'discover' },
    ]);
  });
});
