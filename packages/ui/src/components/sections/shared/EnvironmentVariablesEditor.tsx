import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from '@/components/icon/Icon';
import { SETTINGS_HELPER_CLASS, SETTINGS_ICON_BUTTON_CLASS } from '@/components/sections/shared/SettingsSection';
import { Spinner } from '@/components/ui/spinner';
import { ENVIRONMENT_VARIABLE_NAME_PATTERN } from '@/lib/environmentApi';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { formatCount } from '@/lib/i18n/intl';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { cn } from '@/lib/utils';

const EDITOR_TEXT = {
  variable: {
    empty: 'settings.environment.editor.empty',
    nameAria: 'settings.environment.editor.nameAria',
    valueAria: 'settings.environment.editor.valueAria',
  },
  secret: {
    empty: 'settings.environment.secrets.empty',
    nameAria: 'settings.environment.secrets.nameAria',
    valueAria: 'settings.environment.secrets.valueAria',
  },
} as const satisfies Record<string, Record<string, I18nKey>>;

const EDITOR_LIMITS = {
  variable: { name: 256, value: 32_000 },
  secret: { name: 64, value: 16_000 },
} as const satisfies Record<keyof typeof EDITOR_TEXT, { name: number; value: number }>;

type EnvironmentVariablesEditorProps = {
  names: string[] | null;
  disabled?: boolean;
  kind?: keyof typeof EDITOR_TEXT;
  valueEntryNote?: string;
  valueEntryPending?: boolean;
  onSet: (name: string, value: string, entry: 'add' | 'replace') => Promise<boolean>;
  onRemove: (name: string) => Promise<boolean>;
};

export const EnvironmentVariablesEditor: React.FC<EnvironmentVariablesEditorProps> = ({
  names,
  disabled = false,
  kind = 'variable',
  valueEntryNote,
  valueEntryPending = false,
  onSet,
  onRemove,
}) => {
  const { t } = useI18n();
  const text = EDITOR_TEXT[kind];
  const limits = EDITOR_LIMITS[kind];
  const valuesClosed = valueEntryPending || Boolean(valueEntryNote);
  const [newName, setNewName] = React.useState('');
  const [newValue, setNewValue] = React.useState('');
  const [replacing, setReplacing] = React.useState<string | null>(null);
  const [replacementValue, setReplacementValue] = React.useState('');
  const [busyWith, setBusyWith] = React.useState<{ kind: 'add' | 'replace' | 'remove'; name: string } | null>(null);
  const busy = busyWith !== null;
  const connection = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeUrlResolver, getRuntimeUrlResolver);
  const [typedOn, setTypedOn] = React.useState(connection);
  if (typedOn !== connection) {
    setTypedOn(connection);
    setNewName('');
    setNewValue('');
    setReplacing(null);
    setReplacementValue('');
  }

  const problemWithName = (name: string) => (!ENVIRONMENT_VARIABLE_NAME_PATTERN.test(name) ? t('settings.environment.editor.invalidName')
    : name.length > limits.name ? t('settings.environment.editor.nameTooLong', { max: formatCount(limits.name) })
    : name === '__proto__' ? t('settings.environment.editor.reservedName')
    : null);
  const trimmedName = newName.trim();
  const nameProblem = trimmedName ? problemWithName(trimmedName) : null;
  const nameInvalid = nameProblem !== null;
  const controlsDisabled = disabled || busy;
  const valueTooLong = (value: string) => value.length > limits.value;
  const lacksValue = (value: string) => valueTooLong(value) || (kind === 'secret' && (value.trim() === '' || value.includes('\u0000')));
  const valueLimitText = t('settings.environment.editor.valueTooLong', { max: formatCount(limits.value) });

  const run = async (kind: 'add' | 'replace' | 'remove', name: string, action: () => Promise<boolean>): Promise<boolean> => {
    setBusyWith({ kind, name });
    try {
      return await action();
    } finally {
      setBusyWith(null);
    }
  };

  const handleAdd = async () => {
    if (!trimmedName || nameInvalid || lacksValue(newValue)) return;
    if (await run('add', trimmedName, () => onSet(trimmedName, newValue, 'add'))) {
      setNewName('');
      setNewValue('');
    }
  };

  const handleReplace = async (name: string) => {
    if (lacksValue(replacementValue)) return;
    if (await run('replace', name, () => onSet(name, replacementValue, 'replace'))) {
      setReplacing(null);
      setReplacementValue('');
    }
  };

  const cancelReplace = () => {
    setReplacing(null);
    setReplacementValue('');
  };

  return (
    <div className="space-y-3">
      <div
        aria-hidden={names === null || undefined}
        className={cn('flex min-h-8 items-center transition-opacity duration-150 motion-reduce:transition-none', names === null ? 'opacity-0' : 'opacity-100')}
      >
        {names === null ? null : names.length === 0 ? (
          <p className={SETTINGS_HELPER_CLASS}>{t(text.empty)}</p>
        ) : (
          <ul className="w-full max-w-[32rem] space-y-1">
            {names.map((name) => (
              <li key={name} className="flex min-h-8 flex-wrap items-center gap-2">
                <span className="min-w-0 truncate font-mono text-xs text-foreground">{name}</span>
                {replacing === name && !valuesClosed ? (
                  <form
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleReplace(name);
                    }}
                  >
                    <Input
                      type="password"
                      autoComplete="one-time-code"
                      data-1p-ignore
                      data-lpignore="true"
                      data-bwignore
                      autoFocus
                      value={replacementValue}
                      onChange={(event) => setReplacementValue(event.target.value)}
                      placeholder={t('settings.environment.editor.newValuePlaceholder')}
                      aria-label={t('settings.environment.editor.newValueAria', { name })}
                      disabled={controlsDisabled}
                      className="h-8 min-w-0 max-w-[16rem] flex-1 font-mono text-xs"
                    />
                    <Button type="submit" aria-busy={busyWith?.kind === 'replace'} disabled={controlsDisabled || lacksValue(replacementValue)}>
                      <ButtonFeedback state={busyWith?.kind === 'replace' ? 'pending' : null}>{t('settings.environment.editor.save')}</ButtonFeedback>
                    </Button>
                    <Button type="button" variant="ghost" onClick={cancelReplace} disabled={busy}>
                      {t('settings.common.actions.cancel')}
                    </Button>
                    {valueTooLong(replacementValue) ? (
                      <p className="w-full typography-meta text-[var(--status-error)]">{valueLimitText}</p>
                    ) : null}
                  </form>
                ) : (
                  <div className="ms-auto flex shrink-0 items-center gap-1">
                    {valuesClosed || problemWithName(name) !== null ? null : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setReplacing(name);
                          setReplacementValue('');
                        }}
                        disabled={controlsDisabled}
                        className={SETTINGS_ICON_BUTTON_CLASS}
                        aria-label={t('settings.environment.editor.replaceAria', { name })}
                        title={t('settings.environment.editor.replace')}
                      >
                        <Icon name="pencil" className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon"
                      aria-busy={busyWith?.kind === 'remove' && busyWith.name === name}
                      onClick={() => void run('remove', name, () => onRemove(name))}
                      disabled={controlsDisabled}
                      aria-label={t('settings.environment.editor.removeAria', { name })}
                      title={t('settings.environment.editor.remove')}
                    >
                      {busyWith?.kind === 'remove' && busyWith.name === name
                        ? <Spinner className="size-3.5" />
                        : <Icon name="delete-bin" className="size-3.5" />}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div
        aria-hidden={valueEntryPending || undefined}
        className={cn('min-h-8 transition-opacity duration-150 motion-reduce:transition-none', valueEntryPending ? 'opacity-0' : 'opacity-100')}
      >
        {valueEntryPending ? null : valueEntryNote ? (
          <p className={SETTINGS_HELPER_CLASS}>{valueEntryNote}</p>
        ) : (
          <form
            className="space-y-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void handleAdd();
            }}
          >
            <div className="flex w-full max-w-[32rem] flex-wrap items-center gap-2">
              <Input
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="NAME"
                aria-label={t(text.nameAria)}
                aria-invalid={nameInvalid || undefined}
                disabled={controlsDisabled}
                className="h-8 w-40 font-mono text-xs"
              />
              <Input
                type="password"
                autoComplete="one-time-code"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                value={newValue}
                onChange={(event) => setNewValue(event.target.value)}
                placeholder={t('settings.environment.editor.valuePlaceholder')}
                aria-label={t(text.valueAria)}
                disabled={controlsDisabled}
                className="h-8 min-w-0 flex-1 font-mono text-xs"
              />
              <Button
                type="submit"
                variant="outline"
                aria-busy={busyWith?.kind === 'add'}
                disabled={controlsDisabled || !trimmedName || nameInvalid || lacksValue(newValue)}
              >
                <ButtonFeedback state={busyWith?.kind === 'add' ? 'pending' : null}>
                  <Icon name="add" className="size-3.5" />
                  {t('settings.environment.editor.add')}
                </ButtonFeedback>
              </Button>
            </div>
            {nameProblem ? (
              <p className="typography-meta text-[var(--status-error)]">{nameProblem}</p>
            ) : null}
            {valueTooLong(newValue) ? (
              <p className="typography-meta text-[var(--status-error)]">{valueLimitText}</p>
            ) : null}
          </form>
        )}
      </div>
    </div>
  );
};
