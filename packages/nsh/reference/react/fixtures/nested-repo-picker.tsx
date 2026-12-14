import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { NestedRepoPicker } from "@/components/views/git/NestedRepoPicker";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";

import { nestedRepoPickerStates } from "../../../src/ui/nested-repo-picker.states";
import type { NestedRepoPickerState } from "../../../src/ui/nested-repo-picker.states";

function tagPicker(frame: HTMLElement, state: NestedRepoPickerState) {
  const trigger = frame.querySelector<HTMLButtonElement>("[data-git-header-repository]");
  if (!trigger) return;
  trigger.dataset.testid = state.id;
  const listId = trigger.getAttribute("aria-controls");
  const list = listId ? document.getElementById(listId) : null;
  list?.setAttribute("dir", state.direction);
  list?.querySelectorAll<HTMLElement>('[role="option"]').forEach((row, index) => {
    row.dataset.testid = `${state.id}-item-${state.props.repositories[index]}`;
  });
}

function PickerFrame({ state }: { state: NestedRepoPickerState }) {
  const [selectedRepository, selectRepository] = useState(state.props.selectedRepository);
  return (
    <div data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width }}>
      <DirectionProvider direction={state.direction}>
        <NestedRepoPicker {...state.props} selectedRepository={selectedRepository} onSelectRepository={selectRepository} />
      </DirectionProvider>
    </div>
  );
}

export function NestedRepoPickerFixture() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "ar", dictionary: dict });
    const frame = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}-frame"]`);
    const update = () => {
      for (const state of nestedRepoPickerStates) {
        const node = frame(state.id);
        if (node) tagPicker(node, state);
      }
      const tooltip = document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]');
      const owner = root.querySelector<HTMLElement>("[data-git-header-repository]:hover")
        ?? root.querySelector<HTMLElement>("[data-git-header-repository]:focus-visible");
      if (tooltip && owner?.dataset.testid) {
        tooltip.dataset.testid = `${owner.dataset.testid}-tooltip`;
        tooltip.dir = owner.closest("[dir]")?.getAttribute("dir") ?? "ltr";
      }
    };
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-controls", "data-open"],
    });
    update();
    for (const state of nestedRepoPickerStates) {
      if (state.initiallyOpen) frame(state.id)?.querySelector("button")?.click();
    }
    return () => {
      observer.disconnect();
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "16px 16px 112px" }}>
          {nestedRepoPickerStates.map((state) => <PickerFrame key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
