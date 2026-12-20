import React, { act } from 'react';
import { afterAll, expect, test } from 'bun:test';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { ServerCapability } from './server-capabilities';
import type { ServerCapabilitySource } from './useServerCapability';

const dom = installDom();
const listeners = new Set<() => void>();
let support: boolean | undefined;
let revision = 0;
let learns = 0;
const source: ServerCapabilitySource = {
  subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
  revision: () => revision,
  read: () => support,
  learn: () => { learns += 1; },
};

const { createRoot } = await import('react-dom/client');
const { useServerCapabilityFrom } = await import('./useServerCapability');
const { CONVERSATION_ONLY_REWIND_CAPABILITY } = await import('./server-capabilities');
afterAll(() => dom.restore());

const publish = async () => act(async () => { for (const listener of listeners) listener(); });

function Probe({ capability }: { capability: ServerCapability }) {
  const value = useServerCapabilityFrom(source, capability, '/project');
  return <div data-value={value === undefined ? 'unknown' : String(value)} />;
}

test('same-runtime capability invalidation retries an unknown read and publishes true-to-false transitions', async () => {
  support = undefined;
  revision = 0;
  learns = 0;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Probe capability={CONVERSATION_ONLY_REWIND_CAPABILITY} />));
    expect(host.firstElementChild?.getAttribute('data-value')).toBe('unknown');
    expect(learns).toBe(1);

    revision += 1;
    await publish();
    expect(learns).toBe(2);

    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(learns).toBe(3);

    support = true;
    await publish();
    expect(host.firstElementChild?.getAttribute('data-value')).toBe('true');

    support = undefined;
    revision += 1;
    await publish();
    expect(host.firstElementChild?.getAttribute('data-value')).toBe('unknown');
    expect(learns).toBe(4);

    support = false;
    await publish();
    expect(host.firstElementChild?.getAttribute('data-value')).toBe('false');
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
