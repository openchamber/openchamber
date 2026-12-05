import { z } from 'zod';

import type { BrowserStepProblem } from '@/lib/account/browserLogin';

export const PROBLEM_KEYS = {
  removed: 'sessionAuth.account.browser.problem.removed',
  refused: 'sessionAuth.account.browser.problem.refused',
  expired: 'sessionAuth.account.browser.problem.expired',
  cancelled: 'sessionAuth.account.browser.problem.cancelled',
  lost: 'sessionAuth.account.browser.problem.lost',
  needs_setup: 'sessionAuth.account.browser.problem.needsSetup',
  not_ready: 'sessionAuth.account.browser.problem.notReady',
  unknown: 'sessionAuth.account.error.unavailable',
  denied: 'sessionAuth.account.browser.problem.denied',
  enrolment_expired: 'sessionAuth.account.browser.problem.enrolmentExpired',
  enrolment_failed: 'sessionAuth.account.browser.problem.enrolmentFailed',
} as const satisfies Record<BrowserStepProblem, string>;

const accountLoginStatusSchema = z.object({
  available: z.boolean().catch(false),
  ended: z.string().optional().catch(undefined),
}).catch({ available: false, ended: undefined });

type AccountLoginStatus = { available: boolean; browserRemoved: boolean };

export const parseAccountLoginStatus = (value: { available?: boolean; ended?: string } | undefined): AccountLoginStatus => {
  const parsed = accountLoginStatusSchema.parse(value);
  return { available: parsed.available, browserRemoved: parsed.ended === 'browser_removed' };
};
