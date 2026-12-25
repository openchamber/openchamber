import React from 'react';

import { Button, ButtonFeedback } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import { useGitStore } from '@/stores/useGitStore';

type GitRepositoryUnreadableStateProps = {
  directory: string;
  message: string;
};

export const GitRepositoryUnreadableState: React.FC<GitRepositoryUnreadableStateProps> = ({ directory, message }) => {
  const { t } = useI18n();
  const { git } = useRuntimeAPIs();
  const recheckRepository = useGitStore((state) => state.recheckRepository);
  const [retrying, setRetrying] = React.useState(false);

  const retry = async () => {
    setRetrying(true);
    try {
      await recheckRepository(directory, git);
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="flex h-full flex-col items-center justify-center px-4 text-center">
      <Icon name="git-branch" className="mb-3 size-6 text-muted-foreground" />
      <p className="typography-ui-label font-semibold text-foreground">
        {t('gitView.empty.repositoryUnreadable')}
      </p>
      <p className="typography-meta mt-1 text-muted-foreground">
        {t('gitView.empty.repositoryUnreadableDescription')}
      </p>
      <ScrollableOverlay
        outerClassName="mt-3 max-h-40 w-full max-w-md rounded-lg oc-tile-inset"
        className="select-text p-3 text-start font-mono typography-micro text-foreground whitespace-pre-wrap break-words"
        disableHorizontal
      >
        {message}
      </ScrollableOverlay>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-3"
        onClick={() => void retry()}
        disabled={retrying}
        aria-busy={retrying}
      >
        <ButtonFeedback state={retrying ? 'pending' : null}>
          <Icon name="refresh" className="size-4" />
          {t('gitView.empty.repositoryUnreadableRetry')}
        </ButtonFeedback>
      </Button>
    </div>
  );
};
