import { getModelDisplayName } from "@/components/chat/mobileControlsUtils";
import { isAutoModel } from "@/lib/routing/autoModel";
import { selectIsModelMissingFromCatalog, useConfigStore } from "@/stores/useConfigStore";
import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { ProviderLogo } from "./provider-logo";

export type MobileModelButtonProps = {
  onOpenModel: () => void;
  className?: string;
  model?: { providerId: string; modelId: string } | null;
  columnDirectory?: string | null;
  modelUnavailable?: boolean;
  refusedBySpace?: boolean;
  testID?: string;
};

export function MobileModelButton(props: MobileModelButtonProps) {
  const providerId = memo(() => props.model === undefined
    ? useConfigStore((state) => state.currentProviderId)
    : props.model?.providerId);
  const modelId = memo(() => props.model === undefined
    ? useConfigStore((state) => state.currentModelId)
    : props.model?.modelId);
  const provider = memo(() => useConfigStore((state) => state.providers.find((entry) => entry.id === providerId())));
  const auto = memo(() => isAutoModel(providerId(), modelId()));
  const modelLabel = memo(() => auto()
    ? t("chat.modelControls.autoModel")
    : getModelDisplayName(provider(), modelId(), t("chat.modelControls.selectModel")));
  const unavailableText = memo(() => {
    if (providerId() && props.refusedBySpace) {
      return t("spaces.modelPicker.modelRefused", { model: modelLabel() });
    }
    const directory = props.model === undefined ? undefined : props.columnDirectory ?? undefined;
    const missing = props.modelUnavailable ?? useConfigStore((state) =>
      selectIsModelMissingFromCatalog(state, directory, providerId() ?? "", modelId() ?? ""));
    return missing ? t("chat.modelControls.modelUnavailable", { model: modelLabel() }) : undefined;
  });
  const iconID = () => props.testID ? `${props.testID}-icon` : undefined;

  return (
    <View
      testID={props.testID}
      role="button"
      focusable
      accessibilityLabel={unavailableText()}
      onPress={() => props.onOpenModel()}
      tooltip={<Text>{unavailableText() ?? modelLabel()}</Text>}
      class={cx(
        "flex-row h-9 -my-[5px] min-h-0 min-w-0 shrink items-stretch rounded-[9px]",
        "text-[16px] leading-[23px] font-medium text-foreground/80 hover:bg-interactive-hover",
        props.className,
      )}
    >
      <View class="flex-row h-full w-full min-w-0 items-center gap-1">
        {unavailableText()
          ? <Icon testID={iconID()} name="error-warning" class="text-status-warning" />
          : (() => {
              const id = providerId();
              return id && !auto()
                ? <ProviderLogo testID={iconID()} providerId={id} class="size-4 shrink-0" />
                : null;
            })()}
        <Text class="min-w-0 shrink truncate text-start">{modelLabel()}</Text>
      </View>
    </View>
  );
}
