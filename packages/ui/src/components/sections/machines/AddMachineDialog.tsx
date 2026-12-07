import React from 'react';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { SettingsCheckboxRow, SettingsRadioGroup, SettingsRadioOption, SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { addMachine, type AddMachineRequest, type Machine } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { machineRequestErrorText } from './machine-error';

type Method = AddMachineRequest['method'];
const methods: Method[] = ['pairing', 'password', 'ssh'];

function requestFromForm(method: Method, fields: FormData, install: boolean): AddMachineRequest {
  const text = (name: string) => String(fields.get(name) ?? '');
  switch (method) {
    case 'pairing':
      return { method, link: text('link') };
    case 'password':
      return { method, url: text('url'), password: text('password') };
    case 'ssh': {
      const destination = text('destination');
      const port = Number(text('port'));
      return install ? { method, destination, port, install: true } : { method, destination, port, command: text('command') };
    }
  }
}

interface AddMachineDialogProps {
  onClose: () => void;
  onAdded: (machine: Machine, updated: boolean, installed: boolean) => void;
}

export function AddMachineDialog({ onClose, onAdded }: AddMachineDialogProps) {
  const { t } = useI18n();
  const [method, setMethod] = React.useState<Method>('pairing');
  const [install, setInstall] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const failureText = error ? machineRequestErrorText(t, error, 'settings.machines.requestFailed') : null;
  const sshInstallLabel = t('settings.machines.add.sshInstall');
  const descriptions = {
    pairing: t('settings.machines.devices.pairingHelp'),
    password: t('settings.machines.add.addressHelpUnnamed'),
    ssh: t('settings.machines.add.sshInstallHelp'),
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (adding) return;
    const request = requestFromForm(method, new FormData(event.currentTarget), install);
    const isCurrentRuntime = captureRuntimeInstance();
    setAdding(true);
    setError(null);
    try {
      const { node, updated } = await addMachine(request);
      if (isCurrentRuntime()) onAdded(node, updated, request.method === 'ssh' && request.install === true);
    } catch (failure) {
      setError(failure);
    } finally {
      setAdding(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !adding) onClose(); }}>
      <DialogContent className="sm:max-w-3xl" showCloseButton={!adding}>
        <DialogHeader>
          <DialogTitle>{t('settings.machines.add.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('settings.machines.description')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <div className="grid grid-cols-2 items-start gap-3 sm:gap-8">
            <SettingsRadioGroup aria-label={t('settings.machines.add.method')}>
              {methods.map((value) => (
                <SettingsRadioOption
                  key={value}
                  selected={value === method}
                  onSelect={() => {
                    if (value === method) return;
                    setInstall(false);
                    setMethod(value);
                    setError(null);
                  }}
                  label={t(`settings.machines.add.${value}`)}
                  description={descriptions[value]}
                  disabled={adding}
                />
              ))}
            </SettingsRadioGroup>
            <fieldset key={method} disabled={adding} className="min-w-0 space-y-3">
              {method === 'pairing' && (
                <SettingsStackedField label={<label htmlFor="machine-link">{t('settings.machines.add.pairing')}</label>}>
                  <Textarea id="machine-link" name="link" rows={2} maxLength={16_384} required autoComplete="off" />
                </SettingsStackedField>
              )}
              {method === 'password' && (
                <>
                  <SettingsStackedField label={<label htmlFor="machine-address">{t('settings.machines.add.password')}</label>}>
                    <Input id="machine-address" name="url" type="url" placeholder={t('settings.machines.add.urlPlaceholder')} maxLength={2_000} required />
                  </SettingsStackedField>
                  <SettingsStackedField label={<label htmlFor="machine-password">{t('settings.machines.add.passwordLabel')}</label>}>
                    <Input id="machine-password" name="password" type="password" maxLength={1_000} autoComplete="off" />
                  </SettingsStackedField>
                </>
              )}
              {method === 'ssh' && (
                <>
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.65fr)] gap-2">
                    <SettingsStackedField label={<label htmlFor="machine-destination">{t('settings.machines.add.destination')}</label>}>
                      <Input id="machine-destination" name="destination" placeholder={t('settings.machines.add.destinationPlaceholder')} maxLength={300} required />
                    </SettingsStackedField>
                    <SettingsStackedField label={<label htmlFor="machine-port">{t('settings.machines.add.port')}</label>}>
                      <Input id="machine-port" name="port" type="number" defaultValue={3000} min={1} max={65_535} required />
                    </SettingsStackedField>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <SettingsCheckboxRow
                      checked={install}
                      onChange={setInstall}
                      disabled={adding}
                      label={sshInstallLabel}
                      ariaLabel={sshInstallLabel}
                    />
                    <SettingsInfoHint>{t('settings.machines.add.sshInstallInfo')}</SettingsInfoHint>
                  </div>
                  <Collapsible hidden={install}>
                    <CollapsibleTrigger className="group w-fit gap-1 px-0 typography-ui-label">
                      <Icon name="arrow-right-s" className="size-4 group-data-[panel-open]:rotate-90 rtl:group-data-[panel-open]:-rotate-90" />
                      {t('settings.machines.add.advanced')}
                    </CollapsibleTrigger>
                    <CollapsibleContent keepMounted>
                      <SettingsStackedField label={<label htmlFor="machine-command">{t('settings.machines.add.command')}</label>}>
                        <Input id="machine-command" name="command" placeholder={t('settings.machines.add.commandPlaceholder')} maxLength={300} />
                      </SettingsStackedField>
                    </CollapsibleContent>
                  </Collapsible>
                </>
              )}
            </fieldset>
          </div>
          <DialogFooter className="items-center">
            <div role="status" className="w-full min-w-0 typography-meta text-destructive sm:flex-1">
              <p dir="auto">{failureText?.text}</p>
              {failureText?.diagnostic && <p className="whitespace-pre-wrap break-words text-muted-foreground" dir="ltr">{failureText.diagnostic}</p>}
            </div>
            <Button type="button" variant="outline" onClick={onClose} disabled={adding}>{t('settings.machines.cancel')}</Button>
            <Button type="submit" disabled={adding}>
              {adding ? <Spinner aria-hidden /> : null}
              {t('settings.machines.add.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
