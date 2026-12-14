import { useEffect, useLayoutEffect, useState } from "react";

import { InstallConflictsDialog } from "@/components/sections/skills/catalog/InstallConflictsDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { conflictsDialogState, replacementConflicts } from "../../../src/ui/install-conflicts-dialog.states";

function tagDialog(root: HTMLElement, id: string) {
  const tag = (element: Element | null | undefined, testID: string) => element?.setAttribute("data-testid", testID);
  const dialog = root.querySelector('[data-slot="dialog-content"]');
  tag(dialog, id);
  tag(root.querySelector('[data-slot="dialog-overlay"]'), `${id}-backdrop`);
  if (!dialog) return;

  tag(dialog.querySelector('[data-slot="dialog-title"]'), `${id}-title`);
  tag(dialog.querySelector('[data-slot="dialog-description"]'), `${id}-description`);
  tag(dialog.querySelector(".typography-meta:not([data-slot])"), `${id}-count`);
  const [skip, overwrite] = dialog.querySelectorAll('[data-size="xs"]');
  const [cancel, confirm] = dialog.querySelectorAll('[data-slot="dialog-footer"] button');
  tag(skip, `${id}-skip-all`);
  tag(overwrite, `${id}-overwrite-all`);
  tag(cancel, `${id}-cancel`);
  tag(confirm, `${id}-continue`);

  dialog.querySelectorAll('[data-slot="select-item"][data-testid]').forEach((item) => item.removeAttribute("data-testid"));
  dialog.querySelectorAll('[data-slot="select-trigger"]').forEach((trigger, index) => {
    const row = `${id}-row-${index + 1}`;
    const decision = `${row}-decision`;
    const rowElement = trigger.parentElement;
    tag(rowElement, row);
    tag(rowElement?.querySelector(".typography-ui-label.truncate"), `${row}-name`);
    tag(rowElement?.querySelector(".typography-micro"), `${row}-location`);
    tag(trigger, decision);
    const listID = trigger.getAttribute("aria-controls");
    if (!listID || trigger.getAttribute("aria-expanded") !== "true") return;
    const list = root.ownerDocument.getElementById(listID);
    const [skipOption, overwriteOption] = list?.querySelectorAll('[data-slot="select-item"]') ?? [];
    tag(skipOption, `${decision}-item-skip`);
    tag(overwriteOption, `${decision}-item-overwrite`);
  });
}

function DialogFrame({ state, refreshOnConfirm }: { state: ReturnType<typeof conflictsDialogState>; refreshOnConfirm: boolean }) {
  const { locale, t } = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(state.props.open);
  const [conflicts, setConflicts] = useState(state.props.conflicts);
  useEffect(() => {
    void useI18nStore.getState().setLocale(state.locale);
  }, [state.locale]);
  useLayoutEffect(() => {
    if (!frame) return;
    const apply = () => tagDialog(frame, state.id);
    const observer = new MutationObserver(apply);
    observer.observe(frame, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-controls", "aria-expanded"] });
    apply();
    return () => observer.disconnect();
  }, [frame, state.id]);

  return (
    <div ref={setFrame} dir={state.direction} style={{ position: "relative", transform: "translateZ(0)", width: "100vw", height: "100vh" }}>
      {frame && locale === state.locale ? (
        <OverlayContainerContext.Provider value={frame}>
          {!open && (
            <div style={{ display: "flex", padding: 16 }}>
              <Button data-testid={`${state.id}-open`} onClick={() => setOpen(true)}>
                {t("settings.skills.catalog.conflicts.title")}
              </Button>
            </div>
          )}
          <InstallConflictsDialog
            open={open}
            conflicts={conflicts}
            onOpenChange={setOpen}
            onConfirm={() => {
              if (refreshOnConfirm) setConflicts(replacementConflicts);
            }}
          />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function InstallConflictsDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = conflictsDialogState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || ""));
  return (
    <I18nProvider>
      <DialogFrame state={state} refreshOnConfirm={params.get("refreshOnConfirm") === "true"} />
    </I18nProvider>
  );
}
