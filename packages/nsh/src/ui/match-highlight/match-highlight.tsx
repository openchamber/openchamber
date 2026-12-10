import { Text } from "nsh";

import type { MatchSegment } from "./match-highlight.states";

export function MatchHighlight(props: { segments: ReadonlyArray<MatchSegment> }) {
  return (
    <>
      {props.segments.map((segment) =>
        segment.matched ? <Text class="rounded-[2px] bg-match-mark text-foreground">{segment.text}</Text> : segment.text,
      )}
    </>
  );
}
