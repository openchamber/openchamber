import { useLayoutEffect } from "react";

import { ReceivedPageSender } from "@/components/chat/sharePages/received/ReceivedPageSender";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import { receivedPageSenderFrameHeight, receivedPageSenderLocale, receivedPageSenderStates } from "../../../src/ui/received-page-sender.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of receivedPageSenderStates) {
    const sender = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    const identity = sender?.firstElementChild;
    const warning = identity?.nextElementSibling;
    sender?.setAttribute("data-testid", id);
    identity?.setAttribute("data-testid", `${id}-identity`);
    identity?.firstElementChild?.setAttribute("data-testid", `${id}-label`);
    identity?.lastElementChild?.setAttribute("data-testid", `${id}-badge`);
    warning?.setAttribute("data-testid", `${id}-warning`);
    warning?.firstElementChild?.setAttribute("data-testid", `${id}-icon`);
    warning?.lastElementChild?.setAttribute("data-testid", `${id}-message`);
  }
}

export function ReceivedPageSenderFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: receivedPageSenderLocale, dictionary: french });
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <Tagger apply={tag} />
        {receivedPageSenderStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height: receivedPageSenderFrameHeight }}>
            <ReceivedPageSender {...props} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
