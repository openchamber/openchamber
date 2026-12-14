import { Icon } from "@/components/icon/Icon";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { dropdownTriggerVariants } from "@/components/ui/dropdown-trigger";
import { renderFileOpenInApps } from "@/components/views/files/view/renderFileOpenInApps";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { appsOf, menuItemIds, renderFileOpenInAppsStates } from "../../../src/ui/render-file-open-in-apps.states";
import type { RenderFileOpenInAppsState } from "../../../src/ui/render-file-open-in-apps.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

function OpenInMenu({ state }: { state: RenderFileOpenInAppsState }) {
  const { t } = useI18n();
  const { openInAppMenuItems } = renderFileOpenInApps({
    t,
    tabs: { selectedFile: state.selectedPath ? { path: state.selectedPath } : null },
    externalActions: {
      openInApps: appsOf(state),
      openInCacheStale: state.stale,
      handleOpenInApp: async () => undefined,
      loadOpenInApps: async () => undefined,
    },
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" data-testid={`${state.id}-trigger`} className={dropdownTriggerVariants()}>
          <span>{t("filesView.editor.openInDesktopApp")}</span>
          <Icon name="arrow-down-s" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent data-testid={`${state.id}-content`} align="start">
        {openInAppMenuItems}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const tagAll = (root: HTMLElement) => {
  for (const state of renderFileOpenInAppsStates) {
    const content = root.querySelector(`[data-testid="${state.id}-content"]`);
    if (!content) continue;
    const ids = menuItemIds(state);
    content.querySelectorAll('[role="menuitem"]').forEach((item, index) => {
      const id = ids[index];
      if (id) item.setAttribute("data-testid", id);
    });
    content.querySelector('[role="separator"]')?.setAttribute("data-testid", `${state.id}-separator`);
  }
};

export function RenderFileOpenInAppsFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {renderFileOpenInAppsStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <OpenInMenu state={state} />
          </div>
        ))}
        <PortalsInFixture />
        <Tagger apply={tagAll} />
      </div>
    </I18nProvider>
  );
}
