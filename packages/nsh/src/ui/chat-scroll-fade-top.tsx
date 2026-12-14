import { View } from "nsh";

/** React's `.chat-scroll-fade--top`: a 48 pt ramp from `background` to transparent over the transcript's top edge, shown once the list scrolls off its top. */
export function ChatScrollFadeTop(props: { testID?: string }) {
  return (
    <View
      testID={props.testID}
      class="pointer-events-none absolute inset-x-0 top-0 z-10 h-12 bg-gradient-to-b from-background to-transparent"
      accessibilityElementsHidden
    />
  );
}
