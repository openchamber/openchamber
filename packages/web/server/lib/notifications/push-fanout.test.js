import { describe, expect, it } from 'vitest';

import { workflowRunPhoneLink } from './push-fanout.js';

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
