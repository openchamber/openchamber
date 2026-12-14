import { Text, View } from "nsh";

import type { GitLogEntry } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { CommitActionsDropdown, type NativeCommitActions } from "./commit-list-panel";
import { FOCUS_FILL } from "./focus";
import { GitDrillHeader } from "./git-drill-header";
import { Icon } from "./icon";

export type CommitDrillHeaderProps = {
  hash: string;
  commit: GitLogEntry | null;
  actions: NativeCommitActions;
  focusOnMount: boolean;
  onFocused: () => void;
  onBack: () => void;
  onCopyHash: (hash: string) => void;
  testID?: string;
};

export function CommitDrillHeader(props: CommitDrillHeaderProps) {
  const shortHash = () => props.hash.slice(0, 8);
  const copyLabel = () => t("gitView.history.copySha");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <GitDrillHeader
      testID={props.testID}
      backLabel={t("commitComparison.backToList")}
      onBack={props.onBack}
      focusOnMount={props.focusOnMount}
      onFocused={props.onFocused}
      title={props.commit?.message ?? shortHash()}
      meta={(
        <>
          {props.commit ? (
            <>
              <Text
                testID={id("author")}
                class="min-w-0 shrink truncate"
                classList={{ "h-0": props.commit.author_name === "" }}
              >
                {props.commit.author_name}
              </Text>
              <Text testID={id("separator")}>{"·"}</Text>
            </>
          ) : null}
          <View
            testID={id("copy")}
            role="button"
            accessibilityLabel={shortHash()}
            accessibilityDescription={copyLabel()}
            tooltip={<Text>{copyLabel()}</Text>}
            onPress={() => props.onCopyHash(props.hash)}
            class={`flex-row shrink-0 items-center gap-1 font-mono hover:text-foreground ${FOCUS_FILL}`}
          >
            <Text>{shortHash()}</Text>
            <Icon testID={id("copy-icon")} name="file-copy" class="size-3" />
          </View>
        </>
      )}
      actions={props.commit ? (
        <CommitActionsDropdown testID={id("actions")} entry={props.commit} actions={props.actions} />
      ) : undefined}
    />
  );
}
