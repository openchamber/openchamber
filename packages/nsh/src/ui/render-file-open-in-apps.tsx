import { Text } from "nsh";
import type { JSX } from "nsh";

import type { OpenInApp } from "@/lib/openInApps";

import type { t as translate } from "../lib/i18n";
import { DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { toast } from "./toast";

export type FileOpenInAppsExternalActions = {
  handleOpenInApp: (app: OpenInApp) => Promise<void>;
  loadOpenInApps: (force?: boolean) => Promise<void>;
  openInApps: readonly OpenInApp[];
  openInCacheStale: boolean;
};

export type RenderFileOpenInAppsOptions = {
  externalActions: FileOpenInAppsExternalActions;
  tabs: { selectedFile: { path: string } | null | undefined };
  t: typeof translate;
  openDesktopPath?: (path: string) => Promise<boolean>;
  testID?: string;
};

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const LABEL = "text-[13.5px] leading-[20px] text-foreground";

export type FileOpenInAppsMenu = { openInAppMenuItems: JSX.Element };

export function renderFileOpenInApps({ externalActions, tabs, t, openDesktopPath, testID }: RenderFileOpenInAppsOptions): FileOpenInAppsMenu {
  const { handleOpenInApp, loadOpenInApps, openInApps, openInCacheStale } = externalActions;
  const { selectedFile } = tabs;
  const openInAppMenuItems = (
    <>
      <DropdownMenuItem
        testID={part(testID, "default")}
        class="gap-2"
        onSelect={() => {
          if (!selectedFile?.path) return;
          void (openDesktopPath ? openDesktopPath(selectedFile.path) : Promise.resolve(false)).then((opened) => {
            if (!opened) toast.error(t("sidebarFilesTree.toast.operationFailed"));
          });
        }}
      >
        <Icon name="external-link" class="size-4 text-muted-foreground" />
        <Text class={LABEL}>{t("sidebarFilesTree.menu.openInDefaultApp")}</Text>
      </DropdownMenuItem>
      {openInApps.length > 0 ? <DropdownMenuSeparator testID={part(testID, "separator")} /> : null}
      {openInApps.map((app) => (
        <DropdownMenuItem testID={part(testID, `app-${app.id}`)} class="gap-2" onSelect={() => void handleOpenInApp(app)}>
          {isIconName(app.icon) ? <Icon name={app.icon} class="size-4 text-muted-foreground" /> : null}
          <Text class={LABEL}>{app.label}</Text>
        </DropdownMenuItem>
      ))}
      {openInCacheStale ? (
        <DropdownMenuItem testID={part(testID, "refresh")} class="gap-2" onSelect={() => void loadOpenInApps(true)}>
          <Icon name="refresh" class="size-4 text-muted-foreground" />
          <Text class={LABEL}>{t("filesView.editor.refreshApps")}</Text>
        </DropdownMenuItem>
      ) : null}
    </>
  );

  return { openInAppMenuItems };
}
