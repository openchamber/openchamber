import { computed, View } from "nsh";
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
  const isWide = computed(() => props.isWide);
  const hasHeader = computed(() => present(props.header));
  const isEmpty = computed(() => present(props.emptyOrError));
  const drilled = computed(() => props.drilled && hasHeader());
  const tree = () => isEmpty() ? null : props.renderFileTree();
  const file = () => isEmpty() ? props.emptyOrError : props.renderSelectedFile();
  const accordion = () => isEmpty() ? props.emptyOrError : props.renderAccordion();
  return () => {
    if (isWide()) {
      return (
        <View testID={props.testID} class="min-h-0 flex-1 flex-row overflow-hidden">
          <GitSidebarColumn>{() => drilled() ? <>{props.header}{tree}</> : props.list}</GitSidebarColumn>
          <View testID={part("detail")} class="min-w-0 flex-1 flex-col overflow-hidden">
            {() => hasHeader() ? file : props.selectPrompt}
          </View>
        </View>
      );
    }
    return drilled() ? (
      <View testID={props.testID} class="min-h-0 flex-1 flex-col overflow-hidden">
        {props.header}
        {accordion}
      </View>
    ) : props.list;
  };
}
