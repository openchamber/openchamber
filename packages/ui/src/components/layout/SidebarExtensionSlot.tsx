import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useI18n } from '@/lib/i18n';
import { normalizeContextPanelDirectoryKey } from '@/stores/useUIStore';
import { ZoneMoveMenuItems } from './ZoneMoveMenuItems';
import { setSidebarExtensionBody, useZoneHostsStore } from './zoneHosts';
import { useVisibleSidebarExtension } from './useVisibleSidebarExtension';

export const SidebarExtensionSlot: React.FC<{ sidebarVisible: boolean }> = ({ sidebarVisible }) => {
  const { t } = useI18n();
  const directory = useEffectiveDirectory();
  const slot = useVisibleSidebarExtension(directory ? normalizeContextPanelDirectoryKey(directory) : '');
  const registerVisibility = React.useCallback((section: HTMLElement | null) => {
    useZoneHostsStore.setState({ sidebarVisible: section !== null && sidebarVisible });
    return () => useZoneHostsStore.setState({ sidebarVisible: false });
  }, [sidebarVisible]);

  return (
    <section
      ref={registerVisibility}
      hidden={!slot}
      data-sidebar-extension-slot=""
      aria-label={slot?.label}
      className="relative h-1/3 max-h-80 min-h-0 min-w-0 shrink-0 overflow-hidden"
    >
      <div ref={setSidebarExtensionBody} className="absolute inset-y-0 start-0 end-8 overflow-hidden" />
      {slot ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t('contextPanel.zone.movePanel')}
            className="oc-quiet-icon absolute end-1 top-0 flex size-7 items-center justify-center rounded-md"
          >
            <Icon name="more" className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <ZoneMoveMenuItems mode={slot.tab.mode} directory={slot.directory} tabId={slot.tab.id} dropdown />
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </section>
  );
};
