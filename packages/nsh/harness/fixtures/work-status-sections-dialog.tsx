import { View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { WorkStatusSectionsDialog } from "../../src/ui/work-status-sections-dialog";
import {
  WORK_STATUS_SECTIONS_DIALOG_ID,
  WORK_STATUS_SECTIONS_FRAME,
  workStatusSectionsSeed,
  workStatusSectionsUnavailable,
} from "../../src/ui/work-status-sections-dialog.states";
import { probe } from "../probe";

export function WorkStatusSectionsDialogFixture() {
  useUIStore.setState({ ...workStatusSectionsSeed });
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={WORK_STATUS_SECTIONS_FRAME}>
      <WorkStatusSectionsDialog
        testID={WORK_STATUS_SECTIONS_DIALOG_ID}
        open
        unavailableSections={workStatusSectionsUnavailable}
        onOpenChange={(open) => probe(`onOpenChange:${open}`)()}
      />
    </View>
  );
}
