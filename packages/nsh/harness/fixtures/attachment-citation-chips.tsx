import { host, platform, signal, Text, View } from "nsh";

import { glueChipPunctuation, withAttachmentChips } from "../../src/ui/attachment-citation-chips";
import { attachmentCitationChipsStates } from "../../src/ui/attachment-citation-chips.states";
import { probe } from "../probe";

type State = (typeof attachmentCitationChipsStates)[number];

function CitationState({ state }: { state: State }) {
  const { id, width, direction, text, filenames, citations, glue } = state;
  const opened = signal<string | null>(null);
  const canOpen = citations.some((citation) => citation.openable)
    ? (filename: string) => citations.some((citation) => citation.openable && citation.filename === filename)
    : undefined;
  const nodes = withAttachmentChips(text, filenames, id, canOpen, {
    attachmentCitationRanges: citations,
    onOpenAttachment: (filename) => {
      probe(`${id}:open:${filename}`)();
      opened.set(filename);
    },
  });

  return (
    <View style={{ width, direction }}>
      <Text testID={id} class="min-h-6 text-[16px] leading-[24px]">
        {glue ? glueChipPunctuation(nodes, `${id}-punctuation`) : nodes}
      </Text>
      {opened() !== null ? <Text testID={`${id}-opened`} class="text-[16px] leading-[24px]">{opened()}</Text> : null}
    </View>
  );
}

export function AttachmentCitationChipsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = host.params.case;
  const states = attachmentCitationChipsStates.filter(({ id }) => selected === undefined || selected === id);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map((state) => <CitationState state={state} />)}
    </View>
  );
}
