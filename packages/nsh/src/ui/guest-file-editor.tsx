import { cleanup, effect, signal, untracked } from "nsh";
import { GUEST_FILE_EDITOR_CONTENT_MAX } from "@openchamber/sdk";
import type { FileEditorContentKind, FileEditorDocument } from "@openchamber/sdk";
import type { FileCanvasHandle, FileCanvasRead } from "@/components/views/files/fileCanvas";
import { createGuestFileChannel } from "@/lib/guests/file-editor-channel";
import type { GuestFileChannel } from "@/lib/guests/file-editor-channel";
import { pluginModeFromId } from "@/lib/surfaces/modes";

import { ContentLoadingState } from "./content-state";
import { PluginPane } from "./plugin-pane";
import { t } from "../lib/i18n";

export type GuestFileEditorProps = {
  guestId: string;
  editorId: string;
  title: string;
  contentKind: FileEditorContentKind;
  path: string;
  content: string;
  loadBytes: () => Promise<Uint8Array<ArrayBuffer>>;
  readOnly: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onEdit: () => void;
  onSaveRequest: () => void;
  onUnsupported: () => void;
  onTooLarge: () => void;
  onLoadFailed: () => void;
  ref?: (handle: FileCanvasHandle) => void;
  testID?: string;
};

const fileNameOf = (filePath: string): string => filePath.slice(filePath.replace(/\\/g, "/").lastIndexOf("/") + 1) || filePath;

export function GuestFileEditor(props: GuestFileEditorProps) {
  let disposed = false;
  const openChannel = (document: FileEditorDocument) =>
    createGuestFileChannel(document, {
      onChange: (change) => {
        if (disposed) return;
        if (change.edited) props.onEdit();
        props.onDirtyChange(change.dirty);
      },
      onSave: () => { if (!disposed) props.onSaveRequest(); },
      onUnsupported: () => { if (!disposed) props.onUnsupported(); },
    });

  const mounted = untracked(() => ({ contentKind: props.contentKind, path: props.path, readOnly: props.readOnly, content: props.content }));
  const channel = signal<GuestFileChannel | null>(
    mounted.contentKind === "text"
      ? openChannel({ path: mounted.path, name: fileNameOf(mounted.path), readOnly: mounted.readOnly, encoding: "text", content: mounted.content })
      : null,
  );

  cleanup(() => {
    disposed = true;
    channel()?.disconnect();
  });

  if (mounted.contentKind === "binary") {
    void untracked(() => props.loadBytes()).then(
      (bytes) => {
        if (disposed) return;
        if (bytes.byteLength > GUEST_FILE_EDITOR_CONTENT_MAX) {
          props.onTooLarge();
          return;
        }
        channel.set(openChannel({ path: mounted.path, name: fileNameOf(mounted.path), readOnly: mounted.readOnly, encoding: "binary", bytes }));
      },
      () => {
        if (!disposed) props.onLoadFailed();
      },
    );
  }

  const handle: FileCanvasHandle = {
    getContent: async (purpose): Promise<FileCanvasRead> => {
      const failed: FileCanvasRead = { ok: false, message: t("filesView.fileEditor.snapshotFailed", { editor: props.title }) };
      const current = channel();
      if (!current || disposed) return failed;
      try {
        const snapshot = await current.requestSnapshot(purpose);
        if (disposed) return failed;
        if ("bytes" in snapshot) {
          return props.contentKind === "binary" ? { ok: true, snapshot: { bytes: snapshot.bytes, signature: snapshot.version } } : failed;
        }
        return props.contentKind === "text" ? { ok: true, snapshot: { content: snapshot.content, signature: snapshot.version } } : failed;
      } catch {
        return failed;
      }
    },
    markSaved: (signature) => {
      if (disposed) return;
      channel()?.markSaved(signature);
      props.onDirtyChange(false);
    },
  };

  effect(() => {
    const ref = props.ref;
    untracked(() => ref?.(handle));
  });

  return () => {
    const current = channel();
    if (!current) return <ContentLoadingState testID={props.testID} label={t("filesView.artifact.state.loading")} />;
    return <PluginPane testID={props.testID} mode={pluginModeFromId(props.guestId)} surface="file" fileEditor={{ editorId: props.editorId, channel: current }} />;
  };
}
