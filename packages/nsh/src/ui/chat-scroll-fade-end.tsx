import { View } from "nsh";
import { activeThemeBackdrop } from "../state/theme-backdrop";

const CHAT_SCROLL_FADE_SIZE = 48;
const COMPOSER_BOTTOM_GUTTER = 16;

export function ChatScrollFadeEnd(props: {
  composerInset: number;
  liveTail: boolean;
  statusRowClearance: number;
  testID?: string;
}) {
  const solidHeight = () => props.liveTail
    ? props.composerInset + props.statusRowClearance
    : Math.min(COMPOSER_BOTTOM_GUTTER, props.composerInset);
  const rampHeight = () => props.liveTail ? CHAT_SCROLL_FADE_SIZE : CHAT_SCROLL_FADE_SIZE + props.composerInset - solidHeight();
  return () => activeThemeBackdrop() ? null : (
    <View testID={props.testID} class="pointer-events-none absolute inset-x-0 bottom-0 z-10" accessibilityElementsHidden>
      <View
        class="bg-gradient-to-b from-transparent to-background"
        style={{ height: rampHeight() }}
      />
      {solidHeight() > 0 ? <View class="bg-background" style={{ height: solidHeight() }} /> : null}
    </View>
  );
}
