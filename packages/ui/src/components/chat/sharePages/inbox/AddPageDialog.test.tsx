import { expect, test } from 'bun:test';
import React, { act } from 'react';

import { installDom } from '@/components/chat/engine/native/testing/dom';

const base = 'https://relay.example';
const page = (receivedId: string, opened = false) => ({ receivedId, host: 'relay.example', status: 'open', opened });

for (const outcome of ['success', 'policy refusal', 'wrong PIN']) {
  test(`the next invitation survives a late PIN response: ${outcome}`, async () => {
    let respond!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { respond = resolve; });
    let registrations = 0;
    let checking = false;
    const dom = installDom(async (input) => {
      const path = new URL(input instanceof Request ? input.url : String(input), base).pathname;
      if (path.endsWith('/received-pages')) return Response.json(page(String(++registrations)));
      if (path.endsWith('/received-pages/1/open')) {
        checking = true;
        return pending;
      }
      if (path.endsWith('/received-pages/2/open')) return Response.json(page('2', true));
      return Response.json([]);
    });
    const { createRoot } = await import('react-dom/client');
    const { I18nProvider } = await import('@/lib/i18n');
    const { AddPageDialog } = await import('./AddPageDialog');
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    const opened: string[] = [];
    const render = (open: boolean) => root.render(
      <I18nProvider>
        <AddPageDialog open={open} onOpenChange={render} bases={[base]} onOpen={(route) => {
          if (route.kind === 'received') opened.push(route.receivedId);
        }} />
      </I18nProvider>,
    );
    const fill = async (value: string) => {
      const input = document.querySelector<HTMLInputElement>('[data-component="add-shared-page"] input')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    const invite = async (id: string) => {
      await act(async () => render(true));
      await fill(`${base}/p/${id.repeat(22)}#${'k'.repeat(43)}`);
      expect(document.querySelector('input[autocomplete="one-time-code"]')).toBeTruthy();
    };
    try {
      await invite('a');
      await fill('123456');
      expect(checking).toBe(true);
      await act(async () => document.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!.click());
      await invite('b');
      await fill('12');
      await act(async () => {
        respond(outcome === 'policy refusal'
          ? Response.json({ error: 'Sharing disabled', code: 'enterprise_mode' }, { status: 403 })
          : Response.json({ ...page('1', outcome === 'success'), pinRejected: outcome === 'wrong PIN' }));
      });
      expect(opened).toEqual([]);
      expect(document.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')?.value).toBe('12');
      await fill('123456');
      expect(opened).toEqual(['2']);
    } finally {
      await act(async () => root.unmount());
      await dom.restore();
    }
  });
}
