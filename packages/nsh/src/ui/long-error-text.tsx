import { computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { getLongErrorPreview } from "../../../ui/src/components/chat/longErrorPreview";
import { t } from "../lib/i18n";
import { ScrollableOverlay } from "./scrollable-overlay";

type LongErrorTextProps = {
  text: string;
  renderText: (text: string) => JSX.Element;
  buttonMarginClass?: string;
  defaultExpanded?: boolean;
  testID?: string;
};

export function LongErrorText(props: LongErrorTextProps) {
  const expandedText = signal<string | null>(props.defaultExpanded ? props.text : null);
  const expanded = () => expandedText() === props.text;
  const preview = computed(() => getLongErrorPreview(props.text));
  const label = () => t(expanded() ? "chat.longError.collapse" : "chat.longError.expand");

  return (
    <If when={preview() !== null} else={props.renderText(props.text)}>
      <View accessibilityLiveRegion="none" class="w-full">
        <ScrollableOverlay
          testID={props.testID && `${props.testID}-viewport`}
          fillContainer={false}
          class={expanded() ? "max-h-96" : undefined}
        >
          {props.renderText(expanded() ? props.text : preview() ?? props.text)}
        </ScrollableOverlay>
        <View
          testID={props.testID && `${props.testID}-toggle`}
          role="button"
          accessibilityLabel={label()}
          accessibilityState={{ expanded: expanded() }}
          onPress={() => expandedText.set(expanded() ? null : props.text)}
          class={`self-start mt-[1.5px] h-6 flex-row items-center justify-center rounded-[5px] px-2 text-btn-link-fg hover:underline ${props.buttonMarginClass ?? "-ms-2"}`}
        >
          <Text class="text-[12px] leading-[17px] font-medium">{label()}</Text>
        </View>
      </View>
    </If>
  );
}
