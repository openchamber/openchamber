import { afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { CustomProviderFormState } from './custom-provider-form';

const dom = new Window({ url: 'http://localhost' });
Object.assign(globalThis, {
  window: dom, document: dom.document, CustomEvent: dom.CustomEvent, navigator: dom.navigator, localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event,
  MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent, KeyboardEvent: dom.KeyboardEvent, MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver, IntersectionObserver: class { observe() {} disconnect() {} }, getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { CustomProviderForm } = await import('./CustomProviderForm');
const { CanonicalProviderPicker } = await import('./CanonicalProviderPicker');

const catalog = [{ id: 'anthropic', name: 'Anthropic' }, { id: 'openrouter', name: 'OpenRouter' }];

const savedProvider: CustomProviderFormState = {
  providerID: 'campus-llm',
  name: 'Campus LLM',
  icon: null,
  logo: null,
  protocol: 'openai-chat',
  baseURL: 'https://llm.example.edu/v1',
  apiKey: '',
  models: [{
    row: 'saved-1',
    id: 'fast',
    name: 'Fast',
    contextWindow: '128000',
    maxOutputTokens: '16384',
    inputCapabilities: ['text', 'image'],
    outputCapabilities: ['text'],
    tools: true,
    capabilitiesKnown: { tools: true, input: true, output: true },
    variants: '',
    savedVariants: {},
    inputPrice: '',
    outputPrice: '',
    cacheReadPrice: '',
    cacheWritePrice: '',
    savedPrices: null,
  }],
  headers: [{ row: 'header-1', key: '', value: '' }],
  tls: { cert: '', key: '', passphrase: '' },
  canonical: '',
};

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

const render = async (element: React.ReactElement) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<I18nProvider>{element}</I18nProvider>));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return container;
};

const buttonByText = (container: HTMLElement, text: string) => {
  const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim().includes(text));
  if (!button) throw new Error(`Missing button: ${text}`);
  return button;
};

test('saved models start collapsed with a one-line summary and open on click', async () => {
  const container = await render(
    <CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit" initialValues={savedProvider} onSubmit={() => {}} />,
  );
  const row = buttonByText(container, 'Fast');
  expect(row.getAttribute('aria-expanded')).toBe('false');
  expect(row.textContent).toContain('128K');
  expect(row.textContent).toContain('image');
  expect(container.querySelector('input[aria-label="Context window"]')).toBeNull();

  await act(async () => row.click());
  expect(row.getAttribute('aria-expanded')).toBe('true');
  expect(container.querySelector<HTMLInputElement>('input[aria-label="Context window"]')?.value).toBe('128000');
});

test('the client certificate stays folded until opened, and opens by itself for a saved one or an error', async () => {
  const certificateInput = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input[aria-label="Certificate file"]');
  const folded = await render(<CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} onSubmit={() => {}} />);
  expect(certificateInput(folded)).toBeNull();
  await act(async () => buttonByText(folded, 'Client certificate').click());
  expect(certificateInput(folded)).not.toBeNull();

  const saved = await render(
    <CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit" onSubmit={() => {}}
      initialValues={{ ...savedProvider, tls: { cert: '/etc/client.pem', key: '/etc/client.key', passphrase: '' } }} />,
  );
  expect(certificateInput(saved)?.value).toBe('/etc/client.pem');

  const broken = await render(
    <CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit" onSubmit={() => {}}
      initialValues={{ ...savedProvider, apiKey: 'sk-test', tls: { cert: '', key: '', passphrase: 'secret' } }} />,
  );
  // A passphrase alone is a saved certificate too, so the section is open; fold it, then let Save open it.
  await act(async () => buttonByText(broken, 'Client certificate').click());
  expect(certificateInput(broken)).toBeNull();
  await act(async () => buttonByText(broken, 'Update provider').click());
  expect(certificateInput(broken)).not.toBeNull();
});

const canonicalTrigger = () => document.querySelector<HTMLElement>('[aria-label="Model defaults from"]');

const openCanonicalPicker = async () => {
  const trigger = canonicalTrigger();
  if (!trigger) throw new Error('Missing canonical provider picker');
  // The menu opens on mousedown.
  await act(async () => {
    const pointerInit: PointerEventInit = { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: 'mouse' };
    const mouseInit: MouseEventInit = { bubbles: true, cancelable: true, button: 0 };
    trigger.dispatchEvent(new window.PointerEvent('pointerdown', pointerInit));
    trigger.dispatchEvent(new window.MouseEvent('mousedown', mouseInit));
    trigger.dispatchEvent(new window.PointerEvent('pointerup', pointerInit));
    trigger.dispatchEvent(new window.MouseEvent('mouseup', mouseInit));
    trigger.dispatchEvent(new window.MouseEvent('click', mouseInit));
  });
  const search = document.querySelector<HTMLInputElement>('input[data-slot="command-input"]');
  if (!search) throw new Error('Missing canonical provider search');
  return search;
};

const pickerItems = () => [...document.querySelectorAll<HTMLElement>('[cmdk-item]')].map((item) => item.textContent?.trim());

const typeSearch = async (search: HTMLInputElement, text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(search, text);
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
});

const chooseCanonical = async (name: string) => {
  await openCanonicalPicker();
  const item = [...document.querySelectorAll<HTMLElement>('[cmdk-item]')].find((candidate) => candidate.textContent?.trim() === name);
  if (!item) throw new Error(`Missing option: ${name}`);
  await act(async () => item.click());
};

test('a saved canonical provider survives a provider list that fails to load', async () => {
  const plans: Array<{ canonical?: string | null }> = [];
  const failed = await render(
    <CustomProviderForm existingProviderIDs={new Set()} catalogProviders="failed" mode="edit" allowExistingAuth
      initialValues={{ ...savedProvider, canonical: 'command-code' }} onSubmit={(plan) => { plans.push(plan.config); }} />,
  );
  expect(canonicalTrigger()?.textContent).toContain('command-code');
  expect(failed.textContent).toContain('The provider list could not be loaded');
  await act(async () => buttonByText(failed, 'Update provider').click());
  expect(plans[0]?.canonical).toBe('command-code');
});

test('the canonical provider lists what OpenCode knows and shows by its name', async () => {
  await render(
    <CustomProviderForm existingProviderIDs={new Set()} catalogProviders={[...catalog, { id: 'typesafe', name: 'TypeSafe' }]} mode="edit" initialValues={{ ...savedProvider, canonical: 'openrouter' }} onSubmit={() => {}} />,
  );
  expect(canonicalTrigger()?.textContent).toContain('OpenRouter');
  await openCanonicalPicker();
  expect(pickerItems()).toEqual(['None', 'Anthropic', 'OpenRouter', 'TypeSafe']);
});

test('picking the shown None keeps an unread canonical provider, while a deliberate None clears it', async () => {
  const saveAfter = async (canonical: string | null, names: string[]) => {
    const plans: Array<{ canonical?: string | null }> = [];
    const container = await render(
      <CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit" allowExistingAuth
        initialValues={{ ...savedProvider, canonical }} onSubmit={(plan) => { plans.push(plan.config); }} />,
    );
    for (const name of names) await chooseCanonical(name);
    await act(async () => buttonByText(container, 'Update provider').click());
    cleanups.pop()?.();
    return plans[0];
  };

  expect(await saveAfter(null, ['None'])).not.toHaveProperty('canonical');
  expect((await saveAfter(null, ['OpenRouter', 'None']))?.canonical).toBeNull();
  expect((await saveAfter('openrouter', ['None']))?.canonical).toBeNull();
});

test('the provider being edited is not offered as its own source', async () => {
  await render(
    <CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit" initialValues={{ ...savedProvider, providerID: 'openrouter', canonical: '' }} onSubmit={() => {}} />,
  );
  await openCanonicalPicker();
  expect(pickerItems()).toEqual(['None', 'Anthropic']);
});

test('a long provider list mounts a bounded window and search reaches a provider near its end', async () => {
  const providers = Array.from({ length: 320 }, (_, index) => ({ id: `p${String(index).padStart(3, '0')}`, name: `Provider ${String(index).padStart(3, '0')}` }));
  const picked: string[] = [];
  await render(<CanonicalProviderPicker value="" providers={providers} loading={false} disabled={false} onSelect={(id) => picked.push(id)} />);
  const search = await openCanonicalPicker();
  expect(pickerItems()).toHaveLength(200);
  expect(pickerItems()[0]).toBe('None');

  await typeSearch(search, 'provider 31');
  expect(pickerItems()).toEqual(Array.from({ length: 10 }, (_, index) => `Provider 31${index}`));
  await act(async () => search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  expect(picked).toEqual(['p310']);

  await openCanonicalPicker();
  await typeSearch(document.querySelector<HTMLInputElement>('input[data-slot="command-input"]')!, 'nothing like this');
  expect(document.querySelector('[data-slot="command-list"]')?.textContent).toContain('No matching providers');
});

test('the form says which source OpenCode uses when a lower config layer sets one', async () => {
  const container = await render(
    <CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit"
      initialValues={{ ...savedProvider, canonical: '', inheritedCanonical: { provider: 'openrouter', path: '/home/me/.config/opencode/opencode.json' } }} onSubmit={() => {}} />,
  );
  expect(container.textContent).toContain('With None, OpenCode still takes model defaults from OpenRouter, set in /home/me/.config/opencode/opencode.json.');
});

test('a rename is sent again until the config is written, and never after that', async () => {
  const [model] = savedProvider.models;
  const renames: Array<Record<string, string | undefined>> = [];
  let configWritten = false;
  const container = await render(
    <CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit" allowExistingAuth
      initialValues={{ ...savedProvider, models: [
        { ...model, id: 'deep', savedID: 'high' },
        { ...model, row: 'new-1', id: 'high' },
      ] }}
      onSubmit={(plan, onConfigWritten) => {
        renames.push(Object.fromEntries(Object.entries(plan.config.models).map(([id, entry]) => [id, entry.renamedFrom])));
        if (configWritten) onConfigWritten(true);
      }} />,
  );
  const save = () => act(async () => buttonByText(container, 'Update provider').click());
  await save();
  configWritten = true;
  await save();
  // The key write failed after the config write, so the form is still open.
  await save();
  expect(renames).toEqual([
    { deep: 'high', high: undefined },
    { deep: 'high', high: undefined },
    { deep: undefined, high: undefined },
  ]);
});

test('a new provider opens its first blank model row for editing', async () => {
  const container = await render(<CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} onSubmit={() => {}} />);
  expect(buttonByText(container, 'New model').getAttribute('aria-expanded')).toBe('true');
});

test('found models are reviewed once and added as collapsed rows next to the saved ones', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => Response.json({
    models: [
      { id: 'fast', name: 'fast' },
      { id: 'vision-pro', name: 'Vision Pro', limit: { context: 200000 } },
      { id: 'tiny', name: 'tiny' },
    ],
    enrichment: { requested: true, available: true },
  }), originalFetch);
  cleanups.push(() => { globalThis.fetch = originalFetch; });

  const container = await render(
    <CustomProviderForm existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit" initialValues={savedProvider} onSubmit={() => {}} />,
  );
  await act(async () => buttonByText(container, 'Find models').click());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  // The saved model reads as already added; the other two start selected.
  expect(container.textContent).toContain('Models found');
  expect(container.textContent).toContain('Already added');
  await act(async () => buttonByText(container, 'Add selected (2)').click());

  expect(container.textContent).not.toContain('Models found');
  const added = buttonByText(container, 'Vision Pro');
  expect(added.getAttribute('aria-expanded')).toBe('false');
  expect(added.textContent).toContain('200K');
  expect(buttonByText(container, 'tiny').getAttribute('aria-expanded')).toBe('false');
});

const scopeTrigger = () => {
  const trigger = document.querySelector<HTMLElement>('[aria-label="Scope"]');
  if (!trigger) throw new Error('Missing scope select');
  return trigger;
};

const openScope = async () => {
  await act(async () => {
    const mouseInit: MouseEventInit = { bubbles: true, cancelable: true, button: 0 };
    scopeTrigger().dispatchEvent(new window.PointerEvent('pointerdown', { ...mouseInit, pointerId: 1, pointerType: 'mouse' }));
    scopeTrigger().dispatchEvent(new window.MouseEvent('mousedown', mouseInit));
  });
  return (name: string) => {
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((candidate) => candidate.textContent?.trim() === name);
    if (!option) throw new Error(`Missing scope: ${name}`);
    return option;
  };
};

test('a new provider is saved globally unless the project is chosen', async () => {
  const scopes: string[] = [];
  const container = await render(
    <CustomProviderForm directory="/work/app" existingProviderIDs={new Set()} catalogProviders={catalog}
      initialValues={{ ...savedProvider, apiKey: 'sk-test' }} onSubmit={(_plan, _written, scope) => { scopes.push(scope); }} />,
  );
  const save = () => act(async () => buttonByText(container, 'Save provider').click());
  await save();
  expect(container.textContent).not.toContain('anyone with access to the project files');

  const choose = async (name: string) => {
    const option = (await openScope())(name);
    await act(async () => {
      option.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'mouse' }));
      option.click();
    });
  };
  await choose('Project · app');
  expect(scopeTrigger().textContent).toContain('Project · app');
  expect(container.textContent).toContain('anyone with access to the project files');
  await save();
  await choose('Global');
  expect(container.textContent).not.toContain('anyone with access to the project files');
  await save();
  expect(scopes).toEqual(['user', 'project', 'user']);
});

test('the project cannot be chosen without one, or on a paired machine', async () => {
  for (const directory of [null, '/nodes/0123456789ab@settings', '/nodes/0123456789ab/work/app']) {
    await render(<CustomProviderForm directory={directory} existingProviderIDs={new Set()} catalogProviders={catalog} onSubmit={() => {}} />);
    const option = await openScope();
    expect(option('Project').hasAttribute('data-disabled')).toBe(true);
    expect(option('Global').hasAttribute('data-disabled')).toBe(false);
    cleanups.pop()?.();
  }
});

test('a listed ID is refused as a duplicate unless this form wrote it, so a retry can go through', async () => {
  const saved: string[] = [];
  const Page = () => {
    const [ids, setIds] = React.useState<ReadonlySet<string>>(new Set());
    return (
      <CustomProviderForm directory="/work/app" existingProviderIDs={ids} catalogProviders={catalog} initialValues={{ ...savedProvider, apiKey: 'sk-test' }}
        onSubmit={(plan, onConfigWritten) => { saved.push(plan.providerID); if (saved.length > 1) onConfigWritten(true); setIds(new Set([plan.providerID])); }} />
    );
  };
  const container = await render(<Page />);
  const save = () => act(async () => buttonByText(container, 'Save provider').click());
  await save();
  await save();
  expect(saved).toEqual(['campus-llm']);
  cleanups.pop()?.();

  saved.push('written');
  const retried = await render(<Page />);
  const retry = () => act(async () => buttonByText(retried, 'Save provider').click());
  await retry();
  await retry();
  expect(saved).toEqual(['campus-llm', 'written', 'campus-llm', 'campus-llm']);
});

test('an unconfirmed save locks the scope and keeps the form as typed', async () => {
  const container = await render(
    <CustomProviderForm directory="/work/app" existingProviderIDs={new Set()} catalogProviders={catalog}
      initialValues={{ ...savedProvider, apiKey: 'sk-test' }} onSubmit={(_plan, onConfigWritten) => { onConfigWritten(false); }} />,
  );
  await act(async () => buttonByText(container, 'Save provider').click());
  expect(scopeTrigger().hasAttribute('data-disabled')).toBe(true);
  expect(container.querySelector<HTMLInputElement>('input[aria-label="Provider ID"]')?.value).toBe('campus-llm');
});

test('Find models asks for the key again only while a withheld saved key is not typed', async () => {
  const note = 'The saved key is not used to find models';
  const edit = (apiKey: string, savedKeyWithheld: boolean) => render(
    <CustomProviderForm directory="/work/app" existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit"
      initialValues={{ ...savedProvider, apiKey }} savedKeyWithheld={savedKeyWithheld} onSubmit={() => {}} />,
  );
  expect((await edit('', true)).textContent).toContain(note);
  expect((await edit('sk-test', true)).textContent).not.toContain(note);
  expect((await edit('', false)).textContent).not.toContain(note);
});

test('the scope locks once the config is written, whatever fails afterwards, and editing never offers it', async () => {
  let configSaved = false;
  const container = await render(
    <CustomProviderForm directory="/work/app" existingProviderIDs={new Set()} catalogProviders={catalog}
      initialValues={{ ...savedProvider, apiKey: 'sk-test' }} onSubmit={(_plan, onConfigWritten) => { if (configSaved) onConfigWritten(true); }} />,
  );
  const save = () => act(async () => buttonByText(container, 'Save provider').click());
  await save();
  expect(scopeTrigger().hasAttribute('data-disabled')).toBe(false);
  configSaved = true;
  await save();
  expect(scopeTrigger().hasAttribute('data-disabled')).toBe(true);
  configSaved = false;
  await save();
  expect(scopeTrigger().hasAttribute('data-disabled')).toBe(true);
  cleanups.pop()?.();

  await render(<CustomProviderForm directory="/work/app" existingProviderIDs={new Set()} catalogProviders={catalog} mode="edit" initialValues={savedProvider} onSubmit={() => {}} />);
  expect(document.querySelector('[aria-label="Scope"]')).toBeNull();
});
