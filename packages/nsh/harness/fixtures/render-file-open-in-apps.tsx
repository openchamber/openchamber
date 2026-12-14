import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { DropdownMenu } from "../../src/ui/dropdown-menu/dropdown-menu";
import { DropdownTrigger } from "../../src/ui/dropdown-trigger/dropdown-trigger";
import { renderFileOpenInApps } from "../../src/ui/render-file-open-in-apps";
import { appsOf, renderFileOpenInAppsStates } from "../../src/ui/render-file-open-in-apps.states";
import type { RenderFileOpenInAppsState } from "../../src/ui/render-file-open-in-apps.states";
import { probe } from "../probe";

function OpenInMenu(props: { state: RenderFileOpenInAppsState }) {
  const { id, selectedPath, stale } = props.state;
  const { openInAppMenuItems } = renderFileOpenInApps({
    testID: id,
    t,
    tabs: { selectedFile: selectedPath ? { path: selectedPath } : null },
    externalActions: {
      openInApps: appsOf(props.state),
      openInCacheStale: stale,
      handleOpenInApp: async (app) => probe(`${id}:app:${app.id}`)(),
      loadOpenInApps: async (force) => probe(`${id}:load:${String(force)}`)(),
    },
    openDesktopPath: async (path) => {
      probe(`${id}:default:${path}`)();
      return true;
    },
  });
  return (
    <DropdownMenu testID={`${id}-content`} trigger={<DropdownTrigger testID={`${id}-trigger`} label={t("filesView.editor.openInDesktopApp")} />}>
      {openInAppMenuItems}
    </DropdownMenu>
  );
}

export function RenderFileOpenInAppsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {renderFileOpenInAppsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <OpenInMenu state={state} />
        </View>
      ))}
    </View>
  );
}
