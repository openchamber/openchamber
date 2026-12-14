import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import ChatEmptyState from "@/components/chat/ChatEmptyState";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { useThemeSystem } from "@/contexts/useThemeSystem";
import { useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { useGlobalSyncStore } from "@/sync/global-sync-store";

import { chatEmptyStateLocale, chatEmptyStateRows } from "../../../src/ui/chat-empty-state.states";
import { LogoProviders } from "./openchamber-logo";

function ThemedEmptyState({ mutedForeground }: { mutedForeground?: string }) {
  const theme = useThemeSystem();
  if (!mutedForeground) return <ChatEmptyState />;
  const { currentTheme } = theme;
  const { colors } = currentTheme;
  return (
    <ThemeSystemContext.Provider value={{ ...theme, currentTheme: { ...currentTheme, colors: { ...colors, surface: { ...colors.surface, mutedForeground } } } }}>
      <ChatEmptyState />
    </ThemeSystemContext.Provider>
  );
}

export function ChatEmptyStateFixture() {
  const fixture = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    queueMicrotask(() => {
      const frames = fixture.current;
      if (!frames) return;
      const container = document.createElement("div");
      const root = createRoot(container);
      const { locale, dictionary } = useI18nStore.getState();
      const { error } = useGlobalSyncStore.getState();
      try {
        useI18nStore.setState({ locale: chatEmptyStateLocale, dictionary: french });
        for (const { id, props } of chatEmptyStateRows.flat()) {
          useGlobalSyncStore.setState({ error: props.initError });
          flushSync(() => {
            root.render(<LogoProviders><ThemedEmptyState key={id} mutedForeground={props.mutedForeground} /></LogoProviders>);
          });
          const rendered = container.firstElementChild?.cloneNode(true);
          if (!(rendered instanceof HTMLElement)) throw new Error(`Missing React output for ${id}`);
          rendered.dataset.testid = id;
          rendered.querySelector("svg")?.setAttribute("data-testid", `${id}-logo`);
          if (props.initError) {
            const heading = rendered.querySelector(".text-destructive");
            heading?.setAttribute("data-testid", `${id}-error-title`);
            if (props.initError.message) heading?.nextElementSibling?.setAttribute("data-testid", `${id}-detail`);
          } else rendered.querySelector(".text-body-md")?.setAttribute("data-testid", `${id}-prompt`);
          frames.querySelector(`[data-testid="${id}-frame"]`)?.replaceChildren(rendered);
        }
      } finally {
        root.unmount();
        useGlobalSyncStore.setState({ error });
        useI18nStore.setState({ locale, dictionary });
      }
    });
  }, []);

  return (
    <div ref={fixture} lang={chatEmptyStateLocale} style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
      {chatEmptyStateRows.map((row) => (
        <div key={row[0].id} style={{ display: "flex", gap: 12 }}>
          {row.map(({ id, width, height, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }} />
          ))}
        </div>
      ))}
    </div>
  );
}
