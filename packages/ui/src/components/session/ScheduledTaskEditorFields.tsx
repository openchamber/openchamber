import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/lib/i18n';

const CHECK_COMMAND_EXAMPLE = "gh issue list --label bug --state open --json number | jq -e 'length > 0'";

export const FieldLabel: React.FC<{
  htmlFor?: string;
  required?: boolean;
  children: React.ReactNode;
}> = ({ htmlFor, required, children }) => (
  <div className="flex items-center gap-1.5">
    <label htmlFor={htmlFor} className="typography-meta font-medium text-foreground">
      {children}
      {required && <span className="ms-0.5 text-destructive">*</span>}
    </label>
  </div>
);

export const ScheduledTaskCatalogNotice: React.FC<{
  projectRemoved: boolean;
  target: { picked: boolean; load: 'loading' | 'error' | 'ready' } | null;
  chats: { failed: boolean; retry: () => void };
}> = ({ projectRemoved, target, chats }) => {
  const { t } = useI18n();
  const line = (text: string) => <p className="typography-meta text-muted-foreground">{text}</p>;
  if (projectRemoved) return line(t('sessions.scheduledTasks.editor.projectRemoved'));
  if (target && !target.picked) return line(t('sessions.scheduledTasks.editor.targetRequired'));
  if (target && target.load !== 'loading') return line(t('common.unavailable'));
  if (!target && chats.failed) {
    return (
      <div className="flex items-center gap-2 typography-meta text-muted-foreground">
        <span>{t('sessions.scheduledTasks.editor.chatsCatalogFailed')}</span>
        <Button type="button" variant="ghost" size="xs" onClick={chats.retry}>{t('sessions.scheduledTasks.editor.targetRetry')}</Button>
      </div>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 typography-meta text-muted-foreground">
      <Spinner className="h-3.5 w-3.5" />{t('common.loading')}
    </span>
  );
};

export const ScheduledTaskCheckField: React.FC<{
  value: string;
  onChange: (value: string) => void;
}> = ({ value, onChange }) => {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-1">
      <FieldLabel htmlFor="sched-check">{t('sessions.scheduledTasks.editor.check.label')}</FieldLabel>
      <Textarea
        id="sched-check"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={2}
        maxLength={4000}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={CHECK_COMMAND_EXAMPLE}
        className="typography-meta min-h-[52px] max-h-[160px] resize-none overflow-y-auto font-mono"
      />
      <p className="typography-meta text-muted-foreground">{t('sessions.scheduledTasks.editor.check.hint')}</p>
    </div>
  );
};
