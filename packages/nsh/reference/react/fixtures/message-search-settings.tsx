import { useLayoutEffect, useRef, useState } from "react";

import { MessageSearchSettings } from "@/components/sections/openchamber/MessageSearchSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { messageSearchFixtureServer, messageSearchSettingsState } from "../../../src/ui/message-search-settings.states";

function stateFromLocation() {
  const query = new URLSearchParams(location.search);
  return messageSearchSettingsState(location.hash.slice(1) || query.get("state") || query.get("unit") || undefined);
}

export function MessageSearchSettingsFixture() {
  const [entry, setEntry] = useState(stateFromLocation);
  useLayoutEffect(() => {
    const select = () => setEntry(stateFromLocation());
    window.addEventListener("hashchange", select);
    return () => window.removeEventListener("hashchange", select);
  }, []);
  return <SettingsCase key={entry.id} entry={entry} />;
}

function SettingsCase({ entry }: { entry: ReturnType<typeof stateFromLocation> }) {
  const frame = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const server = messageSearchFixtureServer(entry);
    const { messageSearchEnabled, setMessageSearchEnabled } = useUIStore.getState();
    useUIStore.setState({
      messageSearchEnabled: entry.props.messageSearchEnabled,
      setMessageSearchEnabled: (enabled) => {
        server.toggle(enabled);
        useUIStore.setState({ messageSearchEnabled: enabled });
      },
    });

    const originalFetch = window.fetch;
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
      try {
        if (path.endsWith("/message-search/status")) return Response.json(await server.read());
        if (path.endsWith("/message-search/index") && init?.method === "DELETE") {
          return Response.json(await server.remove(useUIStore.getState().messageSearchEnabled));
        }
      } catch {
        return new Response(null, { status: 500 });
      }
      return originalFetch.call(window, input, init);
    };

    let active = true;
    void useI18nStore.getState().setLocale(entry.locale).then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
      window.fetch = originalFetch;
      useUIStore.setState({ messageSearchEnabled, setMessageSearchEnabled });
    };
  }, [entry]);

  useLayoutEffect(() => {
    const root = frame.current;
    if (!root || !ready) return;
    let started = false;
    const tag = (element: Element | null, part: string) => element?.setAttribute("data-testid", `${entry.id}-${part}`);
    const apply = () => {
      tag(root.querySelector("[data-settings-item='chat.message-search-enabled']"), "row");
      tag(root.querySelector("[role='checkbox']"), "checkbox");
      tag(root.querySelector("[data-slot='tooltip-trigger']"), "info");
      tag(root.querySelector("[aria-live='polite']"), "status");
      tag(document.querySelector("[data-slot='tooltip-content']:not([data-closed])"), "hint");
      const button = root.querySelector<HTMLButtonElement>("button:not([data-slot='tooltip-trigger'])");
      tag(button, "action");
      if (entry.props.working && !started && button && !button.disabled) {
        started = true;
        button.click();
      }
    };
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    apply();
    return () => observer.disconnect();
  }, [entry, ready]);

  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div dir="ltr" style={{ display: "flex", padding: 16 }}>
          <div className="@container" ref={frame} data-testid={`${entry.id}-frame`} dir={entry.direction} style={{ width: entry.width }}>
            <MessageSearchSettings />
          </div>
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
