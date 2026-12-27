import { Text, View } from "nsh";
import type { FileContentSearchMatch } from "@/lib/api/types";
import { matchSegments } from "@/lib/search/matchSegments";

import { FileTypeIcon } from "./file-type-icon";
import { MatchHighlight } from "./match-highlight/match-highlight";
import { startCutPath } from "./start-cut-path";

export type FileContentMatchSummaryProps = {
  match: FileContentSearchMatch;
  testID?: string;
};

export function FileContentMatchSummary(props: FileContentMatchSummaryProps) {
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return () => {
    const { match } = props;
    const slash = match.relativePath.lastIndexOf("/");
    const name = match.relativePath.slice(slash + 1);
    const directory = slash < 0 ? "" : match.relativePath.slice(0, slash);

    return (
      <View testID={props.testID} class="w-full min-w-0 gap-0.5">
        <View class="w-full min-w-0 flex-row items-center gap-1.5">
          <FileTypeIcon filePath={match.path} class="size-3.5 flex-shrink-0" />
          <Text
            testID={partID("name")}
            class="min-w-0 shrink truncate text-[12.5px] leading-[18px]"
            style={{ writingDirection: "auto" }}
          >
            {name}
          </Text>
          {directory ? (
            <Text
              testID={partID("directory")}
              class="min-w-0 flex-1 truncate text-[12px] leading-[17px] text-muted-foreground"
              style={startCutPath()}
            >
              {`\u200E${directory}\u200E`}
            </Text>
          ) : <View testID={partID("directory")} class="flex-1" />}
          <Text testID={partID("line")} class="shrink-0 text-[12px] leading-[17px] tabular-nums text-muted-foreground">
            {String(match.line)}
          </Text>
        </View>
        <Text
          testID={partID("preview")}
          class="w-full min-w-0 truncate font-mono text-[12px] leading-[17px] text-muted-foreground"
          style={{ direction: "ltr", writingDirection: "ltr", height: match.cutStart || match.text ? undefined : 0 }}
        >
          {match.cutStart ? "…" : null}
          <MatchHighlight segments={matchSegments(match.text, match.ranges)} />
        </Text>
      </View>
    );
  };
}
