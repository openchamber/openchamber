import { useLayoutEffect, useRef } from "react";

import { MessageSelectionMark } from "@/components/chat/messageSelection/MessageSelectionMark";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { useMessageSelectionStore, useMessageUnitSelected } from "@/stores/useMessageSelectionStore";

import { messageSelectionMarkStates, selectionFixtureSession } from "../../../src/ui/message-selection-mark.states";

function MarkFrame({ state }: { state: (typeof messageSelectionMarkStates)[number] }) {
  const { id, width, direction, props } = state;
  const host = useRef<HTMLDivElement>(null);
  const selected = useMessageUnitSelected(props.sessionId, props.unitKey);
  useLayoutEffect(() => {
    const mark = host.current?.querySelector(".oc-message-selection-mark");
    mark?.setAttribute("data-testid", id);
    const checkbox = mark?.querySelector('[role="checkbox"]');
    checkbox?.setAttribute("data-testid", `${id}-checkbox`);
    const glyph = checkbox?.querySelector("svg");
    if (selected) glyph?.setAttribute("data-testid", `${id}-checkbox-mark`);
    else glyph?.removeAttribute("data-testid");
  }, [id, selected]);
  return (
    <div dir={direction} data-testid={`${id}-frame`} className="h-9 ps-10" style={{ width }}>
      <div ref={host} className="relative h-full">
        <MessageSelectionMark {...props} />
      </div>
    </div>
  );
}

export function MessageSelectionMarkFixture() {
  useLayoutEffect(() => {
    const keys = new Set(messageSelectionMarkStates.flatMap(({ props, selected }) =>
      selected && props.unitKey ? [props.unitKey] : [],
    ));
    useMessageSelectionStore.setState({
      selection: { id: 1, sessionId: selectionFixtureSession, anchor: "answer:first-turn", keys },
    });
    useI18nStore.setState({ locale: "ar", dictionary: arabic });
  }, []);
  return (
    <I18nProvider>
      <div data-message-selecting="" dir="ltr" className="flex flex-col items-start gap-2 p-4">
        {messageSelectionMarkStates.map((state) => <MarkFrame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
