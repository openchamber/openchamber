import { expect, spyOn, test } from 'bun:test';
import { findShareLink } from '@/lib/received-pages/link';
import { readShareLinkRegistration, takeShareLink } from './takeShareLink';

test('a combined invitation checks once and never submits the code for an opened or unavailable page', async () => {
  const url = `https://share.test/p/${'A'.repeat(22)}#${'B'.repeat(43)}`;
  const link = findShareLink(`${url}\nPIN: 012345`, ['https://share.test']);
  if (!link) throw new Error('Missing invitation');
  const calls: string[] = [];
  const page = { receivedId: 'rp_1', host: 'share.test', status: 'open', opened: false };
  const request = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const route = input instanceof Request ? input.url : String(input);
    const body = input instanceof Request ? await input.text() : init?.body;
    if (route.endsWith('/open')) {
      calls.push('open');
      expect(JSON.parse(String(body))).toEqual({ pin: '012345' });
      return Response.json({ ...page, opened: true });
    }
    if (route.endsWith('/status')) {
      calls.push('status');
      return Response.json(page);
    }
    calls.push('register');
    expect(JSON.parse(String(body))).toEqual({ url });
    return Response.json({ ...page, status: 'open' });
  });
  try {
    const reference = takeShareLink(link);
    expect(JSON.stringify(reference)).not.toContain('012345');
    expect(JSON.stringify(reference)).not.toContain('#');
    const result = await readShareLinkRegistration(reference);
    expect(result?.page.opened).toBe(true);
    expect(await readShareLinkRegistration(reference)).toBe(result);
    expect(calls.splice(0)).toEqual(['register', 'status', 'open']);
    page.opened = true;
    expect((await readShareLinkRegistration(takeShareLink(link)))?.page.opened).toBe(true);
    expect(calls.splice(0)).toEqual(['register']);
    page.opened = false;
    for (const status of ['cancelled', 'expired', 'locked']) {
      page.status = status;
      expect((await readShareLinkRegistration(takeShareLink(link)))?.page.status).toBe(status);
      expect(calls.splice(0)).toEqual(['register', 'status']);
    }
  } finally {
    request.mockRestore();
  }
});
