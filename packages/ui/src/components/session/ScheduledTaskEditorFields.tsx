import * as React from 'react';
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
