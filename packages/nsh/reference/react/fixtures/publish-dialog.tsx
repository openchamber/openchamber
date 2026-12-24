import * as React from "react";

import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { PublishDialog } from "@/components/views/git/PublishDialog";
import { I18nProvider } from "@/lib/i18n";

import { publishDialogState } from "../../../src/ui/publish-dialog.states";

const state = publishDialogState(new URLSearchParams(location.search).get("unit") ?? undefined);

function tagDialog(frame: HTMLElement) {
  const id = state.id;
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  popup.setAttribute("data-testid", `${id}-popup`);
  const tag = (selector: string, part: string) => popup.querySelector(selector)?.setAttribute("data-testid", `${id}-${part}`);
  tag('[data-slot="dialog-header"]', "header");
  tag('[data-slot="dialog-title"]', "title");
  tag('[data-slot="dialog-description"]', "description");
  const form = popup.querySelector("form");
  if (!form) return;
  form.setAttribute("data-testid", `${id}-form`);
  const groups = Array.from(form.children).filter((child) => child.matches(".space-y-2"));
  const sync = state.context.action === "sync";
  const [fetchGroup, pushGroup] = sync ? groups : [null, groups[0]];
  fetchGroup?.setAttribute("data-testid", `${id}-fetch`);
  pushGroup?.setAttribute("data-testid", `${id}-push`);
  const fetchTriggers = fetchGroup?.querySelectorAll('[data-slot="select-trigger"]');
  fetchTriggers?.[0]?.setAttribute("data-testid", `${id}-fetch-remote`);
  fetchTriggers?.[1]?.setAttribute("data-testid", `${id}-fetch-branch`);
  pushGroup?.querySelector('[data-slot="select-trigger"]')?.setAttribute("data-testid", `${id}-push-remote`);
  pushGroup?.querySelector('[data-slot="input"]')?.setAttribute("data-testid", `${id}-push-branch`);
  form.querySelector('p[role="status"]')?.setAttribute("data-testid", `${id}-no-grants`);
  tag('[data-slot="dialog-footer"]', "footer");
  const open = popup.querySelector('[data-slot="select-trigger"][aria-expanded="true"]')?.getAttribute("data-testid");
  const list = document.querySelector('[data-slot="select-content"]');
  if (open && list) {
    for (const item of Array.from(list.querySelectorAll('[data-slot="select-item"]'))) {
      const value = (item.textContent ?? "").split(" · ")[0];
      item.setAttribute("data-testid", `${open}-item-${value}`);
    }
    if (!frame.contains(list)) {
      const holder = Array.from(document.body.children).find((child) => child.contains(list));
      if (holder) frame.append(holder);
    }
  }
  const buttons = popup.querySelectorAll('[data-slot="dialog-footer"] button');
  buttons[0]?.setAttribute("data-testid", `${id}-cancel`);
  buttons[1]?.setAttribute("data-testid", `${id}-submit`);
}

export function PublishDialogFixture() {
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    if (!frame) return;
    const run = () => {
      observer.disconnect();
      tagDialog(frame);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, [frame]);
  return (
    <div
      ref={setFrame}
      dir={state.direction}
      style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width: state.frame.width, height: state.frame.height }}
    >
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <PublishDialog context={state.context} onSelect={() => undefined} />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
