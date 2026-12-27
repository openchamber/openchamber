import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { GitLogEntry } from '@/lib/api/types';
import { toast } from '@/components/ui';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useTransientFlag } from '@/hooks/useTransientFlag';
import { useI18n } from '@/lib/i18n';

import { CommitActionsDropdown } from './CommitListPanel';
import { GitDrillHeader } from './GitDrillHeader';
import type { CommitActionsController } from './useCommitActions';

export const CommitDrillHeader: React.FC<{
  hash: string;
  commit: GitLogEntry | null;
  actions: CommitActionsController;
  focusOnMount: boolean;
  onFocused: () => void;
  onBack: () => void;
}> = ({ hash, commit, actions, focusOnMount, onFocused, onBack }) => {
  const { t } = useI18n();
  const [copiedHash, setCopiedHash] = React.useState<string | null>(null);
  const [confirmed, confirmCopied] = useTransientFlag();
  const copied = confirmed && copiedHash === hash;
  const copyHash = async () => {
    const result = await copyTextToClipboard(hash);
    if (result.ok) {
      setCopiedHash(hash);
      confirmCopied();
    } else toast.error(t('gitView.toast.copyFailed'));
  };
  return (
    <GitDrillHeader
      backLabel={t('commitComparison.backToList')}
      onBack={onBack}
      focusOnMount={focusOnMount}
      onFocused={onFocused}
      title={commit?.message ?? hash.slice(0, 8)}
      meta={(
        <>
          {commit ? <><span className="truncate">{commit.author_name}</span><span>·</span></> : null}
          <button
            type="button"
            onClick={() => void copyHash()}
            className="oc-control-focus inline-flex shrink-0 items-center gap-1 rounded-sm font-mono outline-none transition-colors hover:text-foreground"
            title={t('gitView.history.copySha')}
          >
            {hash.slice(0, 8)}
            <Icon name={copied ? 'check' : 'file-copy'} className="size-3" />
          </button>
          <span role="status" className="sr-only">{copied ? t('gitView.toast.commitHashCopied') : ''}</span>
        </>
      )}
      actions={commit ? <CommitActionsDropdown entry={commit} actions={actions} /> : undefined}
    />
  );
};
