import { Clipboard, Text } from "nsh";

import { REFERENCE_META_TEXT } from "@/components/references/referencePickerItems";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { toast } from "./toast";
import { Tooltip, TooltipPressable } from "./tooltip";

export function CopyReferenceLinkButton(props: { url: string; class?: string; testID?: string }) {
  const copy = () => {
    void Clipboard.writeText(props.url).then((result) => {
      if (result !== "failed") toast.success(t("references.link.copied"));
      else toast.error(t("references.link.copyFailed"));
    });
  };
  return (
    <Tooltip side="bottom" sideOffset={6} content={<Text>{t("references.link.copy")}</Text>} triggerClass={props.class}>
      <TooltipPressable
        testID={props.testID}
        role="button"
        accessibilityLabel={t("references.link.copy")}
        onPress={copy}
        class={`size-6 max-[1025px]:pointer-coarse:size-9 shrink-0 items-center justify-center rounded-md hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${REFERENCE_META_TEXT}`}
      >
        <Icon name="link" class="size-3.5" />
      </TooltipPressable>
    </Tooltip>
  );
}

export function HostLink(props: { url: string; label: string; testID?: string }) {
  return (
    <Tooltip side="bottom" sideOffset={6} content={<Text>{t("contextTooltips.tracker.openOnHost", { host: props.label })}</Text>}>
      <TooltipPressable
        testID={props.testID}
        role="link"
        accessibilityLabel={props.label}
        onPress={() => void openUrl(props.url)}
        class={`shrink-0 flex-row items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-interactive-hover hover:text-foreground ${REFERENCE_META_TEXT}`}
      >
        <Text class={`text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${REFERENCE_META_TEXT}`}>{props.label}</Text>
        <Icon name="external-link" class="size-3.5" />
      </TooltipPressable>
    </Tooltip>
  );
}
