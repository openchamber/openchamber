import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Spinner } from '@/components/ui/spinner';
import { SessionMenuItemHint } from './SessionMenuItemHint';
import { useI18n } from '@/lib/i18n';
import { useSessionAiRenameAction } from './useSessionAiRenameAction';

export function SessionAiRenameMenuItem({ sessionID, directory, open, Item }: {
  sessionID: string;
  directory: string | null | undefined;
  open: boolean;
  Item: React.ElementType;
}) {
  const { t } = useI18n();
  const { pending, disabled, hint, run } = useSessionAiRenameAction(sessionID, directory, open);

  return (
    <SessionMenuItemHint hint={hint}>
      <span className="block">
        <Item
          disabled={disabled}
          onClick={run}
          className="w-full"
        >
          <span className="me-1 inline-flex size-3.5 shrink-0 items-center justify-center">
            {pending ? <Spinner className="size-3.5" /> : <Icon name="ai-generate-2" className="size-[0.8125rem]" />}
          </span>
          {t('sessions.aiRename.action')}
        </Item>
      </span>
    </SessionMenuItemHint>
  );
}
