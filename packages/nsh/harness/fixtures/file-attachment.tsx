import { View } from "nsh";
import type { AttachmentOpenTarget } from "@/lib/messages/attachmentPreview";

import { ActiveEditorFileSuggestion, MessageFilesDisplay } from "../../src/ui/file-attachment";
import type { FileAttachmentDetails, FilePart } from "../../src/ui/file-attachment";
import { fileAttachmentEditor, fileAttachmentStates } from "../../src/ui/file-attachment.states";
import type { FileAttachmentFixtureFile } from "../../src/ui/file-attachment.states";
import { probe } from "../probe";

function details(entries: readonly FileAttachmentFixtureFile[], file: FilePart): FileAttachmentDetails {
  const entry = entries.find((candidate) => candidate.file === file);
  const name = entry?.name ?? file.filename ?? "";
  const popup = { open: true, title: name, content: "" };
  const url = file.url ?? "";
  const openTarget: AttachmentOpenTarget | null =
    entry?.open === "popup"
      ? { kind: "popup", popup }
      : entry?.open === "external"
        ? { kind: "external", url }
        : entry?.open === "file"
          ? { kind: "file", path: entry.diagramPath ?? url }
          : null;
  return { name, issueLinkKind: entry?.kind ?? null, openTarget, diagramPath: entry?.diagramPath, popup };
}

export function FileAttachmentFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {fileAttachmentStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          {state.kind === "editor" ? (
            <ActiveEditorFileSuggestion
              testID={state.id}
              isVSCodeRuntime
              activeEditorFile={fileAttachmentEditor}
              attachedFiles={[]}
              addVSCodeFileAttachment={probe(`${state.id}:add-file`)}
              addVSCodeSelectionAttachment={(_path, selection) => {
                probe(`${state.id}:pin:${selection.filename}`)();
                return Promise.resolve();
              }}
            />
          ) : (
            <MessageFilesDisplay
              testID={state.id}
              files={state.files.map((entry) => entry.file)}
              compact={state.compact}
              describeAttachment={(file) => details(state.files, file)}
              openAttachment={(target) => probe(`${state.id}:open:${target.kind}`)()}
              openContextFile={(path) => probe(`${state.id}:context-file:${path}`)()}
              onShowPopup={(popup) => probe(`${state.id}:popup:${popup.title}`)()}
            />
          )}
        </View>
      ))}
    </View>
  );
}
