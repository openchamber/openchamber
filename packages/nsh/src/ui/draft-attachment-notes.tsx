import { Text, View } from "nsh";

import { formatFileSize } from "@/lib/fileSize";
import type { SessionDraftAttachmentNote } from "@/stores/useSessionDraftsStore";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type DraftAttachmentNotesProps = {
  notes?: readonly SessionDraftAttachmentNote[];
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] text-muted-foreground antialiased";

function noteText(note: SessionDraftAttachmentNote): string {
  if (note.reason === "too-large") {
    return note.filename
      ? t("chat.draftAttachmentNote.tooLarge", { file: note.filename })
      : t("chat.draftAttachmentNote.tooLargeUnnamed");
  }
  return note.filename
    ? t("chat.draftAttachmentNote.machineBound", { file: note.filename })
    : t("chat.draftAttachmentNote.machineBoundUnnamed");
}

export function DraftAttachmentNotes(props: DraftAttachmentNotesProps = {}) {
  return () => {
    const visibleNotes = props.notes;
    if (!visibleNotes?.length) return null;

    return (
      <View testID={props.testID} class="border-b border-oc-edge">
        {visibleNotes.map((note) => {
          const label = () => noteText(note);
          const size = formatFileSize(note.size);
          const id = props.testID ? `${props.testID}-${note.id}` : undefined;
          return (
            <View testID={id} class="min-h-8 flex-row items-start gap-2 py-1.5 ps-3 pe-3">
              <View testID={id ? `${id}-icon` : undefined} accessibilityElementsHidden class="mt-0.5 size-3.5 shrink-0">
                <Icon name="attachment-2" class="size-3.5 text-muted-foreground" />
              </View>
              <Text
                testID={id ? `${id}-label` : undefined}
                class={`min-w-0 flex-1 text-start ${META}`}
                focusable={false}
                tooltip={<TooltipContent delay={500}><Text>{label()}</Text></TooltipContent>}
              >
                {label()}
              </Text>
              {size ? (
                <Text testID={id ? `${id}-size` : undefined} class={`shrink-0 whitespace-nowrap tabular-nums ${META}`}>
                  {size}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  };
}
