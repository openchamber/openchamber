import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { SourceBoardVotes } from "../../src/ui/source-board-votes";
import { sourceBoardVotesStates, VOTES_LOCALE } from "../../src/ui/source-board-votes.states";
import { probe } from "../probe";

function Frame({ id, width, direction, props }: (typeof sourceBoardVotesStates)[number]) {
  const votes = signal(props.votes);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SourceBoardVotes
        {...props}
        testID={id}
        votes={votes()}
        onChange={(next) => {
          probe(`${id}:onChange`)();
          probe(`${id}:votes:${JSON.stringify(next)}`)();
          votes.set(next);
        }}
      />
    </View>
  );
}

export function SourceBoardVotesFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(VOTES_LOCALE);
  return () => locale() === VOTES_LOCALE ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-8 py-12 text-foreground antialiased" style={{ direction: "ltr" }}>
      {sourceBoardVotesStates.map((state) => <Frame {...state} />)}
    </View>
  ) : null;
}
