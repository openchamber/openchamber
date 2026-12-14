import { useLayoutEffect, useState } from "react";

import { FileTreeMoveDialog } from "@/components/layout/sidebarFilesTree/FileTreeMoveDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useUIStore } from "@/stores/useUIStore";

import { fileTreeMoveDialogState, fileTreeMoveDialogStates } from "../../../src/ui/file-tree-move-dialog.states";

function tagDialog(frame: HTMLElement, id: string) {
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  popup.setAttribute("data-testid", id);
  frame.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${id}-backdrop`);
  for (const part of ["header", "title", "description", "footer"]) {
    popup.querySelector(`[data-slot="dialog-${part}"]`)?.setAttribute("data-testid", `${id}-${part}`);
  }
  const footer = popup.querySelector('[data-slot="dialog-footer"]');
  const [preference, actions] = Array.from(footer?.children ?? []);
  preference?.setAttribute("data-testid", `${id}-preference`);
  actions?.setAttribute("data-testid", `${id}-actions`);
  const checkbox = preference?.querySelector('[role="checkbox"]');
  checkbox?.setAttribute("data-testid", `${id}-checkbox`);
  const mark = checkbox?.querySelector("svg");
  if (checkbox?.getAttribute("aria-checked") === "true") mark?.setAttribute("data-testid", `${id}-checkbox-mark`);
  else mark?.removeAttribute("data-testid");
  const [cancel, confirm] = Array.from(actions?.querySelectorAll("button") ?? []);
  cancel?.setAttribute("data-testid", `${id}-cancel`);
  confirm?.setAttribute("data-testid", `${id}-confirm`);
}

function FileTreeMoveDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = fileTreeMoveDialogState(params.get("state") ?? params.get("unit") ?? undefined);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [pendingMove, setPendingMove] = useState(state.props.pendingMove);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    useUIStore.setState({ confirmFileTreeMove: state.confirmFileTreeMove });
    const store = useI18nStore.getState();
    if (store.locale === state.locale) {
      setReady(true);
      return;
    }
    let mounted = true;
    void store.setLocale(state.locale).then((applied) => {
      if (mounted && applied) setReady(true);
    });
    return () => { mounted = false; };
  }, [state]);

  useLayoutEffect(() => {
    if (!frame || !ready) return;
    const tag = () => tagDialog(frame, state.id);
    const observer = new MutationObserver(tag);
    observer.observe(frame, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked"] });
    tag();
    return () => observer.disconnect();
  }, [frame, ready, state]);

  return (
    <div ref={setFrame} dir={state.direction} style={{ width: "100vw", height: "100vh", position: "relative", transform: "translateZ(0)", overflow: "hidden" }}>
      {frame && ready ? (
        <>
          <div data-testid={`${state.id}-frame`} style={{ width: "100%", height: "100%" }} />
          <I18nProvider>
            <OverlayContainerContext.Provider value={frame}>
              <FileTreeMoveDialog
                root={state.props.root}
                pendingMove={pendingMove}
                onCancel={() => setPendingMove(null)}
                onConfirm={() => setPendingMove(null)}
              />
            </OverlayContainerContext.Provider>
          </I18nProvider>
        </>
      ) : null}
    </div>
  );
}

export const fileTreeMoveDialogFixtures = fileTreeMoveDialogStates.map(({ id }) => [id, FileTreeMoveDialogFixture] as const);
