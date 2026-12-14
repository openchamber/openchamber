import { signal, Storage, Text, View } from "nsh";

import { MarkdownPreviewSearch } from "../../src/ui/markdown-preview-search";
import {
  countPreviewMatches,
  MARKDOWN_PREVIEW_SEARCH_HEIGHT,
  markdownPreviewSearchStates,
} from "../../src/ui/markdown-preview-search.states";
import type { MarkdownPreviewSearchState } from "../../src/ui/markdown-preview-search.states";
import { probe } from "../probe";

function Preview(props: { state: MarkdownPreviewSearchState }) {
  const { id, width, direction, text } = props.state;
  const open = signal(props.state.props.open);
  return (
    <View testID={`${id}-frame`} class="relative" style={{ width, height: MARKDOWN_PREVIEW_SEARCH_HEIGHT, direction }}>
      <Text testID={`${id}-preview`} class="p-4 pt-14 text-[14px] leading-[24px] text-foreground">{text}</Text>
      <MarkdownPreviewSearch
        testID={id}
        open={open()}
        focusNonce={props.state.props.focusNonce}
        findMatches={(query) => countPreviewMatches(text, query)}
        onMatchChange={(match) => {
          void Storage.setItem(`${id}:match`, match ? `${match.index + 1}/${match.total}` : "none");
        }}
        onOpenChange={(next) => {
          probe(`${id}:onOpenChange:${next}`)();
          open.set(next);
        }}
      />
    </View>
  );
}

export function MarkdownPreviewSearchFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {markdownPreviewSearchStates.map((state) => <Preview state={state} />)}
    </View>
  );
}
