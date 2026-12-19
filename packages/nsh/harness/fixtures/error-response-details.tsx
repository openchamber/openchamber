import { cleanup, effect, host, platform, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { ErrorResponseDetails } from "../../src/ui/error-response-details";
import {
  errorResponseDetailsLayout,
  errorResponseDetailsStates,
  type ErrorResponseDetailsState,
} from "../../src/ui/error-response-details.states";
import { useUIStore } from "@/stores/useUIStore";
import { probe } from "../probe";

function ResponseCase(props: { state: ErrorResponseDetailsState; interactive: boolean }) {
  const { id, body: initialBody, clicks, updatedBody, scrollTop } = props.state;
  const body = signal(initialBody);
  if (!props.interactive && updatedBody !== undefined) effect(() => body.set(updatedBody));

  return (
    <View style={{ width: errorResponseDetailsLayout.caseWidth }}>
      <ErrorResponseDetails
        testID={id}
        thumbTestID={scrollTop === undefined ? undefined : `${id}-thumb`}
        body={body()}
        defaultOpen={!props.interactive && clicks === 1}
        scrollRef={props.interactive || !scrollTop ? undefined : (scroll) => setTimeout(() => scroll.scrollTo({ y: scrollTop, animated: false }), 0)}
      />
      {props.interactive && updatedBody !== undefined ? (
        <Button
          testID={`${id}-replace-body`}
          label="Replace response body"
          onPress={() => body.set(updatedBody)}
        />
      ) : null}
    </View>
  );
}

export function ErrorResponseDetailsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const interactive = host.params.interactive === "true";
  const selected = host.params.case;
  const states = selected ? errorResponseDetailsStates.filter(({ id }) => id === selected) : errorResponseDetailsStates;
  const { caseWidth, columns, gap, padding } = errorResponseDetailsLayout;
  const columnCount = selected ? 1 : columns;
  const previous = useUIStore.getState().alwaysShowScrollbars;
  useUIStore.setState({ alwaysShowScrollbars: !interactive });
  cleanup(() => useUIStore.setState({ alwaysShowScrollbars: previous }));

  return (
    <View
      testID="fixture"
      class="self-start flex-row flex-wrap items-start bg-background text-foreground antialiased"
      style={{ width: columnCount * caseWidth + (columnCount - 1) * gap + padding * 2, gap, padding }}
    >
      {states.map((state) => <ResponseCase state={state} interactive={interactive} />)}
    </View>
  );
}
