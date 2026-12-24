import { Text, View } from "nsh";
import type { JSX } from "nsh";

import type { FileContentSearchState } from "@/components/views/files/useFileContentSearch";
import type { FileContentSearchMatch } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { FileContentMatchSummary } from "./file-content-match-summary";
import { Icon } from "./icon";

export type FileContentSearchResultsProps = {
  state: FileContentSearchState;
  activeMatchKey: string | null;
  onOpen: (match: FileContentSearchMatch, options?: { pin?: boolean }) => void;
  fileContentMatchKey?: (match: FileContentSearchMatch) => string;
  testID?: string;
};

const NOTE = "px-2 py-1 text-[12.5px] leading-[18px] text-muted-foreground";

function Note(props: { class?: string; testID?: string; children: JSX.Element }) {
  return (
    <View testID={props.testID} class={cx(NOTE, props.class)}>
      {props.children}
    </View>
  );
}

const ROW_ACTIVE = "bg-interactive-selection text-interactive-selection-foreground";
const ROW_IDLE = "text-foreground/90 hover:bg-interactive-hover hover:text-foreground";

export function FileContentSearchResults(props: FileContentSearchResultsProps) {
  return () => {
    const { state } = props;
    const id = props.testID;
    const note = (name: string) => (id ? `${id}-${name}` : undefined);
    switch (state.status) {
      case "idle":
        return null;
      case "searching":
        return (
          <View testID={note("searching")} class={cx(NOTE, "flex-row items-center gap-1.5")}>
            <Icon name="loader-4" class="h-4 w-4 animate-spin" />
            <Text>{t("sidebarFilesTree.state.searching")}</Text>
          </View>
        );
      case "unavailable":
        return (
          <Note testID={note("unavailable")}>
            <Text>{t("sidebarFilesTree.contentSearch.unavailable")}</Text>
          </Note>
        );
      case "invalid-pattern":
        return (
          <Note testID={note("invalid-pattern")} class="flex-col gap-0.5">
            <Text class="text-status-error">{t("sidebarFilesTree.contentSearch.invalidPattern")}</Text>
            <Text class="font-mono text-[12px] leading-[17px]" style={{ direction: "ltr" }}>
              {state.message}
            </Text>
          </Note>
        );
      case "failed":
        return (
          <Note testID={note("failed")} class="text-status-error">
            <Text>{t("sidebarFilesTree.contentSearch.failed", { message: state.message })}</Text>
          </Note>
        );
      case "results":
        break;
    }

    if (state.matches.length === 0) {
      return state.stopped === "deadline" ? (
        <Note testID={note("deadline")}>
          <Text>{t("sidebarFilesTree.contentSearch.deadline")}</Text>
        </Note>
      ) : (
        <Note testID={note("empty")}>
          <Text>{t("sidebarFilesTree.contentSearch.empty")}</Text>
        </Note>
      );
    }

    return (
      <>
        {state.matches.map((match, index) => {
          const key = props.fileContentMatchKey?.(match) ?? null;
          const isActive = key !== null && props.activeMatchKey === key;
          return (
            <View testID={note(`match-${index}`)}>
              <View
                testID={note(`match-${index}-button`)}
                role="button"
                tooltip={<Text>{`${match.relativePath}:${match.line}`}</Text>}
                accessibilityState={{ selected: isActive }}
                onPress={(event) => {
                  props.onOpen(match);
                  if (event.clickCount === 2) props.onOpen(match, { pin: true });
                }}
                class={cx("w-full flex-row rounded-md px-2 py-1 transition-colors", isActive ? ROW_ACTIVE : ROW_IDLE)}
              >
                <FileContentMatchSummary match={match} />
              </View>
            </View>
          );
        })}
        {state.stopped === "limit" ? (
          <Note testID={note("limit")}>
            <Text>{t("sidebarFilesTree.contentSearch.limit", { count: state.matches.length })}</Text>
          </Note>
        ) : state.stopped === "deadline" ? (
          <Note testID={note("deadline")}>
            <Text>{t("sidebarFilesTree.contentSearch.deadline")}</Text>
          </Note>
        ) : null}
      </>
    );
  };
}
