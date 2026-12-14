import { useLayoutEffect, useRef } from "react";

import "@/stores/useDirectoryStore";
import { TooltipProvider } from "@/components/ui/tooltip";
import { IntegrateConflictCard } from "@/components/views/git/IntegrateConflictCard";
import { I18nProvider } from "@/lib/i18n";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { fixtureSessionId, integrateConflictCardStates } from "../../../src/ui/integrate-conflict-card.states";

type Frame = (typeof integrateConflictCardStates)[number];

function tagCard(frame: HTMLDivElement, { id, conflict }: Frame) {
  const card = frame.firstElementChild;
  if (!card) return;
  card.setAttribute("data-testid", id);
  const { finish } = conflict.state;
  const files = conflict.details.unmergedFiles;
  const hasConflicts = !finish && files.length > 0;
  const sections = [
    "branches",
    ...(finish ? ["sessions-held"] : []),
    ...(conflict.message ? ["message"] : []),
    ...(hasConflicts ? ["count", "commit", "files"] : []),
    "actions",
  ];
  sections.forEach((section, index) => card.children[index]?.setAttribute("data-testid", `${id}-${section}`));
  if (hasConflicts) {
    const chips = card.querySelector(`[data-testid="${id}-files"]`);
    Array.from(chips?.children ?? []).forEach((chip, index) => {
      chip.setAttribute("data-testid", index === 6 ? `${id}-more-files` : `${id}-file-${index}`);
    });
  }
  const controls = [...(finish ? [] : ["abort"]), ...(hasConflicts ? ["current", "new"] : []), "continue"];
  card.querySelectorAll("button").forEach((button, index) => {
    button.setAttribute("data-testid", `${id}-${controls[index]}`);
  });
}

export function IntegrateConflictCardFixture() {
  const frames = useRef(new Map<string, HTMLDivElement>());
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    const previousSession = useSessionUIStore.getState().currentSessionId;
    useSessionUIStore.setState({ currentSessionId: fixtureSessionId });
    const pending = new AbortController();
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const directory = url.searchParams.get("directory");
      if (url.pathname === "/api/git/integrate/conflicts") {
        const conflict = integrateConflictCardStates.find((state) => state.conflict.state.repoRoot === directory)?.conflict;
        return Promise.resolve(Response.json(conflict ? [conflict] : []));
      }
      if (url.pathname === "/api/git/integrate/continue") {
        if (integrateConflictCardStates.some((state) => state.acting && directory === state.conflict.state.repoRoot)) {
          return new Promise((_, reject) => {
            pending.signal.addEventListener("abort", () => reject(pending.signal.reason), { once: true });
          });
        }
        return Promise.resolve(Response.json({ kind: "success", moved: 1 }));
      }
      if (url.pathname === "/api/git/integrate/abort") return Promise.resolve(Response.json({ kind: "aborted" }));
      if (url.pathname === "/api/magic-prompts") return Promise.resolve(Response.json({ version: 1, overrides: {} }));
      return originalFetch(input, init);
    };

    for (const state of integrateConflictCardStates) {
      const frame = frames.current.get(state.id);
      if (!frame) continue;
      tagCard(frame, state);
      if (state.acting) frame.querySelector<HTMLButtonElement>(`[data-testid="${state.id}-continue"]`)?.click();
    }

    const fixture = document.getElementById("fixture");
    const observer = new MutationObserver(() => {
      const button = fixture?.querySelector<HTMLButtonElement>(
        '[data-slot="tooltip-trigger"][data-popup-open] button[data-testid]',
      );
      const popup = document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]');
      if (!button?.dataset.testid || !popup) return;
      popup.dataset.testid = `${button.dataset.testid}-tooltip`;
      const portal = [...document.body.children].find((child) => child !== fixture && child.contains(popup));
      if (portal) fixture?.append(portal);
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-popup-open", "data-open"], childList: true, subtree: true });

    return () => {
      observer.disconnect();
      pending.abort();
      window.fetch = originalFetch;
      useSessionUIStore.setState({ currentSessionId: previousSession });
    };
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {[0, 2, 4].map((first) => (
            <div key={first} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
              {integrateConflictCardStates.slice(first, first + 2).map((state) => (
                <div
                  key={state.id}
                  dir={state.direction}
                  data-testid={`${state.id}-frame`}
                  style={{ width: state.width }}
                  ref={(frame) => {
                    if (frame) frames.current.set(state.id, frame);
                    else frames.current.delete(state.id);
                  }}
                >
                  <IntegrateConflictCard conflict={state.conflict} directory={state.conflict.state.repoRoot}
                    onActed={async () => {}} onSettled={() => {}} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
