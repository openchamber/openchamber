import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ProseTextarea } from '@/components/ui/prose-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { normalizeSnippetNameInput, snippetNameProblem, suggestSnippetName } from '@/lib/snippetNames';
import { selectSnippetsForDirectory, useSnippetsStore, type SnippetQuickCreate, type SnippetScope } from '@/stores/useSnippetsStore';

/**
 * Saves text from the chat as a snippet without leaving it: a message, a
 * selection, the composer's draft. Mounted once per app shell; the store's
 * `quickCreate` opens it.
 */
export const SnippetQuickCreateDialog: React.FC = () => {
  const request = useSnippetsStore((state) => state.quickCreate);
  const requestId = useSnippetsStore((state) => state.quickCreateId);
  const closeQuickCreate = useSnippetsStore((state) => state.closeQuickCreate);
  return (
    <Dialog open={request !== null} onOpenChange={(open) => { if (!open) closeQuickCreate(); }}>
      {request ? <QuickCreateForm key={requestId} request={request} requestId={requestId} onDone={() => closeQuickCreate(requestId)} /> : null}
    </Dialog>
  );
};

const QuickCreateForm: React.FC<{ request: SnippetQuickCreate; requestId: number; onDone: () => void }> = ({ request, requestId, onDone }) => {
  const { t } = useI18n();
  const snippets = useSnippetsStore((state) => selectSnippetsForDirectory(state, request.directory));
  const loadSnippets = useSnippetsStore((state) => state.loadSnippets);
  const createSnippet = useSnippetsStore((state) => state.createSnippet);
  const savedDraft = useSnippetsStore((state) => state.quickCreateDraft);
  const setQuickCreateDraft = useSnippetsStore((state) => state.setQuickCreateDraft);
  const saving = useSnippetsStore((state) => state.quickCreateSaving);
  const setQuickCreateSaving = useSnippetsStore((state) => state.setQuickCreateSaving);
  const [typedName, setTypedName] = React.useState(() => savedDraft?.name ?? request.name ?? suggestSnippetName(request.content, snippets));
  const [scope, setScope] = React.useState<SnippetScope>(savedDraft?.scope ?? 'global');
  const [content, setContent] = React.useState(savedDraft?.content ?? request.content);

  React.useEffect(() => {
    void loadSnippets(request.directory);
  }, [loadSnippets, request.directory]);

  const name = normalizeSnippetNameInput(typedName);
  const problem = snippetNameProblem(name, snippets);
  const canSave = !saving && problem === null && content.trim().length > 0;

  const handleSave = async () => {
    if (!canSave) return;
    setQuickCreateSaving(true, requestId);
    const result = await createSnippet(name, content, { scope, directory: request.directory });
    const current = useSnippetsStore.getState();
    if (current.quickCreateId !== requestId || current.quickCreate === null) return;
    setQuickCreateSaving(false, requestId);
    if (!result.ok) {
      if (result.reason === 'stale') return;
      toast.error(result.reason === 'taken' ? t('snippets.name.taken', { name }) : t('settings.snippets.page.toast.saveFailed'));
      return;
    }
    toast.success(t('snippets.toast.saved', { name }));
    request.onSaved?.(name);
    onDone();
  };

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>{request.content ? t('snippets.quickCreate.action') : t('snippets.quickCreate.titleNew')}</DialogTitle>
        <DialogDescription>{t('snippets.quickCreate.description', { name: name || '…' })}</DialogDescription>
      </DialogHeader>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => { event.preventDefault(); void handleSave(); }}
      >
        <div className="flex flex-col gap-1.5">
          <span className="typography-meta font-medium text-muted-foreground">{t('snippets.field.name')}</span>
          <div className="flex items-center gap-2">
            <Input
              value={typedName}
              onChange={(event) => {
                setTypedName(event.target.value);
                setQuickCreateDraft({ name: event.target.value, content, scope });
              }}
              aria-invalid={typedName.length > 0 && problem !== null}
              aria-label={t('snippets.field.name')}
              placeholder={t('settings.snippets.page.field.namePlaceholder')}
              className="min-w-0 flex-1"
              autoFocus
            />
            <Select value={scope} onValueChange={(value) => {
              const nextScope = value === 'project' ? 'project' : 'global';
              setScope(nextScope);
              setQuickCreateDraft({ name: typedName, content, scope: nextScope });
            }}>
              <SelectTrigger className="w-fit shrink-0" aria-label={t('snippets.field.scopeAria')}>
                <SelectValue>{scope === 'project' ? t('settings.common.scope.project') : t('settings.common.scope.global')}</SelectValue>
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="global">{t('settings.common.scope.global')}</SelectItem>
                <SelectItem value="project">{t('settings.common.scope.project')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="min-h-4 truncate typography-meta text-muted-foreground" aria-live="polite">
            {typedName.length > 0 && problem === 'taken' ? <span className="text-[var(--error-text)]">{t('snippets.name.taken', { name })}</span> : null}
            {typedName.length > 0 && problem === 'invalid' ? <span className="text-[var(--error-text)]">{t('snippets.name.invalid')}</span> : null}
            {problem === null ? t('snippets.name.savedAs', { name }) : null}
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="typography-meta font-medium text-muted-foreground">{t('settings.snippets.page.field.content')}</span>
          <ProseTextarea
            value={content}
            onChange={(event) => {
              setContent(event.target.value);
              setQuickCreateDraft({ name: typedName, content: event.target.value, scope });
            }}
            placeholder={t('settings.snippets.page.field.contentPlaceholder')}
            rows={6}
            className="max-h-[40vh] font-mono typography-meta"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void handleSave();
              }
            }}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>{t('settings.common.actions.cancel')}</Button>
          <Button type="submit" disabled={!canSave} aria-busy={saving}>
            <ButtonFeedback state={saving ? 'pending' : null}>{t('snippets.quickCreate.save')}</ButtonFeedback>
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
};
