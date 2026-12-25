import "../../../../../../src/host/install";

import { Text, View, mount, signal } from "nsh";
import React from "react";

import * as fileDrafts from "@/lib/fileDrafts";
import { createWebAPIs } from "@web/api";

import { useFileDraftReset } from "../../../../../../src/ported/components/views/files/view/useFileDraftReset";
import { useFileDraft, useFileSaving } from "../../../../../../src/ported/components/views/files/view/useFileSaving";
import type { FileSavingModules } from "../../../../../../src/ported/components/views/files/view/useFileSaving";
import { useHook } from "../../../../../../src/state/hooks/use-hook";

// The saving hook and the draft reset run for real against a file API that records writes. Each
// button stands for what the editor or the opening flow does: load the file, a change the editor
// reports, a re-render of the same file, Cmd/Ctrl+S.
const README = "/repo/README.md";
const DISK = "# Project\n\nHello.\n";
const OTHER = "Another file.\n";

const writes = signal<string[]>([]);
const shown = signal("");
const keptDraft = () => fileDrafts.readFileDraft(README)?.draft ?? "none";
const kept = signal(keptDraft());
fileDrafts.useFileDraftsStore.subscribe(() => kept.set(keptDraft()));
let slow = false;
let finishWrite = () => {};
const files = {
  ...createWebAPIs().files,
  statFile: undefined,
  readFile: async (path: string) => ({ path, content: DISK }),
  writeFile: async (path: string, content: string) => {
    writes.update((list) => [...list, content]);
    if (slow) await new Promise<void>((resolve) => { finishWrite = resolve; });
    return { success: true, path };
  },
};

const noop = () => {};
const modules: FileSavingModules = {
  normalizePath: (value: string) => value.replace(/\/+$/, ""),
  isPathWithinRoot: () => false,
  getDisplayPath: (_root: string, path: string) => path,
  opensInFileCanvas: () => false,
  fileEncodingSaveErrorMessage: () => null,
  fileEncodingToastId: (path: string) => path,
  runtimeFetch: () => Promise.reject(new Error("no server")),
  isFilePathMoveInFlight: () => false,
  sessionEvents: { requestGitRefresh: noop } as unknown as FileSavingModules["sessionEvents"],
  syncScheduledTaskLoops: async () => {},
  discardFileDrafts: fileDrafts.discardFileDrafts,
  fileDraftKey: fileDrafts.fileDraftKey,
  keepFileDraft: fileDrafts.keepFileDraft,
  listFileDrafts: fileDrafts.listFileDrafts,
  queueFileWrite: fileDrafts.queueFileWrite,
  readFileDraft: fileDrafts.readFileDraft,
  useFileDraftAutoSaver: noop,
};

let saving: ReturnType<typeof useFileSaving> | null = null;
let doc: { startLoad: (path: string) => void; setLoading: (value: boolean) => void; setLoaded: (path: string | null) => void; rerender: () => void } | null = null;

function Editor() {
  useHook(() => {
    const draft = useFileDraft();
    const [fileContent, setFileContent] = React.useState("");
    const [fileLoading, setFileLoading] = React.useState(true);
    const [loadedFilePath, setLoadedFilePath] = React.useState<string | null>(null);
    const [, setFileContentRevision] = React.useState(0);
    const [loadedFileLineEnding, setLoadedFileLineEnding] = React.useState<"\n" | "\r\n">("\n");
    const lastLoadedFileContentRef = React.useRef("");
    const lastLoadedFileRevisionRef = React.useRef(0);
    const lastLoadedFileStatRef = React.useRef(null);
    const pendingPathMoveRef = React.useRef(null);
    const activeFileLoadIdRef = React.useRef(1);
    const selectedFilePathRef = React.useRef<string | null>(README);
    const [renders, setRenders] = React.useState(0);
    const tabs = {
      openPaths: [README], removeUnselectedOpenPath: noop, resolveFileReadOptions: () => ({}),
      selectedFile: { name: "README.md", path: README, type: "file", renders }, selectedFilePathRef,
    } as unknown as Parameters<typeof useFileSaving>[0]["tabs"];
    useFileDraftReset({ draft, fileDocument: { pendingPathMoveRef }, tabs });
    React.useEffect(() => { draft.setAutoSaveEnabled(true); }, []);
    saving = useFileSaving({
      canvasState: {
        binaryCanvasRef: React.useRef(false), canvasDirty: false, canvasEditorRef: React.useRef(null),
        canvasLastEditAtRef: React.useRef(0), setCanvasDirty: noop, setCanvasRemountNonce: noop,
      } as unknown as Parameters<typeof useFileSaving>[0]["canvasState"],
      diagram: { diagramSavedXmlRef: React.useRef(""), diagramXmlRef: React.useRef("") },
      draft,
      fileDocument: {
        activeFileLoadIdRef, contentDetectedBinary: false, fileContent, fileLoading, lastLoadedFileContentRef, lastLoadedFileRevisionRef,
        lastLoadedFileStatRef, loadedFileEncoding: undefined, loadedFileLineEnding, loadedFilePath, pendingPathMoveRef,
        setFileContent, setFileContentRevision, setLoadedFileLineEnding,
      } as unknown as Parameters<typeof useFileSaving>[0]["fileDocument"],
      scope: { root: "/repo" },
      tabs,
      files: files as unknown as Parameters<typeof useFileSaving>[0]["files"],
      t: ((key: string) => key) as Parameters<typeof useFileSaving>[0]["t"],
      modules,
    });
    React.useEffect(() => { shown.set(JSON.stringify([draft.draftContent, fileContent])); }, [draft.draftContent, fileContent]);
    doc = { startLoad: (path) => { activeFileLoadIdRef.current += 1; selectedFilePathRef.current = path; }, setLoading: setFileLoading, setLoaded: setLoadedFilePath, rerender: () => setRenders((value) => value + 1) };
    return null;
  });
  return <View />;
}

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

mount(() => (
  <View>
    <Editor />
    <Text testID="writes">{writes().length === 0 ? "none" : writes().map((text) => JSON.stringify(text)).join(",")}</Text>
    <Text testID="shown">{shown()}</Text>
    <Text testID="kept">{kept()}</Text>
    {/* What useFileOpening does once the read resolves. */}
    <Button id="load" onPress={() => { saving?.applyLoadedTextContent(DISK); doc?.setLoaded(README); doc?.setLoading(false); }} />
    <Button id="editor-reports-empty" onPress={() => saving?.editDraft("")} />
    <Button id="user-types" onPress={() => saving?.editDraft(`${DISK}more\n`)} />
    <Button id="save" onPress={() => saving?.saveNow()} />
    <Button id="slow-write" onPress={() => { slow = true; }} />
    <Button id="finish-write" onPress={() => finishWrite()} />
    <Button id="load-another" onPress={() => { doc?.startLoad("/repo/other.txt"); saving?.applyLoadedTextContent(OTHER); }} />
    <Button id="load-again-with-draft" onPress={() => { doc?.startLoad(README); saving?.applyLoadedTextContent(DISK); saving?.editDraft(`${DISK}more\n`); }} />
    <Button id="rerender-same-file" onPress={() => doc?.rerender()} />
  </View>
));
