import { View } from "nsh";
import type { JSX } from "nsh";

import { GitSidebarColumn } from "./git-sidebar-column";

export type ReviewScopeDrillPaneProps = {
  isWide: boolean;
  drilled: boolean;
  list: JSX.Element;
  header: JSX.Element;
  emptyOrError: JSX.Element;
  selectPrompt: JSX.Element;
  renderFileTree: () => JSX.Element;
  renderSelectedFile: () => JSX.Element;
  renderAccordion: () => JSX.Element;
  testID?: string;
};

const present = (node: JSX.Element) => node !== null && node !== undefined && node !== false && node !== "";

export function ReviewScopeDrillPane(props: ReviewScopeDrillPaneProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  return () => {
    const header = present(props.header) ? props.header : null;
    const emptyOrError = present(props.emptyOrError) ? props.emptyOrError : null;
    if (props.isWide) {
      return (
        <View testID={props.testID} class="min-h-0 flex-1 flex-row overflow-hidden">
          <GitSidebarColumn>
            {props.drilled && header ? (
              <>
                {header}
                {emptyOrError ? null : props.renderFileTree()}
              </>
            ) : props.list}
          </GitSidebarColumn>
          <View testID={part("detail")} class="min-w-0 flex-1 flex-col overflow-hidden">
            {header ? (emptyOrError ?? props.renderSelectedFile()) : props.selectPrompt}
          </View>
        </View>
      );
    }
    return props.drilled && header ? (
      <View testID={props.testID} class="min-h-0 flex-1 flex-col overflow-hidden">
        {header}
        {emptyOrError ?? props.renderAccordion()}
      </View>
    ) : props.list;
  };
}
