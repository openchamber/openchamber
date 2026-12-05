import { describe, expect, it } from 'vitest';

import { createPushFanout, workflowRunPhoneLink } from './push-fanout.js';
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
});
