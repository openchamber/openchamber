import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { useI18n } from '@/lib/i18n';
import { getSettingsSnippetsStore } from '@/stores/useSnippetsStore';

export function useConfirmSnippetReplacement() {
  const { confirm, dialog } = useConfirmDialog();
  const { t } = useI18n();
  const confirmReplacement = async () => {
    const store = getSettingsSnippetsStore();
    const { editorDraft, selectedSnippetName } = store.getState();
    if (!editorDraft) return true;
    const discard = await confirm({
      title: t('settings.snippets.sidebar.dialog.discardTitle'),
      message: t('settings.snippets.sidebar.dialog.discardDescription', { name: selectedSnippetName ?? '' }),
      object: selectedSnippetName ?? undefined,
      action: t('settings.snippets.sidebar.dialog.discard'),
    });
    if (!discard || getSettingsSnippetsStore() !== store || store.getState().editorDraft !== editorDraft) return false;
    store.getState().setEditorDraft(null);
    return true;
  };
  return { confirmReplacement, dialog };
}
