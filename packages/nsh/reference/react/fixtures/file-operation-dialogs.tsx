import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Dialogs } from "@/components/views/files/view/FileOperationDialogs";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { FILE_OPERATION_FRAME_HEIGHT, fileOperationDialogFrames, fileOperationDialogsStates } from "../../../src/ui/file-operation-dialogs.states";
import { Tagger } from "./tag";

type Frame = ReturnType<typeof fileOperationDialogFrames>["frames"][number];

function tag(root: HTMLElement) {
  for (const frame of root.querySelectorAll<HTMLElement>("[data-file-operation-frame]")) {
    const id = frame.dataset.fileOperationFrame;
    const popup = frame.querySelector('[data-slot="dialog-content"]');
    popup?.setAttribute("data-testid", id ?? "");
    for (const part of ["header", "title", "description", "footer"]) {
      popup?.querySelector(`[data-slot="dialog-${part}"]`)?.setAttribute("data-testid", `${id}-${part}`);
    }
    frame.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${id}-backdrop`);
    popup?.querySelector('[data-slot="input"]')?.setAttribute("data-testid", `${id}-input`);
    const [cancel, confirm] = popup?.querySelectorAll('[data-slot="dialog-footer"] > button') ?? [];
    cancel?.setAttribute("data-testid", `${id}-cancel`);
    confirm?.setAttribute("data-testid", `${id}-confirm`);
    confirm?.querySelector("svg")?.setAttribute("data-testid", `${id}-spinner`);
    const close = popup?.querySelector('[data-slot="dialog-close"]');
    const closeLabel = close?.querySelector<HTMLElement>(".sr-only");
    if (closeLabel?.textContent) {
      close?.setAttribute("aria-label", closeLabel.textContent);
      closeLabel.hidden = true;
    }
  }
}

function DialogFrame({ frame, interactive }: { frame: Frame; interactive: boolean }) {
  const { id, width, left, top, direction, props } = frame;
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [activeDialog, setActiveDialog] = useState(props.activeDialog);
  const [input, setInput] = useState(props.dialogInputValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const originalDialog = props.activeDialog ?? "createFile";
  const { t } = useI18n();

  return (
    <div
      data-testid={`${id}-frame`}
      data-file-operation-frame={id}
      ref={setContainer}
      dir={direction}
      style={{ position: "absolute", transform: "translateZ(0)", overflow: "hidden", left, top, width, height: FILE_OPERATION_FRAME_HEIGHT }}
    >
      {interactive ? (
        <div style={{ padding: 8 }}>
          <Button
            data-testid={`${id}-trigger`}
            onClick={() => {
              setInput(props.dialogInputValue);
              setActiveDialog(originalDialog);
            }}
          >
            {t(`filesView.dialog.${originalDialog}.title`)}
          </Button>
          {activeDialog === null ? <div data-testid={`${id}-closed`} style={{ width: 1, height: 1 }} /> : null}
        </div>
      ) : null}
      {container ? (
        <OverlayContainerContext.Provider value={container}>
          <Dialogs
            {...props}
            inputRef={inputRef}
            activeDialog={activeDialog}
            dialogInputValue={input}
            onDialogInputChange={setInput}
            onDialogSubmit={async () => {
              if (!props.isDialogSubmitting && (activeDialog === "delete" || input.trim())) setActiveDialog(null);
            }}
            onClose={() => setActiveDialog(null)}
          />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function DialogsFixture() {
  const requested = new URLSearchParams(location.search).get("case");
  const selected = fileOperationDialogsStates.find(({ id }) => id === requested)?.id;
  const { frames, locale, width, height } = fileOperationDialogFrames(selected);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void useI18nStore.getState().setLocale(locale).then(setReady);
  }, [locale]);

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ position: "relative", width, height }}>
        {ready ? frames.map((frame) => <DialogFrame key={frame.id} frame={frame} interactive={selected !== undefined} />) : null}
      </div>
    </I18nProvider>
  );
}
