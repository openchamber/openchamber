import { View } from "nsh";
import type { JSX } from "nsh";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { ScrollableOverlay } from "./scrollable-overlay";

export type SettingsSplitStageProps = {
  showSidebar: boolean;
  sidebar: JSX.Element;
  content: JSX.Element | null;
  testID?: string;
};

export function SettingsSplitStage(props: SettingsSplitStageProps) {
  return (
    <View testID={props.testID} class="min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <View
        class="min-h-0 flex-1 flex-col"
        style={{ display: props.showSidebar ? "flex" : "none" }}
        accessibilityElementsHidden={!props.showSidebar}
      >
        <ScrollableOverlay outerClass="flex-1 min-h-0" class="bg-background" contentClass="min-h-0 flex-1" disableHorizontal>
          <ErrorBoundary>{props.sidebar}</ErrorBoundary>
        </ScrollableOverlay>
      </View>
      {() => {
        const content = props.content;
        return content === null ? null : (
          <ScrollableOverlay outerClass="flex-1 min-h-0" class="bg-background" contentClass="min-h-0 flex-1" disableHorizontal>
            <ErrorBoundary>{content}</ErrorBoundary>
          </ScrollableOverlay>
        );
      }}
    </View>
  );
}
