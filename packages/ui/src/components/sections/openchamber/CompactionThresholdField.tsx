import React from 'react';
import { flushSync } from 'react-dom';
import {
  SettingsFieldRow,
  SETTINGS_NUMBER_UNIT_CLASS,
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { formatCompactNumber } from '@/lib/numberFormat';
import { cn } from '@/lib/utils';
import { bufferToThreshold, parseThreshold, thresholdToBuffer } from './compactionThreshold';
import { useOfferedValues } from './useOfferedValues';

const BUFFER_STEPS: Array<string | number> = [15, 20, 25, 30, 40, 50, 60, 70, 80, 90].map(thresholdToBuffer);
const DEFAULT_OPTION = 'default';
const OTHER_OPTION = 'other';

const ThresholdInput: React.FC<{
  initial: string;
  label: string;
  inputRef: React.Ref<HTMLInputElement>;
  onSave: (threshold: number) => void;
  onClose: (refocus: boolean) => void;
}> = ({ initial, label, inputRef, onSave, onClose }) => {
  const { t } = useI18n();
  const errorId = React.useId();
  const [opened] = React.useState(initial);
  const [draft, setDraft] = React.useState(opened);
  const [invalid, setInvalid] = React.useState(false);

  const commit = (refocus: boolean) => {
    const threshold = parseThreshold(draft);
    const unchanged = draft.trim() === '' || draft === opened;
    if (!unchanged && threshold === null) {
      setInvalid(true);
      return;
    }
    if (!unchanged && threshold !== null) onSave(threshold);
    onClose(refocus);
  };

  return (
    <>
      <Input
        ref={inputRef}
        autoFocus
        inputSize="compact"
        inputMode="decimal"
        className="w-16 shrink-0 tabular-nums aria-invalid:[--oc-raised-edge:var(--status-error)]"
        aria-label={label}
        aria-invalid={invalid}
        aria-describedby={invalid ? errorId : undefined}
        value={draft}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          setDraft(event.currentTarget.value);
          setInvalid(false);
        }}
        onBlur={() => commit(false)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Enter') commit(true);
          else onClose(true);
        }}
      />
      <span className={SETTINGS_NUMBER_UNIT_CLASS}>%</span>
      {invalid ? (
        <span id={errorId} role="alert" className="typography-meta text-[var(--status-error)]">
          {t('settings.openchamber.defaults.compaction.bufferInvalid')}
        </span>
      ) : null}
    </>
  );
};

export const CompactionThresholdField: React.FC<{
  buffer: string | number | null;
  disabled: boolean;
  onChange: (buffer: string | number | null) => void;
}> = ({ buffer, disabled, onChange }) => {
  const { t } = useI18n();
  const [editRequested, setEditRequested] = React.useState(false);
  const editing = editRequested && !disabled;
  const input = React.useRef<HTMLInputElement>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const threshold = bufferToThreshold(buffer);
  const current = threshold === null ? buffer : thresholdToBuffer(threshold);
  const order = (option: string | number) => bufferToThreshold(option) ?? 100 + Number(option);
  const options = useOfferedValues(BUFFER_STEPS, current).sort((a, b) => order(a) - order(b));

  const percentFormat = new Intl.NumberFormat(getCurrentIntlLocale(), { style: 'percent', maximumFractionDigits: 10 });
  const label = (option: string | number | null) => {
    if (option === null) return t('settings.openchamber.defaults.compaction.bufferDefault');
    const percent = bufferToThreshold(option);
    return percent === null
      ? t('settings.openchamber.defaults.compaction.bufferTokens', { count: formatCompactNumber(Number(option)) })
      : t('settings.openchamber.defaults.compaction.bufferUsed', { percent: percentFormat.format(percent / 100) });
  };
  const title = t('settings.openchamber.defaults.compaction.buffer');
  const save = (next: string | number | null) => {
    if (next !== current) onChange(next);
  };

  return (
    <SettingsFieldRow
      settingsItem="sessions.compaction-buffer"
      label={title}
      info={t('settings.openchamber.defaults.compaction.bufferInfo')}
    >
      {editing ? (
        <ThresholdInput
          initial={threshold === null ? '' : String(threshold)}
          label={title}
          inputRef={input}
          onSave={(next) => save(thresholdToBuffer(next))}
          onClose={(refocus) => {
            if (!refocus) return setEditRequested(false);
            flushSync(() => setEditRequested(false));
            trigger.current?.focus();
          }}
        />
      ) : null}
      <Select
        value={current === null ? DEFAULT_OPTION : String(current)}
        onValueChange={(next) => {
          if (next === OTHER_OPTION) setEditRequested(true);
          else save(options.find((option) => String(option) === next) ?? null);
        }}
        disabled={disabled}
      >
        <SelectTrigger
          ref={trigger}
          className={cn(SETTINGS_SELECT_ROW_TRIGGER_CLASS, editing && 'hidden')}
          aria-label={title}
        >
          <SelectValue>{label(current)}</SelectValue>
        </SelectTrigger>
        <SelectContent className={editing ? 'hidden' : undefined} finalFocus={() => input.current ?? trigger.current}>
          <SelectItem value={DEFAULT_OPTION}>{label(null)}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option} value={String(option)}>{label(option)}</SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={OTHER_OPTION}>{t('settings.openchamber.defaults.compaction.bufferOther')}</SelectItem>
        </SelectContent>
      </Select>
    </SettingsFieldRow>
  );
};
