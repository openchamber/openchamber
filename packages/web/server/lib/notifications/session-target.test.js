import { describe, expect, it } from 'vitest';

import { buildQuestionDeepLinkUrl, workflowRunOfQuestion } from './session-target.js';

describe('buildQuestionDeepLinkUrl', () => {
  it('opens a panel-started run in its session, and a run without a session in its folder', () => {
    expect(buildQuestionDeepLinkUrl('ses_1', 'workflow:panel:wf_a:ask-1', '/repo')).toBe('/?session=ses_1&workflowRun=wf_a');
    expect(buildQuestionDeepLinkUrl(undefined, 'workflow:panel:wf_b:ask-1', '/work/app')).toBe('/?workflowRun=wf_b&workflowDir=%2Fwork%2Fapp');
    expect(buildQuestionDeepLinkUrl(undefined, 'form_1', '/repo')).toBe('/');
  });

  it('names the run of a question only when the question has no session', () => {
    expect(workflowRunOfQuestion(undefined, 'workflow:panel:wf_b:ask-1')).toBe('wf_b');
    expect(workflowRunOfQuestion('ses_1', 'workflow:panel:wf_b:ask-1')).toBeUndefined();
  });
});
