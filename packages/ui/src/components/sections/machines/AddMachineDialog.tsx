import React from 'react';
import { SettingsCheckboxRow, SettingsChipGroup, SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { SettingsStackedPanels } from '@/components/sections/shared/SettingsStackedPanels';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Textarea } from '@/components/ui/textarea';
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
  const hints = {
    pairing: t('settings.machines.devices.pairingHelp'),
    password: t('settings.machines.add.passwordHelp'),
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
      <DialogContent className="sm:max-w-lg" showCloseButton={!adding}>
        <DialogHeader>
          <DialogTitle>{t('settings.machines.add.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('settings.machines.description')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <SettingsChipGroup
            value={method}
            aria-label={t('settings.machines.add.method')}
            options={methods.map((value) => ({ value, label: t(`settings.machines.add.${value}`), disabled: adding }))}
            onChange={(value) => {
              if (value === method) return;
              setInstall(false);
              setMethod(value);
              setError(null);
            }}
          />
          <fieldset disabled={adding} className="min-w-0">
            <SettingsStackedPanels
              active={method}
              panels={[
                ['pairing', (
                  <div className="space-y-4">
                    <p className="typography-meta text-muted-foreground">{hints.pairing}</p>
                    <SettingsStackedField controlClassName="max-w-none" label={<label htmlFor="machine-link">{t('settings.machines.add.pairing')}</label>}>
                      <Textarea id="machine-link" name="link" rows={3} maxLength={16_384} required autoComplete="off" />
                    </SettingsStackedField>
                  </div>
                )],
                ['password', (
                  <div className="space-y-4">
                    <p className="typography-meta text-muted-foreground">{hints.password}</p>
                    <SettingsStackedField controlClassName="max-w-none" label={<label htmlFor="machine-address">{t('settings.machines.add.password')}</label>}>
                      <Input id="machine-address" name="url" type="url" placeholder={t('settings.machines.add.urlPlaceholder')} maxLength={2_000} required />
                    </SettingsStackedField>
                    <SettingsStackedField controlClassName="max-w-none" label={<label htmlFor="machine-password">{t('settings.machines.add.passwordLabel')}</label>}>
                      <PasswordInput id="machine-password" name="password" maxLength={1_000} disabled={adding || method !== 'password'} />
                    </SettingsStackedField>
                  </div>
                )],
                ['ssh', (
                  <div className="space-y-4">
                    <p className="typography-meta text-muted-foreground">{hints.ssh}</p>
                    <SettingsStackedField controlClassName="max-w-none" label={<label htmlFor="machine-destination">{t('settings.machines.add.destination')}</label>}>
                      <Input id="machine-destination" name="destination" placeholder={t('settings.machines.add.destinationPlaceholder')} maxLength={300} required />
                    </SettingsStackedField>
                    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
                      <SettingsStackedField label={<label htmlFor="machine-port">{t('settings.machines.add.port')}</label>} info={t('settings.machines.add.portInfo')}>
                        <Input id="machine-port" name="port" type="number" defaultValue={3000} min={1} max={65_535} required />
                      </SettingsStackedField>
                      <SettingsStackedField controlClassName="max-w-none" label={<label htmlFor="machine-command">{t('settings.machines.add.command')}</label>} info={t('settings.machines.add.commandInfo')}>
                        <Input id="machine-command" name="command" placeholder={t('settings.machines.add.commandPlaceholder')} maxLength={300} disabled={install} dir="ltr" />
                      </SettingsStackedField>
                    </div>
                    <SettingsCheckboxRow
                        control="checkbox"
                      checked={install}
                      onChange={setInstall}
                      disabled={adding}
                      label={sshInstallLabel}
                      ariaLabel={sshInstallLabel}
                      info={t('settings.machines.add.sshInstallInfo')}
                    />
                  </div>
                )],
              ]}
            />
          </fieldset>
          <DialogFooter className="items-center">
            <div role="status" className="w-full min-w-0 typography-meta text-destructive sm:flex-1">
              <p dir="auto">{failureText?.text}</p>
              {failureText?.diagnostic && <p className="whitespace-pre-wrap break-words text-muted-foreground" dir="ltr">{failureText.diagnostic}</p>}
            </div>
            <Button type="button" variant="ghost" onClick={onClose} disabled={adding}>{t('settings.machines.cancel')}</Button>
            <Button type="submit" disabled={adding} aria-busy={adding}>
              <ButtonFeedback state={adding ? 'pending' : null}>{t('settings.machines.add.submit')}</ButtonFeedback>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
