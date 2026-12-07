import { useState, type ReactNode } from 'react';
import { SettingsStackedPanels } from '@/components/sections/shared/SettingsStackedPanels';
import { SettingsChipGroup } from '@/components/sections/shared/SettingsSection';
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
  children: (method: DesktopConnectionMethod) => ReactNode;
}) {
  const { t } = useI18n();
  const [lastMethod, setLastMethod] = useState(method);
  if (method !== null && method !== lastMethod) setLastMethod(method);
  const shown = method ?? lastMethod ?? 'pairing';
  return (
    <Dialog open={method !== null} onOpenChange={(open) => { if (!open && !importing) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('settings.machines.add.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('settings.machines.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <SettingsChipGroup
            value={shown}
            aria-label={t('settings.machines.add.method')}
            options={methods.map((value) => ({ value, label: t(`settings.machines.add.${value === 'address' ? 'password' : value}`), disabled: importing || saving }))}
            onChange={(value) => { if (method !== value) onSelect(value); }}
          />
          <SettingsStackedPanels
            focusOnShow
            active={shown}
            panels={methods.map((value) => [value, (
              <div className="space-y-4">
                <p className="typography-meta text-muted-foreground">
                  {t(value === 'pairing' ? 'settings.machines.devices.pairingHelp' : `settings.machines.add.desktop.${value}`)}
                </p>
                {children(value)}
              </div>
            )] as const)}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
