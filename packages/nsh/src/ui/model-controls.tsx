import { View } from "nsh";

import { cx } from "./class-names";
import type { ModelControlsProps } from "./model-controls-model";
import { createModelControls } from "./model-controls-state";
import { createModelSelector } from "./model-controls-model-selector";
import { createAgentSelector } from "./model-controls-agent-selector";
import { createMobilePanels } from "./model-controls-mobile";

export type { ModelControlsReadiness, ModelControlsProps } from "./model-controls-model";

export function ModelControls(props: ModelControlsProps) {
  const controls = createModelControls(props);
  const { isAutoSelected, fit, isMobile, selection, agentOnly, measureControls, inlineGapClass, sizeVariant } = controls;

  const modelParts = createModelSelector(controls, props);
  const { modelSelector } = modelParts;

  const agentParts = createAgentSelector(controls, modelParts, props);
  const { agentSelector, variantSelector } = agentParts;

  const mobileParts = createMobilePanels(controls, props);
  const { mobileModelPanel, mobileModelDetails, mobileVariantPanel, mobileAgentPanel, mobileModelTooltip, mobileAgentTooltip } = mobileParts;

  const inlineClass = () => cx("min-w-0 flex-row items-center", isMobile() && "w-full", props.className);

  return (
    <>
      {agentOnly() ? (
        <View testID={props.testID} class={cx(inlineClass(), "justify-end")} onLayout={({ bounds }) => measureControls(bounds.size.width)}>{agentSelector()}</View>
      ) : (
        <>
          <View testID={props.testID} class={inlineClass()} onLayout={({ bounds }) => measureControls(bounds.size.width)}>
            <View
              class={cx(
                "min-w-0 flex-1 flex-row items-center",
                isMobile() && Boolean(selection()) ? "justify-between" : "justify-end",
                fit().collapsedRow ? "gap-x-3" : inlineGapClass(),
                sizeVariant() === "default" && (fit().collapsedRow ? "pe-1" : "pe-3"),
              )}
            >
              <View class={cx("min-w-0 shrink flex-row items-center", isMobile() ? "gap-x-0.5" : sizeVariant() === "vscode" ? "gap-x-2" : "gap-x-1.5")}>
                {modelSelector()}
                {variantSelector()}
              </View>
              {!isAutoSelected() ? agentSelector() : null}
            </View>
          </View>
          {mobileModelPanel()}
          {mobileModelDetails()}
          {mobileVariantPanel()}
          {!isAutoSelected() ? mobileAgentPanel() : null}
          {mobileModelTooltip()}
          {!isAutoSelected() ? mobileAgentTooltip() : null}
        </>
      )}
    </>
  );
}
