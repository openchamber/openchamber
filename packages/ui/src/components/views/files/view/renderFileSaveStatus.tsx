import { ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { cn } from '@/lib/utils';
import { type useFileSaving, type useFileDraft } from './useFileSaving';
import { type useFileKinds } from './useFileKinds';
import { type useFileCanvasState } from './useFileCanvas';
import { type useFileDiagram, type useFileViewModes } from './useFilePreviewModes';
import { type useFileSaveButtons } from './useFileSaveButtons';
import { useI18n } from '@/lib/i18n';

export function renderFileSaveStatus({ canvasState, diagram, draft, fileKinds, fileSaving, saveButtons, viewModes, saveShortcut, t }: {
  canvasState: Pick<ReturnType<typeof useFileCanvasState>, 'canvasSaved'>;
  diagram: Pick<ReturnType<typeof useFileDiagram>, 'diagramSaved'>;
  draft: Pick<ReturnType<typeof useFileDraft>, 'autoSaveEnabled' | 'autoSaveStatus' | 'isSaving'>;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, 'canEdit' | 'hasCanvas' | 'isDrawio' | 'isTextFile'>;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, 'isDirty' | 'saveDraft'>;
  saveButtons: Pick<ReturnType<typeof useFileSaveButtons>, 'saveCanvas' | 'saveDiagram'>;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, 'canvasViewMode' | 'drawioViewMode'>;
  saveShortcut: string;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { canvasSaved } = canvasState;
  const { diagramSaved } = diagram;
  const { autoSaveEnabled, autoSaveStatus, isSaving } = draft;
  const { canEdit, hasCanvas, isDrawio, isTextFile } = fileKinds;
  const { isDirty, saveDraft } = fileSaving;
  const { saveCanvas, saveDiagram } = saveButtons;
  const { canvasViewMode, drawioViewMode } = viewModes;
  const justSaved = autoSaveEnabled && autoSaveStatus === 'saved' && !isDirty;
    const statusContent = hasCanvas && canvasViewMode === 'preview' ? (
      <ToolbarTooltipButton label={t('filesView.fileEditor.save')} icon="save-3" done={canvasSaved} onClick={() => void saveCanvas()} />
    ) : isDrawio && drawioViewMode === 'preview' ? (
      <ToolbarTooltipButton label={t('filesView.diagram.saveDiagram')} icon="save-3" done={diagramSaved} onClick={() => void saveDiagram()} />
    ) : (
      <>
        <span className={cn('inline-flex', !isSaving && !isDirty && !justSaved && 'invisible')}>
          <ToolbarTooltipButton
            label={isSaving
              ? t('filesView.editor.saving')
              : justSaved
                ? t('filesView.editor.saved')
                : t(autoSaveEnabled ? 'filesView.editor.saveNowTitle' : 'filesView.editor.saveNowManualTitle', { shortcut: saveShortcut })}
            icon={isSaving ? 'loader-4' : 'save-3'}
            iconClassName={isSaving ? 'animate-spin' : undefined}
            done={!isSaving && justSaved}
            disabled={isSaving || justSaved}
            aria-busy={isSaving}
            className="disabled:opacity-100"
            onClick={() => void saveDraft()}
          />
        </span>
        <span role="status" className="sr-only">
          {isSaving ? t('filesView.editor.saving') : justSaved ? t('filesView.editor.saved') : null}
        </span>
      </>
    );
    const status = (canEdit && isTextFile) || hasCanvas || isDrawio ? statusContent : null;

  return { status };
}
