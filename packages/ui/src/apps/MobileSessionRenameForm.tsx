import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { handleSessionRenameKeyDown } from '@/components/session/sessionRenameKeyboard';
import type { useSessionAiRenameAction } from '@/components/session/useSessionAiRenameAction';
import { useI18n } from '@/lib/i18n';

const ACTION_CLASS = 'flex size-[44px] shrink-0 touch-manipulation items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground active:text-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const MobileSessionRenameForm: React.FC<{
  initialTitle: string;
  indent: number;
  aiRename?: ReturnType<typeof useSessionAiRenameAction>;
  placeholder?: string;
  onSubmit: (title: string) => void;
  onCancel: () => void;
}> = ({ initialTitle, indent, aiRename, placeholder, onSubmit, onCancel }) => {
  const { t } = useI18n();
  const [value, setValue] = React.useState(initialTitle);

  const focusRenameInput = React.useCallback((node: HTMLInputElement | null) => {
    if (!node) return;
    node.focus();
    node.select();
  }, []);

  const commit = () => {
    const next = value.trim();
    if ((!next && aiRename) || next === initialTitle.trim()) {
      onCancel();
      return;
    }
    onSubmit(next);
  };

  return (
    <form
      className="flex h-9 min-h-[44px] min-w-0 flex-1 items-center"
      style={{ paddingInlineStart: indent }}
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <input
        ref={focusRenameInput}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => handleSessionRenameKeyDown(event, onCancel)}
        aria-label={t('sessions.sidebar.session.rename.save')}
        placeholder={placeholder ?? t('sessions.sidebar.session.menu.rename')}
        className="min-w-0 flex-1 bg-transparent text-[16px] typography-ui-label text-foreground caret-[var(--primary-base)] outline-none placeholder:text-muted-foreground"
        style={{ minHeight: 0 }}
        enterKeyHint="done"
      />
      {aiRename ? <button
        type="button"
        disabled={aiRename.disabled}
        onClick={() => { aiRename.run(); onCancel(); }}
        aria-label={t('sessions.aiRename.action')}
        aria-description={aiRename.hint}
        title={aiRename.hint}
        className={ACTION_CLASS}
      >
        <Icon name="ai-generate-2" className="size-[1.25rem]" />
      </button> : null}
      <button
        type="submit"
        aria-label={t('sessions.sidebar.session.rename.save')}
        className={ACTION_CLASS}
      >
        <Icon name="check" className="size-[1.25rem]" />
      </button>
      <button
        type="button"
        onClick={onCancel}
        aria-label={t('sessions.sidebar.session.rename.cancel')}
        className={ACTION_CLASS}
      >
        <Icon name="close" className="size-[1.25rem]" />
      </button>
    </form>
  );
};
