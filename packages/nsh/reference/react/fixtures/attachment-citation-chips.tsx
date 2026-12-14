import { isValidElement, useState } from "react";

import { glueChipPunctuation, withAttachmentChips } from "@/components/chat/message/parts/attachmentCitationChips";

import { attachmentCitationChipsStates } from "../../../src/ui/attachment-citation-chips.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag } from "./tag";

type State = (typeof attachmentCitationChipsStates)[number];

function CitationState({ state }: { state: State }) {
  const { id, width, direction, text, filenames, citations, glue } = state;
  const [opened, setOpened] = useState<string | null>(null);
  const canOpen = citations.some((citation) => citation.openable)
    ? (filename: string) => citations.some((citation) => citation.openable && citation.filename === filename)
    : undefined;
  const nodes = withAttachmentChips(text, filenames, id, canOpen).map((node) =>
    isValidElement(node) ? <Tag key={node.key} id={String(node.key)}>{node}</Tag> : node
  );

  return (
    <div dir={direction} style={{ width, fontSize: 16, lineHeight: "24px" }}>
      <div
        data-testid={id}
        style={{ minHeight: 24 }}
        onClick={(event) => {
          if (!(event.target instanceof Element)) return;
          const button = event.target.closest("button[data-attachment-open]");
          if (button) setOpened(button.getAttribute("data-attachment-open"));
        }}
      >
        {glue ? glueChipPunctuation(nodes, `${id}-punctuation`) : nodes}
      </div>
      {opened !== null ? <div data-testid={`${id}-opened`}>{opened}</div> : null}
    </div>
  );
}

export function AttachmentCitationChipsFixture() {
  const selected = new URLSearchParams(location.search).get("case");
  const states = attachmentCitationChipsStates.filter(({ id }) => selected === null || selected === id);
  return (
    <LogoProviders>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {states.map((state) => <CitationState key={state.id} state={state} />)}
      </div>
    </LogoProviders>
  );
}
