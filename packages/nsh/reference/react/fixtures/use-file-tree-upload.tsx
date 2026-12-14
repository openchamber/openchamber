import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { useFileTreeUpload } from "@/components/views/files/useFileTreeUpload";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { FilesystemError } from "@/lib/api/files-errors";
import type { FilesystemErrorReason } from "@/lib/api/files-errors";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { createWebAPIs } from "../../../../web/src/api";
import { fileTreeUploadStates, uploadFixtureResult, uploadNames, uploadPendingNames, uploadRoot, uploadStateOf } from "../../../src/ui/use-file-tree-upload.states";
import { Tagger } from "./tag";

type UploadState = ReturnType<typeof uploadStateOf>;

const makeFiles = (names: readonly string[]) => names.map((name) => new File(["sample"], name));
const refreshDirectory = async () => {};

function makeError(reason: FilesystemErrorReason, maxBytes?: number) {
  return new FilesystemError("Upload failed", { reason, maxBytes, status: reason === "unknown" ? 403 : undefined });
}

function UploadControls({ state }: { state: UploadState }) {
  const { t } = useI18n();
  const { canUpload, uploadingDirectory, uploadElements, uploadFiles } = useFileTreeUpload({ root: uploadRoot, refreshDirectory });
  const { directory, id } = state;
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (started) return;
    setStarted(true);
    const start = async () => {
      await uploadFiles(directory, makeFiles(state.initial.map(({ name }) => name)));
      if (state.busy) void uploadFiles(directory, makeFiles(uploadPendingNames));
    };
    void start();
  }, [directory, started, state, uploadFiles]);

  return (
    <>
      {canUpload ? (
        <Button data-testid={`${id}-choose`} variant="outline" disabled={uploadingDirectory !== null}
          onClick={() => void uploadFiles(directory, makeFiles(uploadNames))}>
          {t("sidebarFilesTree.actions.uploadFilesTitle")}
        </Button>
      ) : null}
      {uploadElements}
    </>
  );
}

function FileTreeUploadFrame({ state }: { state: UploadState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [apis] = useState(() => {
    const web = createWebAPIs();
    return {
      ...web,
      files: {
        ...web.files,
        uploadFile: state.unavailable ? undefined : (path: string, file: Blob, options?: { overwrite?: boolean }) =>
          uploadFixtureResult(state, path, file instanceof File ? file.name : "", options?.overwrite === true, makeError),
      },
    };
  });

  useEffect(() => {
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = state.bottomSheet ? "mobile" : "desktop";
    if (state.locale === "en") setReady(true);
    else void useI18nStore.getState().setLocale(state.locale).then(setReady);
    return () => { window.__OPENCHAMBER_SURFACE__ = previousSurface; };
  }, [state.bottomSheet, state.locale]);

  const tag = (root: HTMLElement) => {
    const set = (element: Element | null | undefined, part: string) => {
      element?.setAttribute("data-testid", `${state.id}-${part}`);
    };
    const popup = root.querySelector('[data-slot="dialog-content"]');
    if (popup) {
      set(root.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
      set(popup, "popup");
      for (const part of ["header", "title", "description", "footer"]) {
        set(popup.querySelector(`[data-slot="dialog-${part}"]`), part);
      }
      const scroller = popup.querySelector(".overlay-scrollbar-wrapper");
      set(scroller, "files");
      const rows = scroller?.querySelector(".overlay-scrollbar-target")?.children;
      Array.from(rows ?? []).forEach((row, index) => set(row, `file-${index + 1}`));
      const actions = popup.querySelectorAll('[data-slot="dialog-footer"] button');
      set(actions[0], "cancel");
      set(actions[1], "replace");
      const close = popup.querySelector('[data-slot="dialog-close"]');
      const closeLabel = close?.querySelector(".sr-only");
      if (closeLabel?.textContent) {
        close?.setAttribute("aria-label", closeLabel.textContent);
        closeLabel.setAttribute("hidden", "");
      }
    }

    root.querySelectorAll("[data-sonner-toast]").forEach((item, index) => {
      const notice = index === 0 ? "notice" : `notice-${index + 1}`;
      set(item, notice);
      set(item.querySelector("[data-title]"), `${notice}-title`);
      set(item.querySelector("[data-description]"), `${notice}-description`);
      set(item.querySelector("[data-button]"), `${notice}-action`);
      set(item.querySelector("[data-close-button]"), `${notice}-close`);
    });
  };

  return (
    <div
      ref={setFrame}
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      className="relative overflow-hidden bg-background p-4 text-foreground"
      style={{ width: "100vw", height: "100vh", transform: "translateZ(0)" }}
    >
      {frame && ready ? (
        <I18nProvider>
          <RuntimeAPIContext.Provider value={apis}>
            <OverlayContainerContext.Provider value={frame}>
              <Toaster />
              <Tagger apply={tag} />
              <UploadControls state={state} />
            </OverlayContainerContext.Provider>
          </RuntimeAPIContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}

export const fileTreeUploadFixtures = fileTreeUploadStates.map((state) => [
  state.id,
  () => <FileTreeUploadFrame state={state} />,
] as const);
