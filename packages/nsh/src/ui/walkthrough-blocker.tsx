import { signal, Text, View } from "nsh";
import { useWalkthroughBlockedText } from "@/components/views/walkthrough/useWalkthroughBlockedText";
import { useCallableModelProviders } from "@/hooks/useCallableModelProviders";
import { updateDesktopSettings } from "@/lib/persistence";
import type { WalkthroughBlockedState, WalkthroughModel } from "@/lib/walkthrough/types";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { Button } from "./button";
import { Icon } from "./icon";
import { ModelSelector } from "./model-selector";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

export type WalkthroughBlockedText = { title: string; description: string };

export type WalkthroughBlockerProps = {
  reason: WalkthroughBlockedState;
  model?: WalkthroughModel;
  requiredChars?: number;
  availableChars?: number;
  onRetry: () => void;
  onModelSaved: () => void;
  text?: WalkthroughBlockedText;
  callableProviders?: string[];
  testID?: string;
};

export function WalkthroughBlocker(props: WalkthroughBlockerProps) {
  const modelsMetadata = select(useConfigStore, (state) => state.modelsMetadata);
  const saving = signal(false);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const canChooseModel = () =>
    props.reason === "context-too-small" || props.reason === "structured-output-unsupported" || props.reason === "output-exhausted";
  const informational = () => props.reason === "empty-diff" || props.reason === "only-generated";
  const own = useHook(() => ({
    providers: useCallableModelProviders(props.callableProviders === undefined && canChooseModel()),
    text: useWalkthroughBlockedText({ reason: props.reason, model: props.model, requiredChars: props.requiredChars, availableChars: props.availableChars }),
  }));
  const text = () => props.text ?? own().text;
  const canRetry = () => informational() || props.reason === "server-unsupported";

  const handleModelChange = async (providerId: string, modelId: string) => {
    if (!providerId || !modelId || saving()) return;
    const { onModelSaved } = props;
    saving.set(true);
    try {
      const { ok } = await updateDesktopSettings({ walkthroughModelOverride: `${providerId}/${modelId}`, walkthroughModelVariant: "" });
      if (ok) onModelSaved();
      else toast.error(t("settings.common.status.saveFailed"));
    } catch {
      return;
    } finally {
      saving.set(false);
    }
  };

  const isStructuredOutputCapable = (providerId: string, modelId: string) =>
    modelsMetadata().get(`${providerId}/${modelId}`)?.structured_output !== false;

  return (
    <View testID={props.testID} class="flex-1 items-center justify-center gap-3 p-8">
      <Icon name={informational() ? "information" : "error-warning"} class="size-6 text-muted-foreground" />
      <Text testID={part("title")} role="header" class="text-center text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">
        {text().title}
      </Text>
      <Text testID={part("description")} class="max-w-md text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
        {text().description}
      </Text>

      {canChooseModel() ? (
        <View testID={part("choose")} class="items-center gap-2 pt-2">
          <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("walkthrough.blocked.chooseModel")}</Text>
          <ModelSelector
            providerId={props.model?.providerID ?? ""}
            modelId={props.model?.modelID ?? ""}
            onChange={(providerId: string, modelId: string) => {
              void handleModelChange(providerId, modelId);
            }}
            allowedProviderIds={props.callableProviders ?? own().providers ?? []}
            isModelAllowed={isStructuredOutputCapable}
            triggerTooltip={t("contextTooltips.panel.chooseWalkthroughModel")}
          />
        </View>
      ) : null}

      {canRetry() ? (
        <Tooltip side="bottom" sideOffset={6} content={t("contextTooltips.walkthrough.checkAgain")} testID={part("retry-tooltip")}>
          <Button testID={part("retry")} variant="outline" size="sm" label={t("walkthrough.action.refresh")} onPress={props.onRetry} />
        </Tooltip>
      ) : null}
    </View>
  );
}
