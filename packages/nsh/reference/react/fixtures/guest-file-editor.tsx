import { useLayoutEffect, useRef, useState } from "react";
import { GuestFileEditor } from "@/components/views/files/GuestFileEditor";
import type { FileCanvasHandle } from "@/components/views/files/fileCanvas";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { guestFileEditorBytes, guestFileEditorStates } from "../../../src/ui/guest-file-editor.states";
import { Tagger } from "./tag";

const tag = (root: HTMLElement) => {
  for (const { id } of guestFileEditorStates) {
    const status = root.querySelector(`[data-testid="${id}-frame"] > [role="status"]`);
    status?.setAttribute("data-testid", id);
    status?.querySelector(":scope > span:last-child")?.setAttribute("data-testid", `${id}-label`);
  }
};

function EditorCase({ id, width, height, direction, bytes, props }: (typeof guestFileEditorStates)[number]) {
  const frame = useRef<HTMLDivElement>(null);
  const editor = useRef<FileCanvasHandle>(null);
  useLayoutEffect(() => {
    const element = frame.current;
    const handle = editor.current;
    if (!element || !handle) return;
    let live = true;
    void Promise.resolve(handle.getContent("save")).then((result) => {
      if (!live) return;
      element.dataset.readResult = result.ok ? "ok" : result.message;
      handle.markSaved("v1");
    });
    return () => { live = false; };
  }, []);
  const mark = (event: string) => frame.current?.setAttribute(`data-${event}`, "true");
  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ width, height, display: "flex", flexDirection: "column" }}>
      <GuestFileEditor
        ref={editor}
        {...props}
        loadBytes={() => guestFileEditorBytes(bytes)}
        onDirtyChange={(dirty) => mark(dirty ? "dirty" : "saved")}
        onEdit={() => mark("edited")}
        onSaveRequest={() => mark("save-requested")}
        onUnsupported={() => mark("unsupported")}
        onTooLarge={() => mark("too-large")}
        onLoadFailed={() => mark("load-failed")}
      />
    </div>
  );
}

export function GuestFileEditorFixture() {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager({ seedsSessions: () => false });
    const runtimeKey = "reference:guest-file-editor";
    const directory = "";
    return {
      childStores, runtimeKey, directory, sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => {
    sync.messageLoader.dispose();
    sync.childStores.disposeAll();
  }, [sync]);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <SyncRuntimeContext.Provider value={sync}>
          <SyncContext.Provider value={sync}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {guestFileEditorStates.map((state) => <EditorCase key={state.id} {...state} />)}
              <Tagger apply={tag} />
            </div>
          </SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}
