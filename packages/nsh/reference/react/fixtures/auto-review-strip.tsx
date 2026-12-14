import { useLayoutEffect, useRef, useState } from "react";

import { AutoReviewStrip } from "@/components/chat/AutoReviewStrip";
import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useAutoReviewStore } from "@/stores/useAutoReviewStore";
import { useUIStore } from "@/stores/useUIStore";

import { autoReviewStripStates } from "../../../src/ui/auto-review-strip.states";

type State = (typeof autoReviewStripStates)[number];

function ReviewCase({ state }: { state: State }) {
  const { id, width, direction, run, defaultUnfolded } = state;
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (defaultUnfolded) frame.current?.querySelector<HTMLButtonElement>("button[aria-expanded=false]")?.click();
  }, [defaultUnfolded]);

  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <ChatColumnSessionContext.Provider value={{ sessionId: run?.originalSessionID ?? null, directory: run?.directory ?? null }}>
        <AutoReviewStrip />
      </ChatColumnSessionContext.Provider>
    </div>
  );
}

function tagReviewParts() {
  const fixture = document.getElementById("fixture");
  if (!fixture) return;
  for (const { id, run } of autoReviewStripStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"] > [role=status]`);
    if (!root || !run) continue;

    root.setAttribute("data-testid", id);
    const row = run.status === "running" ? root : root.firstElementChild;
    row?.querySelector("span.truncate")?.setAttribute("data-testid", `${id}-label`);
    const buttons = row?.querySelectorAll("button");
    const removeAction = run.status === "running" ? "stop" : "dismiss";
    const parts = buttons?.length === 3 ? ["disclosure", "open", removeAction] : ["open", removeAction];
    buttons?.forEach((button, index) => {
      const part = `${id}-${parts[index]}`;
      button.setAttribute("data-testid", part);
      const controls = button.getAttribute("aria-controls");
      if (controls) document.getElementById(controls)?.setAttribute("data-testid", `${id}-dispute`);

      const description = button.getAttribute("aria-describedby");
      const tooltip = description ? document.getElementById(description) : null;
      if (!tooltip) return;
      tooltip.setAttribute("data-testid", `${part}-tooltip`);
      let portal = tooltip;
      while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
        portal = portal.parentElement;
      }
      if (portal.parentElement === document.body) fixture.append(portal);
    });
  }
}

function ReviewCases() {
  const { label, locale, setLocale } = useI18n();
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const { runs, removeRun } = useAutoReviewStore.getState();
    const { openContextPanelTab } = useUIStore.getState();
    useAutoReviewStore.setState({
      runs: Object.fromEntries(autoReviewStripStates.flatMap(({ run }) => run ? [[`\n${run.originalSessionID}`, run]] : [])),
      removeRun: async (sessionID) => {
        const next = { ...useAutoReviewStore.getState().runs };
        delete next[`\n${sessionID}`];
        useAutoReviewStore.setState({ runs: next });
      },
    });
    useUIStore.setState({ openContextPanelTab: () => undefined });
    setReady(true);

    const observer = new MutationObserver(tagReviewParts);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby", "aria-controls"] });
    return () => {
      observer.disconnect();
      useAutoReviewStore.setState({ runs, removeRun });
      useUIStore.setState({ openContextPanelTab });
    };
  }, []);

  if (!ready) return null;
  const groups = [autoReviewStripStates.slice(0, 7), autoReviewStripStates.slice(7)];
  return (
    <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "48px 16px 16px" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
        {groups.map((group) => (
          <div key={group[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {group.map((state) => <ReviewCase key={state.id} state={state} />)}
          </div>
        ))}
      </div>
      <button
        type="button"
        data-testid={locale === "ar" ? "auto-review-strip-arabic-ready" : "auto-review-strip-arabic"}
        onClick={() => void setLocale("ar")}
        style={{ width: 96, height: 28, fontSize: 14, lineHeight: "20px" }}
      >
        {label("ar")}
      </button>
    </div>
  );
}

export function AutoReviewStripFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <ReviewCases />
      </TooltipProvider>
    </I18nProvider>
  );
}
