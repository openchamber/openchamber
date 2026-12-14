import { View } from "nsh";
import type { WalkthroughModel } from "@/lib/walkthrough/types";

import { t } from "../../src/lib/i18n";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { WalkthroughBlocker } from "../../src/ui/walkthrough-blocker";
import type { WalkthroughBlockedText } from "../../src/ui/walkthrough-blocker";
import { walkthroughBlockerStates } from "../../src/ui/walkthrough-blocker.states";
import type { WalkthroughBlockerState } from "../../src/ui/walkthrough-blocker.states";
import { probe } from "../probe";

const label = (model?: WalkthroughModel) => (model ? `${model.providerID}/${model.modelID}` : "");

function blockedText({ reason, model, requiredChars, availableChars }: WalkthroughBlockerState["props"]): WalkthroughBlockedText {
  const name = label(model);
  const required = Math.ceil((requiredChars ?? 0) / 1000);
  const available = Math.ceil((availableChars ?? 0) / 1000);
  switch (reason) {
    case "no-model":
      return { title: t("walkthrough.blocked.noModel.title"), description: t("walkthrough.blocked.noModel.description") };
    case "empty-diff":
      return { title: t("walkthrough.blocked.emptyDiff.title"), description: t("walkthrough.blocked.emptyDiff.description") };
    case "only-generated":
      return { title: t("walkthrough.blocked.onlyGenerated.title"), description: t("walkthrough.blocked.onlyGenerated.description") };
    case "server-unsupported":
      return { title: t("walkthrough.blocked.serverUnsupported.title"), description: t("walkthrough.blocked.serverUnsupported.description") };
    case "output-exhausted":
      return {
        title: t("walkthrough.blocked.outputExhausted.title"),
        description: name
          ? t("walkthrough.blocked.outputExhausted.description", { model: name })
          : t("walkthrough.blocked.outputExhausted.descriptionUnknownModel"),
      };
    case "structured-output-unsupported":
      return {
        title: t("walkthrough.blocked.structuredOutput.title"),
        description: name
          ? t("walkthrough.blocked.structuredOutput.description", { model: name })
          : t("walkthrough.blocked.structuredOutput.descriptionUnknownModel"),
      };
    default:
      return {
        title: t("walkthrough.blocked.contextTooSmall.title"),
        description:
          name && requiredChars === undefined
            ? t("walkthrough.blocked.contextTooSmall.descriptionRefused", { model: name })
            : name
              ? t("walkthrough.blocked.contextTooSmall.description", { model: name, required, available })
              : t("walkthrough.blocked.contextTooSmall.descriptionUnknownModel", { required, available }),
      };
  }
}

export function WalkthroughBlockerFixture() {
  bridgeI18n();
  return (
    <View testID="fixture" class="self-start flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground antialiased">
      {walkthroughBlockerStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WalkthroughBlocker
            testID={id}
            {...props}
            text={blockedText(props)}
            onRetry={probe(`retry:${id}`)}
            onModelSaved={probe(`model-saved:${id}`)}
          />
        </View>
      ))}
      <View testID="walkthrough-blocker-own-text-frame" style={{ width: 480 }}>
        <WalkthroughBlocker testID="walkthrough-blocker-own-text" reason="context-too-small" requiredChars={48000} availableChars={2400}
          onRetry={probe("retry:own-text")} onModelSaved={probe("model-saved:own-text")} />
      </View>
    </View>
  );
}
