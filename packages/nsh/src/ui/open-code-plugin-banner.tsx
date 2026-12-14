import { signal, Text, View } from "nsh";

import type { OpenCodePluginNotice, addGuestPluginToGlobalConfig } from "@/lib/guests/opencode-plugin";
import type { InstalledGuest } from "@/lib/guests/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { toast } from "./toast";

export type OpenCodePluginBannerProps = {
  guest: InstalledGuest;
  notice: OpenCodePluginNotice;
  busy: boolean;
  onAdded: (path: string) => void;
  addGuestPluginToGlobalConfig?: typeof addGuestPluginToGlobalConfig;
  loadGuestCatalog?: () => Promise<void>;
  testID?: string;
};

const frameClass = "rounded-[9px] bg-status-info/10 p-3";
const textClass = "text-[12.5px] leading-[18px] text-status-info text-start";

export function OpenCodePluginBanner(props: OpenCodePluginBannerProps) {
  const adding = signal(false);

  const add = async () => {
    if (props.busy || adding() || props.notice.kind !== "offer") return;
    const { guest, onAdded, loadGuestCatalog, addGuestPluginToGlobalConfig: write } = props;
    adding.set(true);
    const result = await write?.(guest).catch(() => ({ ok: false, reason: null }) as const);
    adding.set(false);
    if (!result?.ok) {
      toast.error(result?.reason
        ? t("settings.extensions.opencodePlugin.toast.failedReason", { reason: result.reason })
        : t("settings.extensions.opencodePlugin.toast.failed"));
      return;
    }
    onAdded(result.path);
    void loadGuestCatalog?.();
  };

  return () => {
    const notice = props.notice;
    if (notice.kind !== "offer") {
      return (
        <View testID={props.testID} class={frameClass}>
          <Text class={textClass}>
            {notice.kind === "added"
              ? t("settings.extensions.opencodePlugin.added", { path: notice.path })
              : notice.kind === "inGlobalConfig"
                ? t("settings.extensions.opencodePlugin.inGlobal", { path: notice.path })
                : t("settings.extensions.opencodePlugin.remote")}
          </Text>
        </View>
      );
    }
    return (
      <View testID={props.testID} class={`flex-row flex-wrap items-center justify-between gap-2 ${frameClass}`}>
        <Text class={`min-w-0 flex-1 basis-64 ${textClass}`}>
          {notice.delivery === "none"
            ? t("settings.extensions.opencodePlugin.external")
            : t("settings.extensions.opencodePlugin.ownConfig")}
        </Text>
        <Button
          testID={props.testID ? `${props.testID}-add` : undefined}
          size="sm"
          class={`ms-auto ${FOCUS_FILL}`}
          disabled={props.busy || adding()}
          accessibilityLabel={t("settings.extensions.opencodePlugin.addToGlobal.aria", { name: props.guest.name })}
          onPress={() => void add()}
          label={t("settings.extensions.opencodePlugin.addToGlobal")}
        />
      </View>
    );
  };
}
