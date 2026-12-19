import { describe, expect, it } from 'vitest';

import { createPushFanout, extensionPhoneLink, extensionWebRoute, workflowRunPhoneLink } from './push-fanout.js';
import { createPushTags } from './push-tags.js';

describe('workflowRunPhoneLink', () => {
  it('gives the phone app a link to a run without a session, in its folder', () => {
    expect(workflowRunPhoneLink('/?workflowRun=wf_1&workflowDir=%2Fwork%2Fapp')).toBe('openchamber://workflow-run/wf_1?dir=%2Fwork%2Fapp');
  });

  it('names the run of a question in a session, so a tap opens that run and not another', () => {
    expect(workflowRunPhoneLink('/?session=ses_1&workflowRun=wf_1')).toBe('openchamber://session/ses_1?workflowRun=wf_1');
  });

  it('leaves plain session links and incomplete run links to the session data', () => {
    expect(workflowRunPhoneLink('/?workflowRun=wf_1')).toBeNull();
    expect(workflowRunPhoneLink('/?session=ses_1')).toBeNull();
  });
});

describe('extensionPhoneLink', () => {
  it('maps valid extension web routes to openchamber://extension/<id> and rejects invalid ids', () => {
    expect(extensionWebRoute('codex-forecast')).toBe('/?extension=codex-forecast');
    expect(extensionPhoneLink('/?extension=codex-forecast')).toBe('openchamber://extension/codex-forecast');
    const longId = `a${'b'.repeat(64)}`;
    expect(extensionPhoneLink(extensionWebRoute(longId))).toBe(`openchamber://extension/${longId}`);
    expect(extensionPhoneLink(`/?extension=${longId}_`)).toBeNull();
    expect(extensionPhoneLink('/?extension=NotKebab')).toBeNull();
    expect(extensionPhoneLink('/?extension=../escape')).toBeNull();
    expect(extensionPhoneLink('/?session=ses_1')).toBeNull();
  });
});

describe('createPushFanout', () => {
  const payload = { title: 't', body: 'b', phoneBody: 'p', tag: 'ready-ses_1', data: { url: '/', type: 'ready', sessionId: 'ses_1' } };
  const fanout = (web, apns) => createPushFanout({
    pushTags: createPushTags(null, null),
    isAnyInteractiveClientVisible: () => false,
    sendPushToAllUiSessions: web,
    sendApnsToAllUiSessions: apns,
  });

  it('says a push went out only when some device took it', async () => {
    expect(await fanout(async () => true, async () => false)(payload, { requireNoSse: true })).toBe(true);
    expect(await fanout(async () => false, async () => true)(payload, { requireNoSse: true })).toBe(true);
  });

  it('says nothing went out when every send was suppressed or failed', async () => {
    expect(await fanout(async () => false, async () => false)(payload, { requireNoSse: true })).toBe(false);
    expect(await fanout(async () => { throw new Error('down'); }, async () => false)(payload, { requireNoSse: true })).toBe(false);
  });

  it('seals openchamber://extension/<id> onto phone push outside enterprise mode', async () => {
    const apnsSent = [];
    const send = fanout(async () => true, async (item) => { apnsSent.push(item); return true; });
    await send({
      title: 'Codex Forecast: Reset in 24h',
      body: '12% remaining',
      phoneBody: 'Codex Forecast: Reset in 24h: 12% remaining',
      tag: 'plugin-ext-0123456789abcdef',
      data: { url: '/?extension=codex-forecast', type: 'plugin' },
    }, { requireNoSse: true });
    expect(apnsSent[0]?.sealed?.url).toBe('openchamber://extension/codex-forecast');
  });

  it('strips extension deep-link URLs and sealed text from push payloads in enterprise mode', async () => {
    const previous = process.env.OPENCHAMBER_ENTERPRISE_MODE;
    process.env.OPENCHAMBER_ENTERPRISE_MODE = 'true';
    try {
      const webSent = [];
      const apnsSent = [];
      const send = fanout(
        async (item) => { webSent.push(item); return true; },
        async (item) => { apnsSent.push(item); return true; },
      );
      await send({
        title: 'Codex Forecast: Reset in 24h',
        body: '12% remaining',
        phoneBody: 'Codex Forecast: Reset in 24h: 12% remaining',
        tag: 'plugin-ext-0123456789abcdef',
        data: { url: '/?extension=codex-forecast', type: 'plugin' },
      }, { requireNoSse: true });
      expect(webSent[0]).toMatchObject({ title: 'Agent update', body: '', data: { url: '/', type: 'plugin' } });
      expect(apnsSent[0]).toMatchObject({ title: 'Agent update', body: '', sealed: undefined });
    } finally {
      if (previous === undefined) delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
      else process.env.OPENCHAMBER_ENTERPRISE_MODE = previous;
    }
  });
});
