import { GitNetworkOperationRequestError } from '@/lib/api/types';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import type { getMutationBlockingReasons } from '@/sync/session-worktree-contract';

type Translate = (key: I18nKey, params?: I18nParams) => string;

export const gitRequestErrorMessage = (error: Error, t: Translate): string => (
  error instanceof GitNetworkOperationRequestError && error.code === 'REMOTE_URL_USERINFO'
    ? t('gitView.toast.remoteUrlUserinfo')
    : error.message
);

export const formatGitMutationBlockingReason = (reason: ReturnType<typeof getMutationBlockingReasons>[number]): string => {
  if (reason.reason === 'attention') return `${reason.attentionReason} in progress`;
  if (reason.reason === 'missing') return 'worktree is missing';
  return 'worktree is invalid';
};
