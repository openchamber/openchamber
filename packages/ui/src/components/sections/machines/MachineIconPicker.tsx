import React from 'react';
import { Popover } from '@base-ui/react/popover';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { useI18n } from '@/lib/i18n';
import { machineGlyphs, machineIcon, useThisMachineIcon, type MachineIconId } from '@/lib/locations/machine-icons';
import { updateDesktopSettings } from '@/lib/persistence';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { cn } from '@/lib/utils';

const logos = { apple: 'Apple', windows: 'Windows', linux: 'Linux', 'raspberry-pi': 'Raspberry Pi', docker: 'Docker' };

export function MachineIconPicker({ value, onSelect, disabled, local }: {
  value: MachineIconId;
  onSelect: (icon: MachineIconId) => void;
  disabled?: boolean;
  local?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [portal, setPortal] = React.useState<HTMLElement | null>(null);
  const label = t('settings.machines.icon.label');
  const name = (id: MachineIconId) => {
    switch (id) {
      case 'apple': case 'windows': case 'linux': case 'raspberry-pi': case 'docker': return logos[id];
      default: return t(`settings.machines.icon.${id}`);
    }
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={<Button variant="ghost" size="icon" />}
        data-settings-item={local ? 'machines.icon' : undefined}
        disabled={disabled}
        aria-label={`${label}: ${name(value)}`}
        title={label}
        ref={React.useCallback((button: HTMLElement | null) => {
          setPortal(button?.closest<HTMLElement>('[data-slot="dialog-content"], [role="dialog"]') ?? null);
        }, [])}
        className="relative shrink-0 text-muted-foreground data-[popup-open]:bg-interactive-selection"
      >
        <Icon name={machineGlyphs[value]} className="size-4" />
        <Icon name="pencil" className="absolute bottom-0 end-0 size-2.5" />
      </Popover.Trigger>
      <Popover.Portal container={portal ?? undefined}>
        <Popover.Positioner align="start" sideOffset={6} className="z-[120]">
          <Popover.Popup aria-label={label} className={cn(dropdownMenuPopupClass, 'grid grid-cols-5 gap-1 p-2')}>
            {machineIcon.options.map(id => (
              <Button key={id} type="button" variant="chip" size="icon" title={name(id)} aria-label={name(id)}
                aria-pressed={value === id} onClick={() => {
                  setOpen(false);
                  if (value !== id) onSelect(id);
                }}>
                <Icon name={machineGlyphs[id]} className="size-4" />
              </Button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function ThisMachineIconPicker() {
  const { t } = useI18n();
  const value = useThisMachineIcon();
  const [saving, setSaving] = React.useState(false);
  const save = async (nodeIcon: MachineIconId) => {
    const current = captureRuntimeInstance();
    setSaving(true);
    try {
      const result = await updateDesktopSettings({ nodeIcon });
      if (!current()) return;
      if (result.ok) useThisMachineIcon.setState(nodeIcon, true);
      else toast.error(t('settings.machines.requestFailed'));
    } catch {
      if (current()) toast.error(t('settings.machines.requestFailed'));
    } finally {
      setSaving(false);
    }
  };
  return <MachineIconPicker local value={value} disabled={saving} onSelect={save} />;
}
