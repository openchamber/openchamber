import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { DraftAttachmentNotes } from "../../src/ui/draft-attachment-notes";
import {
  draftAttachmentNotesLocale,
  draftAttachmentNotesEmptyScenarios,
  draftAttachmentNotesStates,
  emptyDraftAttachmentNotesState,
} from "../../src/ui/draft-attachment-notes.states";
import { probe } from "../probe";

export function DraftAttachmentNotesFixture() {
  const empty = host.params.unit === emptyDraftAttachmentNotesState.id;
  const states = draftAttachmentNotesStates.filter(({ id }) => (id === emptyDraftAttachmentNotesState.id) === empty);
  const { draft } = states[0];
  const scenario = draftAttachmentNotesEmptyScenarios.find((entry) =>
    host.params.state === `draft-attachment-notes-${entry}` || host.params.scenario === entry,
  );
  const notes = scenario ? undefined : draft.attachmentNotes;
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(draftAttachmentNotesLocale);

  return () => locale() === draftAttachmentNotesLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {states.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <DraftAttachmentNotes testID={id} notes={notes} />
        </View>
      ))}
    </View>
  ) : null;
}
