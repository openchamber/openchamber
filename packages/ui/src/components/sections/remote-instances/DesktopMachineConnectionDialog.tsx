import type { ReactNode } from 'react';
import { SettingsRadioGroup, SettingsRadioOption } from '@/components/sections/shared/SettingsSection';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';

const methods = ['pairing', 'address', 'ssh'] as const;
export type DesktopConnectionMethod = typeof methods[number];

export function DesktopMachineConnectionDialog({ method, onSelect, onClose, importing, saving, children }: {
  method: DesktopConnectionMethod | null;
  onSelect: (method: DesktopConnectionMethod) => void;
  onClose: () => void;
  importing: boolean;
  saving: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={method !== null} onOpenChange={(open) => { if (!open && !importing) onClose(); }}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('settings.machines.add.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('settings.machines.description')}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 items-start gap-8">
          <SettingsRadioGroup aria-label={t('settings.machines.add.method')}>
            {methods.map((value) => (
              <SettingsRadioOption
                key={value}
                selected={method === value}
                label={t(`settings.machines.add.${value === 'address' ? 'password' : value}`)}
                description={t(value === 'pairing' ? 'settings.machines.devices.pairingHelp' : `settings.machines.add.desktop.${value}`)}
                disabled={importing || saving}
                onSelect={() => { if (method !== value) onSelect(value); }}
              />
            ))}
          </SettingsRadioGroup>
          <div className="min-w-0">{children}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
