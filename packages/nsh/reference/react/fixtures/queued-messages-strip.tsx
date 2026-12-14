import { useLayoutEffect, useState } from "react";

import { QueuedMessagesStrip } from "@/components/chat/QueuedMessagesStrip";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { Button } from "@/components/ui/button";
import { getMessageQueueKey, useMessageQueueStore } from "@/stores/messageQueueStore";
import { useUIStore } from "@/stores/useUIStore";

import { queuedMessagesStripStates } from "../../../src/ui/queued-messages-strip.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagRow = (row: Element, id: string, message: (typeof queuedMessagesStripStates)[number]["messages"][number], composerAgentName: string | null | undefined, lead: "lead" | "handle") => {
  const parts = [...row.children];
  let index = 0;
  tag(parts[index++], lead === "lead" ? `${id}-lead` : `${id}-handle`);
  if (message.goal) tag(parts[index++], `${id}-goal`);
  tag(parts[index++], `${id}-text`);
  const agent = message.sendConfig?.agent;
  if (agent && agent !== composerAgentName) tag(parts[index++], `${id}-agent`);
  if (!message.scheduledTask) {
    tag(parts[index++], `${id}-edit`);
    tag(parts[index++], `${id}-send`);
  }
  tag(parts[index++], `${id}-remove`);
};

const tagAll = (fixture: HTMLElement) => {
  for (const state of queuedMessagesStripStates) {
    const root = fixture.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    tag(root, state.id);
    const first = state.messages[0];
    if (state.messages.length === 1 && first) {
      tagRow(root, `${state.id}-row-${first.id}`, first, state.props.composerAgentName, "lead");
      continue;
    }
    tag(root.firstElementChild?.firstElementChild, `${state.id}-header`);
    const rows = [...root.querySelectorAll(".oc-composer-row")].filter((row) => row.classList.contains("pe-1.5"));
    rows.forEach((row, index) => {
      const message = state.messages[index];
      if (!message) return;
      const rowID = `${state.id}-row-${message.id}`;
      tag(row, rowID);
      tagRow(row, rowID, message, state.props.composerAgentName, "handle");
    });
  }
};

export function QueuedMessagesStripFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useUIStore.setState({ messageQueueExpanded: false });
    useConnectionRecoveryStore.setState({ actionsUnavailable: false });
    useMessageQueueStore.setState({
      queuedMessages: Object.fromEntries(
        queuedMessagesStripStates.flatMap((state) => (state.props.target ? [[getMessageQueueKey(state.props.target), [...state.messages]]] : [])),
      ),
    });
    setReady(true);
  }, []);
  return (
    <LogoProviders>
      <Tagger apply={tagAll} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <Button
          data-testid="queued-fixture-offline"
          variant="outline"
          size="xs"
          onClick={() => useConnectionRecoveryStore.setState((state) => ({ actionsUnavailable: !state.actionsUnavailable }))}
        >
          offline
        </Button>
        {queuedMessagesStripStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            {ready ? <QueuedMessagesStrip {...props} onEditMessage={() => undefined} onSendMessage={() => undefined} /> : null}
          </div>
        ))}
      </div>
    </LogoProviders>
  );
}
