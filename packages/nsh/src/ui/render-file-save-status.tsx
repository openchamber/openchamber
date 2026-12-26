import { Text, View } from "nsh";

import type { renderFileSaveStatus as ReactFileSaveStatus } from "@/components/views/files/view/renderFileSaveStatus";

import { translate } from "../lib/i18n";
import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import { Icon } from "./icon";

export type FileSaveStatusOptions = Omit<Parameters<typeof ReactFileSaveStatus>[0], "t"> & {
  t?: Parameters<typeof ReactFileSaveStatus>[0]["t"];
  testID?: string;
};

const STATUS = "flex-row items-center gap-1 px-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export function renderFileSaveStatus({ canvasState, diagram, draft, fileKinds, fileSaving, saveButtons, viewModes, saveShortcut, t = translate, testID }: FileSaveStatusOptions) {
  const { canEdit, hasCanvas, isDrawio, isTextFile } = fileKinds;
  if (!(canEdit && isTextFile) && !hasCanvas && !isDrawio) return { status: null };

  const id = testID ?? "file-save-status";
  if (hasCanvas && viewModes.canvasViewMode === "preview") {
    return { status: <ToolbarTooltipButton id={id} label={t("filesView.fileEditor.save")} icon="save-3" done={canvasState.canvasSaved} onSelect={() => void saveButtons.saveCanvas()} /> };
  }
  if (isDrawio && viewModes.drawioViewMode === "preview") {
    return { status: <ToolbarTooltipButton id={id} label={t("filesView.diagram.saveDiagram")} icon="save-3" done={diagram.diagramSaved} onSelect={() => void saveButtons.saveDiagram()} /> };
  }
  if (draft.isSaving) return {
    status: <View testID={id} class={`${STATUS} text-muted-foreground`}>
      <Icon name="loader-4" class="size-3.5 animate-spin" /><Text>{t("filesView.editor.saving")}</Text>
    </View>,
  };
  const autoSaved = draft.autoSaveEnabled && draft.autoSaveStatus === "saved";
  if (!fileSaving.isDirty) return {
    status: autoSaved ? <View testID={id} class={`${STATUS} text-status-success`}>
      <Icon name="check" class="size-3.5" /><Text>{t("filesView.editor.saved")}</Text>
    </View> : null,
  };
  const label = t(draft.autoSaveEnabled ? "filesView.editor.saveNowTitle" : "filesView.editor.saveNowManualTitle", { shortcut: saveShortcut });
  return { status: <ToolbarTooltipButton id={id} label={label} icon="save-3" onSelect={() => void fileSaving.saveDraft()} /> };
}
