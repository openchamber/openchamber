import { useLayoutEffect, useRef, useState } from "react";

import { PlanConflictDialog } from "@/components/sections/account/storage/PlanConflictDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { StorageRequestError } from "@/lib/account/storage";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { planConflictBackend, planConflictDialogState, planConflictTarget } from "../../../src/ui/plan-conflict-dialog.states";
import type { PlanConflictDialogState } from "../../../src/ui/plan-conflict-dialog.states";
import { Tagger } from "./tag";

function tagDialog(root: HTMLElement, id: string) {
  const tag = (element: Element | null | undefined, part?: string) => {
    if (element) element.setAttribute("data-testid", part ? `${id}-${part}` : id);
  };
  const popup = root.querySelector('[data-slot="dialog-content"]');
  tag(popup);
  tag(root.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
  tag(root.querySelector("[data-sonner-toast]"), "notice");
  if (!popup) return;

  tag(popup.querySelector('[data-slot="dialog-title"]'), "title");
  tag(popup.querySelector('[data-slot="dialog-description"]'), "description");
  tag(popup.querySelector('[data-slot="dialog-close"]'), "close");
  const footer = popup.querySelector('[data-slot="dialog-footer"]');
  tag(footer?.children[0], "cancel");
  tag(footer?.children[1], "resolve");
  const status = popup.querySelector(":scope > p");
  tag(status, id.endsWith("-gone") ? "gone" : "loading");
  const group = popup.querySelector(":scope > div.space-y-2");
  if (!group) return;
  const [part, versions, controls] = [...group.children];
  tag(part, "part");
  tag(versions.children[0], "local");
  tag(versions.children[1], "remote");
  tag(versions.children[0]?.querySelector("pre"), "local-preview");
  tag(versions.children[1]?.querySelector("pre"), "remote-preview");
  tag(controls.children[0], "both");
  tag(controls.children[1], "previous");
  tag(controls.children[2], "next");
}

function PlanConflictFrame({ state }: { state: PlanConflictDialogState }) {
  const { locale, direction, t } = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(!state.closed);
  const finish = useRef<(() => void) | null>(null);
  const [backend] = useState(() => planConflictBackend(state, async () => {
    if (state.resolve === "pending") return new Promise<{ ok: boolean }>(() => {});
    if (state.resolve === "late") return new Promise<{ ok: boolean }>((complete) => {
      finish.current = () => { finish.current = null; complete({ ok: true }); };
    });
    if (state.resolve === "changed") throw new StorageRequestError("conflict_changed", "Changed");
    if (state.resolve === "failed") throw new Error("Failed");
    return { ok: true };
  }));
  useLayoutEffect(() => {
    if (state.locale !== "ar") return;
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "ar", dictionary: arabic });
    return () => useI18nStore.setState({ locale, dictionary });
  }, [state.locale]);

  return (
    <div ref={setFrame} dir={direction}
      className={state.width < 1280 || state.locale === "ar" ? "@container" : undefined}
      style={{ position: "relative", transform: "translateZ(0)", width: state.width, maxWidth: "100%", height: "100vh", marginInline: "auto" }}>
      {frame && locale === state.locale ? (
        <OverlayContainerContext.Provider value={frame}>
          <Tagger apply={(root) => tagDialog(root, state.id)} />
          {open ? null : (
            <div style={{ padding: 16 }}>
              <Button data-testid={`${state.id}-open`} onClick={() => { setOpen(true); finish.current?.(); }}>{t("settings.account.storage.conflict.open")}</Button>
            </div>
          )}
          <PlanConflictDialog backend={backend} target={open ? planConflictTarget(state) : null} onClose={() => setOpen(false)} />
          <Toaster />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function PlanConflictDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = planConflictDialogState(params.get("state") ?? params.get("unit") ?? "");
  return <I18nProvider><PlanConflictFrame state={state} /></I18nProvider>;
}
