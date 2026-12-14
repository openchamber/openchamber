import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect } from "react";

import { TrackerSessionComments } from "@/components/sections/integrations/TrackerSessionComments";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import {
  trackerSessionCommentsFixtureAPI,
  trackerSessionCommentsStates,
  type TrackerSessionCommentsState,
} from "../../../src/ui/tracker-session-comments.states";

function tag(root: HTMLElement) {
  for (const { id } of trackerSessionCommentsStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const content = frame?.firstElementChild;
    content?.setAttribute("data-testid", id);
    const toggle = content?.querySelector('[role="switch"]');
    toggle?.setAttribute("data-testid", `${id}-switch`);
    toggle?.firstElementChild?.setAttribute("data-testid", `${id}-switch-thumb`);
    const info = content?.querySelector('button[aria-expanded]');
    info?.setAttribute("data-testid", `${id}-info`);
    if (info?.getAttribute("aria-expanded") === "true") {
      document.querySelector('[data-slot="tooltip-content"]:not([data-ending-style])')
        ?.setAttribute("data-testid", `${id}-hint`);
    }
  }
}

function TrackerTags() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const observer = new MutationObserver(() => tag(root));
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-expanded"],
    });
    tag(root);
    return () => observer.disconnect();
  }, []);
  return null;
}

function TrackerFrame({ state }: { state: TrackerSessionCommentsState }) {
  const { id, width, direction, props } = state;
  const trackers = trackerSessionCommentsFixtureAPI(state);
  return (
    <DirectionProvider direction={direction}>
      <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
        <TrackerSessionComments {...props} trackers={trackers} />
      </div>
    </DirectionProvider>
  );
}

export function TrackerSessionCommentsFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: "fr", dictionary: french, loadingLocale: null });
  }, []);

  return (
    <I18nProvider>
      <TrackerTags />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {trackerSessionCommentsStates.map((state) => (
          <TrackerFrame key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
