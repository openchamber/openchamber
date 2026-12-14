import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import {
  ExportSafeImage,
  ExportSafeSource,
  ExportSafeVideo,
  MarkdownBodyParagraph,
  MarkdownListItem,
  MarkdownStrong,
  MarkdownSummary,
} from "../../src/ui/markdown-body-components";
import { markdownBodyComponentsStates } from "../../src/ui/markdown-body-components.states";
import type { MarkdownBodyComponentsState } from "../../src/ui/markdown-body-components.states";

function Summary(props: { id: string; open: boolean; text: string }) {
  const open = signal(props.open);
  return (
    <MarkdownSummary testID={props.id} open={open()} onOpenChange={(next) => open.set(next)}>
      <Text>{props.text}</Text>
    </MarkdownSummary>
  );
}

function render(state: MarkdownBodyComponentsState): JSX.Element {
  switch (state.kind) {
    case "image":
      return <ExportSafeImage testID={state.id} purpose={state.purpose} src={state.src} alt={state.alt} data-oc-media-source={state.mediaSource} />;
    case "video":
      return <ExportSafeVideo testID={state.id} purpose={state.purpose} src={state.src} title={state.title} data-oc-media-source={state.mediaSource} />;
    case "source":
      return <ExportSafeSource testID={state.id} purpose={state.purpose} src={state.src} />;
    case "paragraph":
      return (
        <MarkdownBodyParagraph testID={state.id} purpose={state.purpose} node={state.node}>
          <Text>{state.text}</Text>
        </MarkdownBodyParagraph>
      );
    case "strong":
      return <MarkdownStrong testID={state.id}>{state.text}</MarkdownStrong>;
    case "list-item":
      return (
        <MarkdownListItem testID={state.id}>
          <Text>{state.text}</Text>
        </MarkdownListItem>
      );
    case "summary":
      return <Summary id={state.id} open={state.open} text={state.text} />;
  }
}

export function ExportSafeImageFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground text-[14px] leading-[22px] antialiased">
      {markdownBodyComponentsStates.map((state) => (
        <View testID={`${state.id}-frame`} class="w-[320px]" style={{ direction: "direction" in state ? (state.direction ?? "ltr") : "ltr" }}>
          {render(state)}
        </View>
      ))}
    </View>
  );
}
